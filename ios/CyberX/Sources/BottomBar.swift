import SwiftUI
import WebKit

/// Bouton qui s'enfonce légèrement quand on appuie dessus.
struct PressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.88 : 1)
            .opacity(configuration.isPressed ? 0.7 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.6), value: configuration.isPressed)
    }
}

struct Suggestion: Identifiable {
    let icon: String
    let title: String
    let url: String
    var id: String { url }
}

/// Barre du bas (comme Safari) : adresse, suggestions, et boutons de navigation.
struct BottomBar: View {
    @EnvironmentObject var b: BrowserModel
    @ObservedObject var tab: Tab
    @State private var text = ""
    @FocusState private var focused: Bool

    private var t: Theme { b.theme }

    var body: some View {
        VStack(spacing: 8) {
            if focused && !text.trimmingCharacters(in: .whitespaces).isEmpty {
                suggestions
            }
            addressField
            if !focused { toolbar.transition(.move(edge: .bottom).combined(with: .opacity)) }
        }
        .padding(.horizontal, 12)
        .padding(.top, 8)
        .padding(.bottom, 2)
        .background(
            t.bg.opacity(0.92)
                .background(.ultraThinMaterial)
                .ignoresSafeArea(edges: .bottom)
        )
        .overlay(alignment: .top) { Rectangle().fill(t.border.opacity(0.6)).frame(height: 0.5) }
        .onAppear { text = display }
        .onChange(of: tab.url) { _, _ in if !focused { text = display } }
        .onChange(of: tab.showsStart) { _, _ in if !focused { text = display } }
        .animation(.easeOut(duration: 0.18), value: focused)
    }

    private var display: String {
        guard !tab.showsStart, let url = tab.url else { return "" }
        return url.absoluteString
    }

    // MARK: Champ d'adresse

    private var addressField: some View {
        HStack(spacing: 10) {
            Image(systemName: icon)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(tab.isPrivate ? Color.purple : (b.secret ? Color.orange : t.muted))
            TextField("Rechercher ou saisir une adresse", text: $text)
                .focused($focused)
                .keyboardType(.webSearch)
                .submitLabel(.go)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .foregroundStyle(t.text)
                .onSubmit { submit(text) }
            if focused && !text.isEmpty {
                Button { text = "" } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(t.muted)
                }
            } else if !tab.showsStart {
                Button {
                    if tab.isLoading { tab.webView.stopLoading() } else { tab.webView.reload() }
                } label: {
                    Image(systemName: tab.isLoading ? "xmark" : "arrow.clockwise")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(t.text)
                }
            }
        }
        .padding(.horizontal, 14)
        .frame(height: 46)
        .background(t.surface, in: RoundedRectangle(cornerRadius: t.radius, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: t.radius, style: .continuous)
                .stroke(focused ? t.accent : (b.secret ? Color.orange.opacity(0.7) : t.border), lineWidth: focused ? 1.5 : 1)
        )
        .shadow(color: focused && t.isRuines ? t.accent.opacity(0.25) : .clear, radius: 12)
        .fontWidth(t.isRuines ? .condensed : .standard)
        .animation(.easeOut(duration: 0.2), value: focused)
        .onChange(of: focused) { _, isFocused in
            if isFocused { text = display } else { text = display }
        }
    }

    private var icon: String {
        if tab.isPrivate { return "eyeglasses" }
        if b.secret { return "lock.fill" }
        if tab.showsStart { return "magnifyingglass" }
        return tab.url?.scheme == "https" ? "lock" : "exclamationmark.triangle"
    }

    private func submit(_ value: String) {
        focused = false
        b.navigate(value)
        text = display
    }

    // MARK: Suggestions

    private var suggestions: some View {
        let q = text.lowercased().trimmingCharacters(in: .whitespaces)
        _ = b.revision
        var items: [Suggestion] = []
        var seen = Set<String>()
        for bm in b.store.bookmarks where items.count < 4 {
            if (bm.url.lowercased().contains(q) || bm.title.lowercased().contains(q)) && seen.insert(bm.url).inserted {
                items.append(Suggestion(icon: "star.fill", title: bm.title, url: bm.url))
            }
        }
        for h in b.store.history.reversed() where items.count < 6 {
            if (h.url.lowercased().contains(q) || h.title.lowercased().contains(q)) && seen.insert(h.url).inserted {
                items.append(Suggestion(icon: "clock", title: h.title, url: h.url))
            }
        }
        return VStack(spacing: 0) {
            row(icon: "magnifyingglass", title: text, subtitle: "Rechercher avec \(b.engine.name)") { submit(text) }
            ForEach(items) { it in
                Divider().overlay(t.border)
                row(icon: it.icon, title: it.title, subtitle: it.url) { submit(it.url) }
            }
        }
        .background(t.surface, in: RoundedRectangle(cornerRadius: t.radius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: t.radius, style: .continuous).stroke(t.border))
        .transition(.opacity.combined(with: .move(edge: .bottom)))
    }

    private func row(icon: String, title: String, subtitle: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon).foregroundStyle(icon == "star.fill" ? Color.yellow : t.muted).frame(width: 20)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).foregroundStyle(t.text).lineLimit(1)
                    Text(subtitle).font(.caption).foregroundStyle(t.muted).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: Boutons

    private var toolbar: some View {
        HStack {
            barButton("chevron.backward", enabled: tab.canGoBack && !tab.showsStart) { tab.webView.goBack() }
            Spacer()
            barButton("chevron.forward", enabled: tab.canGoForward) {
                tab.showsStart = false
                tab.webView.goForward()
            }
            Spacer()
            barButton("house") { b.goHome() }
            Spacer()
            Button { b.showTabs = true } label: {
                Text("\(b.tabs.count)")
                    .font(.footnote.weight(.bold))
                    .frame(width: 24, height: 24)
                    .overlay(RoundedRectangle(cornerRadius: t.isRuines ? 2 : 6).stroke(t.isRuines ? t.accent : t.text, lineWidth: 1.6))
                    .foregroundStyle(t.text)
                    .frame(width: 44, height: 40)
            }
            Spacer()
            MainMenu(tab: tab)
        }
        .padding(.horizontal, 6)
    }

    private func barButton(_ name: String, enabled: Bool = true, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: name)
                .font(.system(size: 19, weight: .medium))
                .frame(width: 44, height: 40)
                .foregroundStyle(enabled ? (t.isRuines ? Color(hex: 0xcdbf9f) : t.text) : t.muted.opacity(0.5))
        }
        .buttonStyle(PressStyle())
        .disabled(!enabled)
    }
}

