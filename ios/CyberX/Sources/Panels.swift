import SwiftUI

/// Sélecteur d'onglets (grille de cartes).
struct TabsView: View {
    @EnvironmentObject var b: BrowserModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 14), GridItem(.flexible(), spacing: 14)], spacing: 14) {
                    ForEach(b.tabs) { tab in
                        TabCard(tab: tab, active: tab.id == b.activeID)
                            .onTapGesture { b.select(tab); dismiss() }
                            .transition(.scale(scale: 0.8).combined(with: .opacity))
                    }
                }
                .padding(16)
                .animation(.spring(response: 0.35, dampingFraction: 0.8), value: b.tabs.count)
            }
            .background(b.theme.bg)
            .navigationTitle(b.secret ? "🔒 Onglets secrets" : "\(b.tabs.count) onglet\(b.tabs.count > 1 ? "s" : "")")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItemGroup(placement: .bottomBar) {
                    Button { b.newTab(isPrivate: true); dismiss() } label: { Label("Privé", systemImage: "eyeglasses") }
                    Spacer()
                    Button { b.newTab(); dismiss() } label: { Image(systemName: "plus").font(.title3.weight(.semibold)) }
                    Spacer()
                    Button("OK") { dismiss() }.fontWeight(.semibold)
                }
                ToolbarItem(placement: .topBarLeading) {
                    Button("Tout fermer", role: .destructive) { b.closeAll(); dismiss() }
                }
            }
        }
        .presentationDragIndicator(.visible)
    }
}

struct TabCard: View {
    @EnvironmentObject var b: BrowserModel
    @ObservedObject var tab: Tab
    let active: Bool

    var body: some View {
        let t = b.theme
        let host = tab.showsStart ? "" : hostOf(tab.urlString)
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(tab.isPrivate ? "🕶" : String(host.prefix(1)).uppercased())
                    .font(.headline.weight(.heavy))
                    .foregroundStyle(.white)
                    .frame(width: 34, height: 34)
                    .background(LinearGradient(colors: tab.isPrivate ? [.purple, .pink] : siteColors(host.isEmpty ? "cyberx" : host),
                                               startPoint: .topLeading, endPoint: .bottomTrailing),
                                in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                Spacer()
                Button { b.close(tab) } label: {
                    Image(systemName: "xmark").font(.caption.weight(.bold)).foregroundStyle(t.muted)
                        .frame(width: 28, height: 28).background(t.surface2, in: Circle())
                }
                .buttonStyle(.plain)
            }
            Text(t.isRuines ? tab.displayTitle.uppercased() : tab.displayTitle)
                .font(.subheadline.weight(.semibold)).fontWidth(t.isRuines ? .condensed : .standard)
                .foregroundStyle(t.text).lineLimit(2)
            Text(host.isEmpty ? " " : host).font(.caption).foregroundStyle(t.muted).lineLimit(1)
        }
        .padding(14)
        .frame(maxWidth: .infinity, minHeight: 130, alignment: .topLeading)
        .background(t.surface, in: RoundedRectangle(cornerRadius: t.isRuines ? 4 : 18, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: t.isRuines ? 4 : 18, style: .continuous)
            .stroke(active ? (tab.isPrivate ? Color.purple : t.accent) : t.border, lineWidth: active ? 2 : 1))
    }
}

/// Historique, favoris et paramètres.
struct PanelView: View {
    @EnvironmentObject var b: BrowserModel
    @Environment(\.dismiss) private var dismiss
    let panel: Panel

    var body: some View {
        NavigationStack {
            Group {
                switch panel {
                case .history: HistoryList()
                case .bookmarks: BookmarkList()
                case .settings: SettingsView()
                }
            }
            .scrollContentBackground(.hidden)
            .background(b.theme.bg)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("OK") { dismiss() }.fontWeight(.semibold) } }
        }
    }
}

struct HistoryList: View {
    @EnvironmentObject var b: BrowserModel
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var confirmClear = false

    var body: some View {
        _ = b.revision
        let q = query.lowercased()
        let items = b.store.history.reversed().filter {
            q.isEmpty || $0.title.lowercased().contains(q) || $0.url.lowercased().contains(q)
        }
        let groups = Dictionary(grouping: items.prefix(1500)) { Calendar.current.startOfDay(for: Date(timeIntervalSince1970: $0.ts)) }
        let days = groups.keys.sorted(by: >)
        return List {
            if items.isEmpty {
                Text(q.isEmpty ? "L'historique est vide." : "Aucun résultat.").foregroundStyle(b.theme.muted)
            }
            ForEach(days, id: \.self) { day in
                Section(dayLabel(day)) {
                    ForEach(groups[day] ?? []) { h in
                        Button {
                            if let url = URL(string: h.url) { b.newTab(url: url) }
                            dismiss()
                        } label: { SiteRow(title: h.title, url: h.url) }
                        .swipeActions { Button("Supprimer", role: .destructive) { b.deleteHistory(h) } }
                    }
                }
                .listRowBackground(b.theme.surface)
            }
        }
        .searchable(text: $query, prompt: "Rechercher dans l'historique")
        .navigationTitle("Historique")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button("Tout effacer", role: .destructive) { confirmClear = true }.disabled(b.store.history.isEmpty)
            }
        }
        .confirmationDialog("Effacer tout l'historique ?", isPresented: $confirmClear, titleVisibility: .visible) {
            Button("Tout effacer", role: .destructive) { b.clearHistory() }
        }
    }

    private func dayLabel(_ day: Date) -> String {
        if Calendar.current.isDateInToday(day) { return "Aujourd'hui" }
        if Calendar.current.isDateInYesterday(day) { return "Hier" }
        return day.formatted(.dateTime.weekday(.wide).day().month(.wide).locale(Locale(identifier: "fr_FR")))
    }
}

