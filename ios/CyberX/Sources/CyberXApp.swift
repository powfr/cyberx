import SwiftUI
import WebKit

@main
struct CyberXApp: App {
    @StateObject private var browser = BrowserModel()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(browser)
                .preferredColorScheme(browser.theme.isLight ? .light : .dark)
                .tint(browser.theme.accent)
        }
        .onChange(of: phase) { _, newPhase in
            // L'app passe en arrière-plan : on enregistre tout de suite.
            if newPhase != .active { browser.persist(force: true) }
        }
    }
}

/// Affiche la vue WebKit d'un onglet.
struct WebViewContainer: UIViewRepresentable {
    let webView: WKWebView
    func makeUIView(context: Context) -> WKWebView { webView }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

struct ContentView: View {
    @EnvironmentObject var b: BrowserModel

    var body: some View {
        ZStack {
            b.theme.bg.ignoresSafeArea()
            if let tab = b.active {
                TabPage(tab: tab)
                    .id(tab.id)
                    .transition(.opacity.combined(with: .scale(scale: 0.985)))
            }
        }
        .animation(.easeInOut(duration: 0.25), value: b.activeID)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let tab = b.active { BottomBar(tab: tab).id(tab.id) }
        }
        .overlay(alignment: .top) {
            if let t = b.toast {
                Text(t)
                    .font(.subheadline.weight(.semibold))
                    .padding(.horizontal, 16).padding(.vertical, 10)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: b.theme.isRuines ? 4 : 22))
                    .overlay(RoundedRectangle(cornerRadius: b.theme.isRuines ? 4 : 22).stroke(b.theme.isRuines ? b.theme.accent.opacity(0.5) : b.theme.border))
                    .fontWidth(b.theme.isRuines ? .condensed : .standard)
                    .padding(.top, 8)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .animation(.spring(duration: 0.3), value: b.toast)
        .sheet(isPresented: $b.showTabs) { TabsView().environmentObject(b) }
        .sheet(item: $b.panel) { p in PanelView(panel: p).environmentObject(b) }
    }
}

/// Contenu d'un onglet : page web, ou page d'accueil CyberX.
struct TabPage: View {
    @EnvironmentObject var b: BrowserModel
    @ObservedObject var tab: Tab

    var body: some View {
        ZStack(alignment: .top) {
            WebViewContainer(webView: tab.webView)
                .opacity(tab.showsStart ? 0 : 1)
            if tab.showsStart {
                StartPage(tab: tab)
            }
            if tab.isLoading && !tab.showsStart {
                ProgressView(value: tab.progress)
                    .progressViewStyle(.linear)
                    .tint(b.theme.accent)
                    .frame(height: 2)
            }
        }
    }
}
