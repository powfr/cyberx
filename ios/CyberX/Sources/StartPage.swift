import SwiftUI
import WebKit

/// Page d'accueil : la même page que CyberX sur PC (horloge, recherche, raccourcis) et,
/// avec le thème « Ruines », le quartier en ruines en pixel art 3D (WebGL).
/// Une seule vue WebKit est partagée par tous les onglets ; la recherche et les raccourcis
/// sont relayés à l'appli (code secret compris).
struct StartPage: View {
    @EnvironmentObject var b: BrowserModel
    @ObservedObject var tab: Tab

    var body: some View {
        StartWebView(webView: b.startWebView)
            .ignoresSafeArea(edges: .top)
            .onAppear { b.refreshStartPage(isPrivate: tab.isPrivate) }
            .onChange(of: b.revision) { _, _ in b.refreshStartPage(isPrivate: tab.isPrivate) }
            .onChange(of: b.theme.id) { _, _ in b.refreshStartPage(isPrivate: tab.isPrivate) }
    }
}

struct StartWebView: UIViewRepresentable {
    let webView: WKWebView
    func makeUIView(context: Context) -> WKWebView { webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

/// Construit la page d'accueil à partir des fichiers partagés avec la version PC.
enum StartPageHTML {
    private static func resource(_ name: String, _ ext: String) -> String {
        guard let url = Bundle.main.url(forResource: name, withExtension: ext),
              let text = try? String(contentsOf: url, encoding: .utf8) else { return "" }
        return text
    }

    private static let template = resource("newtab", "html")
    private static let scene = resource("scene3d", "js")
    private static let logo = resource("logo", "svg")

    /// JSON sûr à insérer dans une balise <script>.
    private static func json(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]),
              let text = String(data: data, encoding: .utf8) else { return "null" }
        return text.replacingOccurrences(of: "<", with: "\\u003c")
    }

    static func build(theme: Theme, engine: SearchEngine, bookmarks: [Bookmark], isPrivate: Bool) -> String {
        let tiles = bookmarks.prefix(8).map { ["url": $0.url, "title": $0.title] }
        return template
            .replacingOccurrences(of: "{{LOGO}}", with: logo)
            .replacingOccurrences(of: "{{SCENE3D}}", with: scene)
            .replacingOccurrences(of: "{{THEME_CSS}}", with: theme.css)
            .replacingOccurrences(of: "{{THEME_ID}}", with: theme.id)
            .replacingOccurrences(of: "{{SEARCH_PREFIX}}", with: json(engine.prefix))
            .replacingOccurrences(of: "{{ENGINE_NAME}}", with: json(engine.name))
            .replacingOccurrences(of: "{{TILES}}", with: json(tiles))
            .replacingOccurrences(of: "{{PRIVATE}}", with: isPrivate ? "true" : "false")
            .replacingOccurrences(of: "<meta charset=\"utf-8\">",
                                  with: "<meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover\">")
    }
}
