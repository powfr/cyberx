import SwiftUI

extension Color {
    init(hex: UInt32) {
        self.init(
            red: Double((hex >> 16) & 0xff) / 255,
            green: Double((hex >> 8) & 0xff) / 255,
            blue: Double(hex & 0xff) / 255
        )
    }
}

/// Mêmes thèmes que CyberX sur PC.
struct Theme: Identifiable, Equatable {
    let id: String
    let name: String
    let bg: Color
    let surface: Color
    let surface2: Color
    let text: Color
    let muted: Color
    let accent: Color
    let accent2: Color
    let border: Color
    /// Couleurs d'origine (pour la page d'accueil web).
    let hex: [UInt32]

    var isLight: Bool { id == "light" }
    /// Direction artistique « Ruines » (coins vifs, police étroite, accents ambre).
    var isRuines: Bool { id == "ruines" }
    var radius: CGFloat { isRuines ? 5 : 16 }

    /// Variables CSS identiques à celles de CyberX sur PC.
    var css: String {
        let keys = ["--bg", "--surface", "--surface2", "--text", "--muted", "--accent", "--accent2", "--border"]
        let vars = zip(keys, hex).map { "\($0):#\(String(format: "%06x", $1));" }.joined()
        return ":root{\(vars)--font:-apple-system, system-ui, sans-serif;}"
    }

    init(_ id: String, _ name: String, _ c: [UInt32]) {
        self.id = id
        self.name = name
        hex = c
        bg = Color(hex: c[0]); surface = Color(hex: c[1]); surface2 = Color(hex: c[2]); text = Color(hex: c[3])
        muted = Color(hex: c[4]); accent = Color(hex: c[5]); accent2 = Color(hex: c[6]); border = Color(hex: c[7])
    }
}

enum Themes {
    static let all: [Theme] = [
        Theme("ruines", "Ruines", [0x0d0c0a, 0x16140f, 0x211d16, 0xe8dcc4, 0x8d826b, 0xffb347, 0xc4572e, 0x2c271e]),
        Theme("cyber", "Cyber Néon", [0x0a0e17, 0x111827, 0x1a2234, 0xe6f1ff, 0x7d8ba6, 0x00e5ff, 0xff2bd6, 0x22304a]),
        Theme("midnight", "Minuit", [0x121214, 0x1c1c20, 0x26262c, 0xececf1, 0x9a9aa6, 0xfb542b, 0x8b5cf6, 0x2e2e35]),
        Theme("light", "Clair", [0xeef0f4, 0xffffff, 0xe3e6ed, 0x1a1d24, 0x6b7280, 0x2563eb, 0xdb2777, 0xd5d9e2]),
        Theme("matrix", "Matrix", [0x000a03, 0x03140a, 0x072315, 0xb7ffc8, 0x4f8f60, 0x00ff66, 0xa3ff00, 0x0d3a1d]),
        Theme("sunset", "Coucher de soleil", [0x1b1020, 0x261530, 0x34203f, 0xffe9e0, 0xb892a8, 0xff7a45, 0xff3d81, 0x43284f]),
        Theme("ocean", "Océan", [0x06141d, 0x0b2130, 0x112e42, 0xe0f4ff, 0x7fa3b8, 0x38bdf8, 0x34d399, 0x1a3a50]),
    ]

    static func get(_ id: String) -> Theme { all.first { $0.id == id } ?? all[0] }
}

struct SearchEngine: Identifiable {
    let id: String
    let name: String
    let prefix: String

    static let all: [SearchEngine] = [
        SearchEngine(id: "duckduckgo", name: "DuckDuckGo", prefix: "https://duckduckgo.com/?q="),
        SearchEngine(id: "brave", name: "Brave Search", prefix: "https://search.brave.com/search?q="),
        SearchEngine(id: "startpage", name: "Startpage", prefix: "https://www.startpage.com/do/search?q="),
        SearchEngine(id: "qwant", name: "Qwant", prefix: "https://www.qwant.com/?q="),
        SearchEngine(id: "google", name: "Google", prefix: "https://www.google.com/search?q="),
    ]

    static func get(_ id: String) -> SearchEngine { all.first { $0.id == id } ?? all[0] }
}

/// Couleur stable pour l'icône d'un site (dégradé à partir de son nom).
func siteColors(_ host: String) -> [Color] {
    var hash = 0
    for c in host.unicodeScalars { hash = (hash * 31 + Int(c.value)) % 360 }
    return [
        Color(hue: Double(hash) / 360, saturation: 0.8, brightness: 0.95),
        Color(hue: Double((hash + 50) % 360) / 360, saturation: 0.8, brightness: 0.7),
    ]
}

func hostOf(_ url: String) -> String {
    guard let h = URL(string: url)?.host?.lowercased() else { return url }
    return h.hasPrefix("www.") ? String(h.dropFirst(4)) : h
}
