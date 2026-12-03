import Combine
import CryptoKit
import SwiftUI
import WebKit

/// Un onglet : une vue WebKit et son état observé (titre, adresse, chargement…).
final class Tab: NSObject, ObservableObject, Identifiable {
    let id = UUID()
    let webView: WKWebView
    let isPrivate: Bool
    @Published var title = ""
    @Published var url: URL?
    @Published var progress = 0.0
    @Published var isLoading = false
    @Published var canGoBack = false
    @Published var canGoForward = false
    /// Affiche la page d'accueil CyberX au lieu de la page web.
    @Published var showsStart: Bool
    private var observers: [NSKeyValueObservation] = []

    init(webView: WKWebView, isPrivate: Bool, showsStart: Bool) {
        self.webView = webView
        self.isPrivate = isPrivate
        self.showsStart = showsStart
        super.init()
        observers = [
            webView.observe(\.title, options: [.new]) { [weak self] w, _ in
                DispatchQueue.main.async { self?.title = w.title ?? "" }
            },
            webView.observe(\.url, options: [.new]) { [weak self] w, _ in
                DispatchQueue.main.async { self?.url = w.url }
            },
            webView.observe(\.estimatedProgress, options: [.new]) { [weak self] w, _ in
                DispatchQueue.main.async { self?.progress = w.estimatedProgress }
            },
            webView.observe(\.isLoading, options: [.new]) { [weak self] w, _ in
                DispatchQueue.main.async { self?.isLoading = w.isLoading }
            },
            webView.observe(\.canGoBack, options: [.new]) { [weak self] w, _ in
                DispatchQueue.main.async { self?.canGoBack = w.canGoBack }
            },
            webView.observe(\.canGoForward, options: [.new]) { [weak self] w, _ in
                DispatchQueue.main.async { self?.canGoForward = w.canGoForward }
            },
        ]
    }

    var displayTitle: String {
        if showsStart { return isPrivate ? "Navigation privée" : "Nouvel onglet" }
        return title.isEmpty ? (url?.host ?? "Chargement…") : title
    }

    var urlString: String { showsStart ? "" : (url?.absoluteString ?? "") }
}

enum Panel: String, Identifiable {
    case history, bookmarks, settings
    var id: String { rawValue }
}