/// Menu « … » : onglets, favoris, historique, bouclier, paramètres, partage.
struct MainMenu: View {
    @EnvironmentObject var b: BrowserModel
    @ObservedObject var tab: Tab

    var body: some View {
        Menu {
            Button { b.newTab() } label: { Label("Nouvel onglet", systemImage: "plus.square") }
            Button { b.newTab(isPrivate: true) } label: { Label("Onglet privé", systemImage: "eyeglasses") }
            Divider()
            if !tab.showsStart {
                Button { b.toggleBookmark() } label: {
                    b.isBookmarked(tab)
                        ? Label("Retirer des favoris", systemImage: "star.slash")
                        : Label("Ajouter aux favoris", systemImage: "star")
                }
                if let url = tab.url {
                    ShareLink(item: url) { Label("Partager", systemImage: "square.and.arrow.up") }
                }
                if b.settings.adblock, tab.url?.host != nil {
                    Button { b.toggleSiteShield() } label: {
                        b.shieldActive(on: tab.url?.host)
                            ? Label("Désactiver le bouclier sur ce site", systemImage: "shield.slash")
                            : Label("Activer le bouclier sur ce site", systemImage: "shield")
                    }
                }
                Divider()
            }
            Button { b.panel = .bookmarks } label: { Label("Favoris", systemImage: "book") }
            Button { b.panel = .history } label: { Label("Historique", systemImage: "clock") }
            Button { b.panel = .settings } label: { Label("Paramètres", systemImage: "gearshape") }
            if b.secret {
                Divider()
                Button(role: .destructive) { b.exitSecret() } label: { Label("Fermer l'espace secret", systemImage: "lock") }
            }
        } label: {
            Image(systemName: "ellipsis.circle")
                .font(.system(size: 19, weight: .medium))
                .frame(width: 44, height: 40)
                .foregroundStyle(b.theme.text)
        }
    }
}
