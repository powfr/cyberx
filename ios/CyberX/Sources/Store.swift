import CommonCrypto
import CryptoKit
import Foundation
import Security

struct HistoryEntry: Codable, Hashable, Identifiable {
    var url: String
    var title: String
    var ts: Double
    var id: String { "\(url)|\(ts)" }
}

struct Bookmark: Codable, Hashable, Identifiable {
    var url: String
    var title: String
    var id: String { url }
}

struct Settings: Codable {
    var theme = "ruines"
    /// Passage unique au thème « Ruines » (l'ancien thème par défaut est remplacé une fois).
    var daRuines = true
    var search = "duckduckgo"
    var adblock = true
    var allowlist: [String] = []

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        theme = (try? c.decodeIfPresent(String.self, forKey: .theme)) ?? "ruines"
        daRuines = (try? c.decodeIfPresent(Bool.self, forKey: .daRuines)) ?? false
        if !daRuines {
            if theme == "cyber" { theme = "ruines" }
            daRuines = true
        }
        search = (try? c.decodeIfPresent(String.self, forKey: .search)) ?? "duckduckgo"
        adblock = (try? c.decodeIfPresent(Bool.self, forKey: .adblock)) ?? true
        allowlist = (try? c.decodeIfPresent([String].self, forKey: .allowlist)) ?? []
    }
}

struct Session: Codable {
    var tabs: [String] = []
    var active = 0
}

/// Données d'un profil (normal ou secret). Dans l'espace secret, tout est chiffré
/// (AES-GCM) avec la clé tirée du code secret, et les fichiers ont des noms neutres.
final class Store {
    let dir: URL
    private(set) var key: SymmetricKey?
    var history: [HistoryEntry] = []
    var bookmarks: [Bookmark] = []
    var settings = Settings()
    private var historyDirty = false

    init(dir: URL, key: SymmetricKey?) {
        self.dir = dir
        self.key = key
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        history = read("history.json", [HistoryEntry].self) ?? []
        bookmarks = read("bookmarks.json", [Bookmark].self) ?? []
        settings = read("settings.json", Settings.self) ?? Settings()
    }