/// Le navigateur : onglets, profils (normal / secret), bouclier, persistance.
@MainActor
final class BrowserModel: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    @Published var tabs: [Tab] = []
    @Published var activeID: UUID?
    @Published var theme: Theme
    @Published var secret = false
    @Published var showTabs = false
    @Published var panel: Panel?
    @Published var toast: String?
    /// Incrémenté quand les favoris / l'historique / les réglages changent (rafraîchit les vues).
    @Published var revision = 0

    private(set) var store: Store
    private var parked: Store?
    private var secretCode: String?
    private var secretDataStore: WKWebsiteDataStore?
    private var ruleLists: [WKContentRuleList] = []
    private var sessionDirty = false
    private var timer: Timer?

    var active: Tab? { tabs.first { $0.id == activeID } }

    // MARK: Page d'accueil (vue WebKit partagée)

    /// Pont JavaScript → appli : la page d'accueil appelle window.ipc.postMessage('nav:…').
    private static let ipcShim = WKUserScript(source: """
    window.ipc = { postMessage: function (m) { window.webkit.messageHandlers.cyberx.postMessage(String(m)); } };
    """, injectionTime: .atDocumentStart, forMainFrameOnly: true)

    lazy var startWebView: WKWebView = {
        let config = WKWebViewConfiguration()
        config.userContentController.addUserScript(Self.ipcShim)
        config.userContentController.add(self, name: "cyberx")
        let wv = WKWebView(frame: .zero, configuration: config)
        wv.isOpaque = false
        wv.backgroundColor = .black
        wv.scrollView.isScrollEnabled = false
        wv.scrollView.contentInsetAdjustmentBehavior = .never
        wv.navigationDelegate = self
        return wv
    }()
    private var startSignature = ""

    /// Recharge la page d'accueil si le thème, les favoris ou le mode privé ont changé.
    func refreshStartPage(isPrivate: Bool) {
        let sig = "\(theme.id)|\(engine.id)|\(isPrivate)|\(store.bookmarks.prefix(8).map { $0.url }.joined())"
        guard sig != startSignature else { return }
        startSignature = sig
        let html = StartPageHTML.build(theme: theme, engine: engine, bookmarks: store.bookmarks, isPrivate: isPrivate)
        startWebView.loadHTMLString(html, baseURL: URL(string: "https://cyberx.local/"))
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? String, body.hasPrefix("nav:") else { return }
        haptic()
        navigate(String(body.dropFirst(4)))
    }

    /// Petit retour haptique pour les actions (ouvrir, fermer, favori…).
    func haptic(_ style: UIImpactFeedbackGenerator.FeedbackStyle = .light) {
        UIImpactFeedbackGenerator(style: style).impactOccurred()
    }
    var engine: SearchEngine { SearchEngine.get(store.settings.search) }
    var settings: Settings { store.settings }

    override init() {
        let s = Store.normal()
        store = s
        theme = Themes.get(s.settings.theme)
        super.init()
        restoreSession()
        timer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.persist() }
        }
        Task { await loadRules() }
    }

    // MARK: Vues WebKit

    private static let youtubeScript = WKUserScript(source: """
    (function () {
      if (!/(^|\\.)youtube\\.com$/.test(location.hostname)) return;
      var css = 'ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ytd-promoted-sparkles-web-renderer,ytd-display-ad-renderer,' +
        'ytd-banner-promo-renderer,ytd-statement-banner-renderer,ytd-companion-slot-renderer,#player-ads,#masthead-ad,' +
        '.ytp-ad-overlay-container,.ytp-ad-image-overlay,ytm-promoted-sparkles-web-renderer,ad-slot-renderer,ytm-companion-ad-renderer' +
        '{display:none!important}';
      var style = null, mutedByUs = false;
      setInterval(function () {
        var on = window.__cyberxShield === true;
        if (on && !style && document.documentElement) {
          style = document.createElement('style'); style.textContent = css; document.documentElement.appendChild(style);
        }
        if (!on && style) { style.remove(); style = null; }
        var player = document.querySelector('.html5-video-player');
        var video = player && player.querySelector('video');
        var ad = !!(player && player.classList.contains('ad-showing'));
        if (on && ad && video) {
          var skip = document.querySelector('.ytp-skip-ad-button,.ytp-ad-skip-button,.ytp-ad-skip-button-modern');
          if (skip) skip.click();
          if (!video.muted) { video.muted = true; mutedByUs = true; }
          if (isFinite(video.duration) && video.duration > 0) video.currentTime = video.duration;
        } else if (!ad && mutedByUs && video) { video.muted = false; mutedByUs = false; }
      }, 300);
    })();
    """, injectionTime: .atDocumentEnd, forMainFrameOnly: true)

    func makeWebView(isPrivate: Bool, configuration: WKWebViewConfiguration? = nil) -> WKWebView {
        let config = configuration ?? WKWebViewConfiguration()
        if configuration == nil {
            config.websiteDataStore = isPrivate ? .nonPersistent() : (secretDataStore ?? .default())
            config.allowsInlineMediaPlayback = true
            config.mediaTypesRequiringUserActionForPlayback = []
            config.preferences.isElementFullscreenEnabled = true
            config.userContentController.addUserScript(Self.youtubeScript)
        }
        let wv = WKWebView(frame: .zero, configuration: config)
        wv.allowsBackForwardNavigationGestures = true
        wv.isInspectable = true
        wv.navigationDelegate = self
        wv.uiDelegate = self
        wv.backgroundColor = .clear
        wv.isOpaque = false
        let refresh = UIRefreshControl()
        refresh.addAction(UIAction { [weak wv, weak refresh] _ in
            wv?.reload()
            refresh?.endRefreshing()
        }, for: .valueChanged)
        wv.scrollView.refreshControl = refresh
        return wv
    }

    // MARK: Onglets

    @discardableResult
    func newTab(isPrivate: Bool = false, url: URL? = nil) -> Tab {
        let tab = Tab(webView: makeWebView(isPrivate: isPrivate), isPrivate: isPrivate, showsStart: url == nil)
        withAnimation(.spring(response: 0.35, dampingFraction: 0.85)) {
            tabs.append(tab)
            activeID = tab.id
        }
        if let url { load(url, in: tab) }
        sessionDirty = true
        return tab
    }

    func select(_ tab: Tab) {
        haptic()
        withAnimation(.easeInOut(duration: 0.25)) { activeID = tab.id }
        sessionDirty = true
    }

    func close(_ tab: Tab) {
        tab.webView.stopLoading()
        guard let i = tabs.firstIndex(where: { $0.id == tab.id }) else { return }
        haptic()
        _ = withAnimation(.spring(response: 0.35, dampingFraction: 0.85)) { tabs.remove(at: i) }
        if tabs.isEmpty {
            newTab()
        } else if activeID == tab.id {
            activeID = tabs[min(i, tabs.count - 1)].id
        }
        sessionDirty = true
    }

    func closeAll() {
        tabs.forEach { $0.webView.stopLoading() }
        tabs.removeAll()
        newTab()
    }

    private func tab(for webView: WKWebView) -> Tab? { tabs.first { $0.webView === webView } }

    // MARK: Navigation

    /// Barre d'adresse : code secret, adresse ou recherche.
    func navigate(_ text: String) {
        let input = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !input.isEmpty else { return }
        if trySecret(input) { return }
        guard let url = resolve(input) else { return }
        if let tab = active { load(url, in: tab) } else { newTab(url: url) }
    }

    func resolve(_ input: String) -> URL? {
        let lower = input.lowercased()
        if lower.hasPrefix("http://") || lower.hasPrefix("https://") { return URL(string: input) }
        let looksLikeHost = !input.contains(" ") && (lower.hasPrefix("localhost") ||
            (input.contains(".") && !input.hasPrefix(".") && !input.hasSuffix(".")))
        if looksLikeHost, let url = URL(string: "https://" + input) { return url }
        let q = input.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? input
        return URL(string: engine.prefix + q)
    }

    func load(_ url: URL, in tab: Tab) {
        tab.showsStart = false
        tab.webView.load(URLRequest(url: url))
        sessionDirty = true
    }

    func goHome() {
        guard let tab = active else { return }
        tab.webView.stopLoading()
        tab.showsStart = true
        sessionDirty = true
    }

    // MARK: Favoris, historique, réglages

    func isBookmarked(_ tab: Tab?) -> Bool {
        guard let u = tab?.url?.absoluteString, !(tab?.showsStart ?? true) else { return false }
        return store.isBookmarked(u)
    }

    func toggleBookmark() {
        guard let tab = active, !tab.showsStart, let u = tab.url?.absoluteString, u.hasPrefix("http") else { return }
        let was = store.isBookmarked(u)
        store.toggleBookmark(url: u, title: tab.title)
        haptic(.medium)
        revision += 1
        show(was ? "Retiré des favoris" : "★ Ajouté aux favoris")
    }

    func removeBookmark(_ b: Bookmark) { store.removeBookmark(b); revision += 1 }
    func deleteHistory(_ h: HistoryEntry) { store.deleteHistory(h); revision += 1 }
    func clearHistory() { store.clearHistory(); revision += 1 }

    func setTheme(_ id: String) {
        store.settings.theme = id
        store.saveSettings()
        theme = Themes.get(id)
    }

    func setSearch(_ id: String) {
        store.settings.search = id
        store.saveSettings()
        revision += 1
    }

    func show(_ message: String) {
        withAnimation(.spring(response: 0.4, dampingFraction: 0.8)) { toast = message }
        Task {
            try? await Task.sleep(nanoseconds: 2_200_000_000)
            if toast == message { withAnimation(.easeOut(duration: 0.3)) { toast = nil } }
        }
    }

    // MARK: Bouclier

    private func loadRules() async {
        guard let ruleStore = WKContentRuleListStore.default() else { return }
        let version = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0"
        let files = (Bundle.main.urls(forResourcesWithExtension: "json", subdirectory: nil) ?? [])
            .filter { $0.lastPathComponent.hasPrefix("blocklist-") }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
        var lists: [WKContentRuleList] = []
        for file in files {
            let id = "cyberx-\(version)-\(file.deletingPathExtension().lastPathComponent)"
            // Déjà compilée lors d'un lancement précédent (éventuellement en plusieurs morceaux) ?
            let known = UserDefaults.standard.stringArray(forKey: id) ?? [id]
            var cached: [WKContentRuleList] = []
            for k in known { if let l = await lookUp(ruleStore, k) { cached.append(l) } }
            if !cached.isEmpty && cached.count == known.count {
                lists += cached
                continue
            }
            guard let json = try? String(contentsOf: file, encoding: .utf8) else { continue }
            let compiled = await compileSplitting(ruleStore, id, json, depth: 0)
            UserDefaults.standard.set(compiled.map { $0.identifier }, forKey: id)
            lists += compiled
        }
        ruleLists = lists
        tabs.forEach { applyRules(to: $0.webView, host: $0.url?.host) }
    }

    /// Compile une liste ; si WebKit la refuse (une règle invalide suffit), la coupe en deux
    /// et réessaie, pour ne perdre que la partie fautive.
    private func compileSplitting(_ store: WKContentRuleListStore, _ id: String, _ json: String, depth: Int) async -> [WKContentRuleList] {
        if let list = await compile(store, id, json) { return [list] }
        guard depth < 6,
              let data = json.data(using: .utf8),
              let rules = try? JSONSerialization.jsonObject(with: data) as? [Any], rules.count > 1 else { return [] }
        let mid = rules.count / 2
        var result: [WKContentRuleList] = []
        for (n, part) in [Array(rules[..<mid]), Array(rules[mid...])].enumerated() {
            guard let d = try? JSONSerialization.data(withJSONObject: part),
                  let text = String(data: d, encoding: .utf8) else { continue }
            result += await compileSplitting(store, "\(id)-\(n)", text, depth: depth + 1)
        }
        return result
    }

    private func lookUp(_ store: WKContentRuleListStore, _ id: String) async -> WKContentRuleList? {
        await withCheckedContinuation { cont in
            store.lookUpContentRuleList(forIdentifier: id) { list, _ in cont.resume(returning: list) }
        }
    }

    private func compile(_ store: WKContentRuleListStore, _ id: String, _ json: String) async -> WKContentRuleList? {
        await withCheckedContinuation { cont in
            store.compileContentRuleList(forIdentifier: id, encodedContentRuleList: json) { list, error in
                if let error { print("Liste \(id) refusée : \(error)") }
                cont.resume(returning: list)
            }
        }
    }

    func shieldActive(on host: String?) -> Bool {
        guard store.settings.adblock else { return false }
        guard let host = host?.lowercased() else { return true }
        let h = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
        return !store.settings.allowlist.contains(h)
    }

    private func applyRules(to webView: WKWebView, host: String?) {
        let ucc = webView.configuration.userContentController
        ucc.removeAllContentRuleLists()
        if shieldActive(on: host) { ruleLists.forEach { ucc.add($0) } }
    }

    func toggleSiteShield() {
        guard let tab = active, let host = tab.url?.host else { return }
        let h = hostOf(tab.url!.absoluteString)
        if let i = store.settings.allowlist.firstIndex(of: h) {
            store.settings.allowlist.remove(at: i)
            show("🛡 Bouclier activé sur \(h)")
        } else {
            store.settings.allowlist.append(h)
            show("Bouclier désactivé sur \(h)")
        }
        store.saveSettings()
        revision += 1
        applyRules(to: tab.webView, host: host)
        tab.webView.reload()
    }

    func setAdblock(_ on: Bool) {
        store.settings.adblock = on
        store.saveSettings()
        revision += 1
        tabs.forEach { applyRules(to: $0.webView, host: $0.url?.host) }
    }

    func removeAllow(_ host: String) {
        store.settings.allowlist.removeAll { $0 == host }
        store.saveSettings()
        revision += 1
    }

    // MARK: Espace secret

    var isSecret: Bool { secret }

    private func trySecret(_ input: String) -> Bool {
        if let code = secretCode {
            if input == code { exitSecret(); return true }
            return false
        }
        guard let key = Secret.unlock(input) else { return false }
        enterSecret(code: input, key: key)
        return true
    }

    private func enterSecret(code: String, key: SymmetricKey) {
        persist(force: true)
        tabs.forEach { $0.webView.stopLoading() }
        tabs.removeAll()
        parked = store
        store = Store(dir: Secret.dir, key: key)
        secretDataStore = WKWebsiteDataStore(forIdentifier: Secret.dataStoreID(key))
        secretCode = code
        secret = true
        theme = Themes.get(store.settings.theme)
        restoreSession()
        revision += 1
        show("🔒 Espace secret")
    }

    func exitSecret() {
        guard secret else { return }
        persist(force: true)
        tabs.forEach { $0.webView.stopLoading() }
        tabs.removeAll()
        if let parked { store = parked }
        parked = nil
        secretDataStore = nil
        secretCode = nil
        secret = false
        theme = Themes.get(store.settings.theme)
        restoreSession()
        revision += 1
    }

    func changeSecretCode(_ code: String) {
        guard secret else { return }
        guard Secret.valid(code) else { show("Code refusé : 4 caractères minimum, sans espace"); return }
        let key = Secret.setCode(code)
        store.rekey(key)
        secretCode = code
        show("✓ Nouveau code secret enregistré")
    }

    // MARK: Session et sauvegarde

    private func restoreSession() {
        let session = store.loadSession()
        let urls = session.tabs.compactMap { URL(string: $0) }
        if urls.isEmpty {
            newTab()
        } else {
            urls.forEach { newTab(url: $0) }
            activeID = tabs[min(session.active, tabs.count - 1)].id
        }
        sessionDirty = false
    }

    func persist(force: Bool = false) {
        if sessionDirty || force {
            sessionDirty = false
            var s = Session()
            for t in tabs where !t.isPrivate && !t.showsStart {
                guard let u = t.url?.absoluteString, u.hasPrefix("http") else { continue }
                if t.id == activeID { s.active = s.tabs.count }
                s.tabs.append(u)
            }
            store.saveSession(s)
        }
        store.flush()
    }

    // MARK: WKNavigationDelegate

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if webView === startWebView {
            if navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url,
               ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
                if let tab = active { load(url, in: tab) } else { newTab(url: url) }
                decisionHandler(.cancel)
            } else {
                decisionHandler(.allow)
            }
            return
        }
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(),
           !["http", "https", "about", "data", "blob", "file"].contains(scheme) {
            // tel:, mailto:, applis… : ouverts par iOS.
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        if navigationAction.targetFrame?.isMainFrame ?? false {
            applyRules(to: webView, host: navigationAction.request.url?.host)
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView !== startWebView, let tab = tab(for: webView) else { return }
        let on = shieldActive(on: webView.url?.host)
        webView.evaluateJavaScript("window.__cyberxShield = \(on);", completionHandler: nil)
        if !tab.isPrivate, let u = webView.url?.absoluteString, u.hasPrefix("http") {
            store.addHistory(url: u, title: webView.title ?? "")
        }
        sessionDirty = true
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // MARK: WKUIDelegate

    /// Nouvelle fenêtre (lien « nouvel onglet », popup de connexion Google…) : nouvel onglet
    /// créé avec la configuration fournie, pour garder le lien avec la page d'origine.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        let parentPrivate = tab(for: webView)?.isPrivate ?? false
        let wv = makeWebView(isPrivate: parentPrivate, configuration: configuration)
        let tab = Tab(webView: wv, isPrivate: parentPrivate, showsStart: false)
        tabs.append(tab)
        activeID = tab.id
        return wv
    }

    func webViewDidClose(_ webView: WKWebView) {
        if let tab = tab(for: webView) { close(tab) }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: frame.request.url?.host, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert) { completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: frame.request.url?.host, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert) { completionHandler(false) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: frame.request.url?.host, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(alert.textFields?.first?.text) })
        present(alert) { completionHandler(nil) }
    }

    private func present(_ vc: UIViewController, otherwise fallback: () -> Void) {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController
        while let p = top?.presentedViewController { top = p }
        guard let top else { fallback(); return }
        top.present(vc, animated: true)
    }
}