struct BookmarkList: View {
    @EnvironmentObject var b: BrowserModel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        _ = b.revision
        return List {
            if b.store.bookmarks.isEmpty {
                Text("Aucun favori. Menu ··· → Ajouter aux favoris.").foregroundStyle(b.theme.muted)
            }
            ForEach(b.store.bookmarks) { bm in
                Button {
                    if let url = URL(string: bm.url) { b.newTab(url: url) }
                    dismiss()
                } label: { SiteRow(title: bm.title, url: bm.url) }
                .swipeActions { Button("Supprimer", role: .destructive) { b.removeBookmark(bm) } }
            }
            .listRowBackground(b.theme.surface)
        }
        .navigationTitle("Favoris")
    }
}

struct SiteRow: View {
    @EnvironmentObject var b: BrowserModel
    let title: String
    let url: String

    var body: some View {
        let host = hostOf(url)
        HStack(spacing: 12) {
            Text(String(host.prefix(1)).uppercased())
                .font(.subheadline.weight(.heavy)).foregroundStyle(.white)
                .frame(width: 30, height: 30)
                .background(LinearGradient(colors: siteColors(host), startPoint: .topLeading, endPoint: .bottomTrailing),
                            in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundStyle(b.theme.text).lineLimit(1)
                Text(url).font(.caption).foregroundStyle(b.theme.muted).lineLimit(1)
            }
        }
    }
}

struct SettingsView: View {
    @EnvironmentObject var b: BrowserModel
    @State private var newCode = ""

    var body: some View {
        _ = b.revision
        let t = b.theme
        return List {
            Section("Thème") {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 12) {
                        ForEach(Themes.all) { th in
                            Button { b.setTheme(th.id) } label: {
                                VStack(alignment: .leading, spacing: 8) {
                                    ZStack(alignment: .topLeading) {
                                        RoundedRectangle(cornerRadius: 10).fill(th.bg)
                                        VStack(alignment: .leading, spacing: 6) {
                                            RoundedRectangle(cornerRadius: 3).fill(th.surface).frame(height: 12)
                                            Capsule().fill(th.accent).frame(width: 60, height: 7)
                                            Capsule().fill(th.accent2).frame(width: 34, height: 7)
                                        }
                                        .padding(8)
                                    }
                                    .frame(width: 110, height: 70)
                                    Text(th.name).font(.caption.weight(.semibold)).foregroundStyle(t.text)
                                }
                                .padding(8)
                                .background(t.surface2, in: RoundedRectangle(cornerRadius: 14))
                                .overlay(RoundedRectangle(cornerRadius: 14).stroke(th.id == t.id ? t.accent : .clear, lineWidth: 2))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.vertical, 6)
                }
            }
            .listRowBackground(t.surface)

            Section("Recherche") {
                Picker("Moteur de recherche", selection: Binding(get: { b.settings.search }, set: { b.setSearch($0) })) {
                    ForEach(SearchEngine.all) { Text($0.name).tag($0.id) }
                }
            }
            .listRowBackground(t.surface)

            Section {
                Toggle("Bloquer les pubs et les traqueurs", isOn: Binding(get: { b.settings.adblock }, set: { b.setAdblock($0) }))
                ForEach(b.settings.allowlist, id: \.self) { host in
                    HStack {
                        Text(host)
                        Spacer()
                        Button("Réactiver") { b.removeAllow(host) }.font(.caption)
                    }
                }
            } header: {
                Text("🛡 Bouclier")
            } footer: {
                Text("Listes EasyList, EasyPrivacy et Liste FR, appliquées par WebKit. Les sites listés ici ne sont pas filtrés.")
            }
            .listRowBackground(t.surface)

            if b.secret {
                Section {
                    SecureField("Nouveau code", text: $newCode)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("Changer le code") {
                        b.changeSecretCode(newCode)
                        newCode = ""
                    }
                    .disabled(newCode.isEmpty)
                    Button("Fermer l'espace secret", role: .destructive) { b.exitSecret() }
                } header: {
                    Text("🔒 Espace secret")
                } footer: {
                    Text("Le code se tape dans la barre d'adresse pour ouvrir et fermer cet espace. Tout y est chiffré avec ce code : sans lui, impossible de le lire.")
                }
                .listRowBackground(t.surface)
            }

            Section {
                LabeledContent("Version", value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "?")
            } footer: {
                Text("CyberX pour iPhone utilise WebKit, le moteur imposé par Apple.")
            }
            .listRowBackground(t.surface)
        }
        .navigationTitle("Paramètres")
    }
}