    static var baseDir: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("CyberX", isDirectory: true)
    }

    static func normal() -> Store { Store(dir: baseDir, key: nil) }

    private func fileName(_ name: String) -> String {
        guard key != nil else { return name }
        switch name {
        case "history.json": return "0.dat"
        case "bookmarks.json": return "1.dat"
        case "settings.json": return "2.dat"
        case "session.json": return "3.dat"
        default: return name
        }
    }

    private func read<T: Decodable>(_ name: String, _ type: T.Type) -> T? {
        guard var data = try? Data(contentsOf: dir.appendingPathComponent(fileName(name))) else { return nil }
        if let key {
            guard let box = try? AES.GCM.SealedBox(combined: data),
                  let plain = try? AES.GCM.open(box, using: key) else { return nil }
            data = plain
        }
        return try? JSONDecoder().decode(type, from: data)
    }

    private func write<T: Encodable>(_ name: String, _ value: T) {
        guard var data = try? JSONEncoder().encode(value) else { return }
        if let key {
            guard let sealed = try? AES.GCM.seal(data, using: key).combined else { return }
            data = sealed
        }
        try? data.write(to: dir.appendingPathComponent(fileName(name)), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    // MARK: Historique (écritures regroupées, voir flush)

    func addHistory(url: String, title: String) {
        let t = title.isEmpty ? url : title
        if let last = history.last, last.url == url {
            history[history.count - 1].ts = Date().timeIntervalSince1970
            history[history.count - 1].title = t
        } else {
            history.append(HistoryEntry(url: url, title: t, ts: Date().timeIntervalSince1970))
        }
        if history.count > 5000 { history.removeFirst(history.count - 5000) }
        historyDirty = true
    }

    func updateTitle(url: String, title: String) {
        guard !title.isEmpty, let i = history.lastIndex(where: { $0.url == url }), i >= history.count - 5 else { return }
        if history[i].title != title {
            history[i].title = title
            historyDirty = true
        }
    }

    func deleteHistory(_ entry: HistoryEntry) {
        history.removeAll { $0.id == entry.id }
        historyDirty = false
        write("history.json", history)
    }

    func clearHistory() {
        history.removeAll()
        historyDirty = false
        write("history.json", history)
    }

    func flush() {
        if historyDirty {
            historyDirty = false
            write("history.json", history)
        }
    }

    // MARK: Favoris

    func isBookmarked(_ url: String) -> Bool { bookmarks.contains { $0.url == url } }

    func toggleBookmark(url: String, title: String) {
        if isBookmarked(url) {
            bookmarks.removeAll { $0.url == url }
        } else {
            bookmarks.append(Bookmark(url: url, title: title.isEmpty ? url : title))
        }
        write("bookmarks.json", bookmarks)
    }

    func removeBookmark(_ b: Bookmark) {
        bookmarks.removeAll { $0.url == b.url }
        write("bookmarks.json", bookmarks)
    }

    // MARK: Paramètres et session

    func saveSettings() { write("settings.json", settings) }
    func loadSession() -> Session { read("session.json", Session.self) ?? Session() }
    func saveSession(_ s: Session) { write("session.json", s) }

    /// Nouveau code secret : réécrit toutes les données avec la nouvelle clé.
    func rekey(_ newKey: SymmetricKey) {
        let session = loadSession()
        key = newKey
        write("history.json", history)
        write("bookmarks.json", bookmarks)
        write("settings.json", settings)
        saveSession(session)
    }
}

/// Espace secret : ouvert en tapant le code dans la barre d'adresse (« secretx » la première fois).
enum Secret {
    static let defaultCode = "secretx"
    private static let check = Data("cyberx-secret".utf8)

    static var dir: URL { Store.baseDir.appendingPathComponent("cache", isDirectory: true) }

    static func valid(_ code: String) -> Bool {
        (4...64).contains(code.count) && !code.contains(where: { $0.isWhitespace })
    }

    static func unlock(_ input: String) -> SymmetricKey? {
        guard valid(input) else { return nil }
        let id = try? Data(contentsOf: dir.appendingPathComponent("id"))
        if let id, id.count == 18 {
            let salt = id.prefix(16)
            guard probe(input, salt) == Data(id.suffix(2)) else { return nil }
            let key = derive(input, salt)
            guard let data = try? Data(contentsOf: dir.appendingPathComponent("5.dat")),
                  let box = try? AES.GCM.SealedBox(combined: data),
                  let plain = try? AES.GCM.open(box, using: key), plain == check else { return nil }
            return key
        }
        guard input == defaultCode else { return nil }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return setCode(input)
    }

    @discardableResult
    static func setCode(_ code: String) -> SymmetricKey {
        var salt = Data(count: 16)
        _ = salt.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, 16, $0.baseAddress!) }
        let key = derive(code, salt)
        var id = salt
        id.append(probe(code, salt))
        try? id.write(to: dir.appendingPathComponent("id"), options: .atomic)
        if let sealed = try? AES.GCM.seal(check, using: key).combined {
            try? sealed.write(to: dir.appendingPathComponent("5.dat"), options: .atomic)
        }
        return key
    }

    /// Empreinte courte du code : écarte sans calcul lent les saisies ordinaires.
    static func probe(_ code: String, _ salt: Data) -> Data {
        var h = SHA256()
        h.update(data: salt)
        h.update(data: Data(code.utf8))
        return Data(h.finalize().prefix(2))
    }

    static func derive(_ code: String, _ salt: Data) -> SymmetricKey {
        var out = [UInt8](repeating: 0, count: 32)
        let password = Array(code.utf8).map { CChar(bitPattern: $0) }
        let saltBytes = [UInt8](salt)
        _ = CCKeyDerivationPBKDF(
            CCPBKDFAlgorithm(kCCPBKDF2), password, password.count,
            saltBytes, saltBytes.count,
            CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), 300_000,
            &out, out.count
        )
        return SymmetricKey(data: out)
    }

    /// Identifiant du stockage des sites (cookies, connexions) de l'espace secret, tiré de la clé.
    static func dataStoreID(_ key: SymmetricKey) -> UUID {
        var h = SHA256()
        key.withUnsafeBytes { h.update(bufferPointer: $0) }
        h.update(data: Data("web".utf8))
        let bytes = Array(h.finalize().prefix(16))
        return bytes.withUnsafeBufferPointer { NSUUID(uuidBytes: $0.baseAddress!) as UUID }
    }
}
