import SwiftUI

/// Page d'accueil : horloge, salutation, fond animé, favoris en raccourcis.
struct StartPage: View {
    @EnvironmentObject var b: BrowserModel
    @ObservedObject var tab: Tab
    @State private var drift = false

    private var t: Theme { b.theme }

    var body: some View {
        ZStack {
            t.bg.ignoresSafeArea()
            aurora
            ScrollView {
                VStack(spacing: 26) {
                    Spacer(minLength: 50)
                    TimelineView(.periodic(from: .now, by: 1)) { ctx in
                        VStack(spacing: 6) {
                            Text(ctx.date, format: .dateTime.hour(.twoDigits(amPM: .omitted)).minute(.twoDigits))
                                .font(.system(size: 68, weight: .thin))
                                .monospacedDigit()
                                .foregroundStyle(t.text)
                            Text(greeting(ctx.date))
                                .font(.subheadline)
                                .foregroundStyle(t.muted)
                        }
                    }
                    if tab.isPrivate {
                        Label("Navigation privée : rien n'est enregistré", systemImage: "eyeglasses")
                            .font(.footnote)
                            .foregroundStyle(Color.purple)
                            .padding(.horizontal, 14).padding(.vertical, 8)
                            .background(t.surface.opacity(0.8), in: Capsule())
                    }
                    tiles
                    HStack(spacing: 10) {
                        Image("Logo").resizable().frame(width: 30, height: 30)
                        Text("CYBERX")
                            .font(.footnote.weight(.heavy))
                            .tracking(4)
                            .foregroundStyle(LinearGradient(colors: [Color(hex: 0x46f4ff), Color(hex: 0xff52dc)],
                                                            startPoint: .leading, endPoint: .trailing))
                    }
                    .opacity(0.9)
                    .padding(.top, 10)
                    Spacer(minLength: 30)
                }
                .frame(maxWidth: .infinity)
                .padding(.horizontal, 20)
            }
            .scrollDismissesKeyboard(.immediately)
        }
        .onAppear {
            withAnimation(.easeInOut(duration: 14).repeatForever(autoreverses: true)) { drift = true }
        }
    }

    private var aurora: some View {
        GeometryReader { geo in
            ZStack {
                Circle()
                    .fill(tab.isPrivate ? Color.purple : t.accent)
                    .frame(width: geo.size.width * 1.1)
                    .offset(x: drift ? geo.size.width * 0.25 : -geo.size.width * 0.35,
                            y: drift ? -geo.size.height * 0.15 : -geo.size.height * 0.35)
                Circle()
                    .fill(tab.isPrivate ? Color.pink : t.accent2)
                    .frame(width: geo.size.width * 1.0)
                    .offset(x: drift ? -geo.size.width * 0.3 : geo.size.width * 0.35,
                            y: drift ? geo.size.height * 0.2 : geo.size.height * 0.4)
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .blur(radius: 90)
            .opacity(t.isLight ? 0.25 : 0.4)
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }

    private var tiles: some View {
        _ = b.revision
        let bookmarks = Array(b.store.bookmarks.prefix(8))
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 4), spacing: 18) {
            ForEach(bookmarks) { bm in
                Button {
                    if let url = URL(string: bm.url) { b.load(url, in: tab) }
                } label: {
                    VStack(spacing: 7) {
                        let host = hostOf(bm.url)
                        Text(String(host.prefix(1)).uppercased())
                            .font(.title3.weight(.heavy))
                            .foregroundStyle(.white)
                            .frame(width: 54, height: 54)
                            .background(LinearGradient(colors: siteColors(host), startPoint: .topLeading, endPoint: .bottomTrailing),
                                        in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                            .shadow(color: .black.opacity(0.25), radius: 8, y: 4)
                        Text(bm.title)
                            .font(.caption2)
                            .foregroundStyle(t.muted)
                            .lineLimit(1)
                    }
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.top, 6)
    }

    private func greeting(_ date: Date) -> String {
        let h = Calendar.current.component(.hour, from: date)
        let word = h < 5 ? "Bonne nuit" : h < 12 ? "Bonjour" : h < 18 ? "Bon après-midi" : "Bonsoir"
        let day = date.formatted(.dateTime.weekday(.wide).day().month(.wide).locale(Locale(identifier: "fr_FR")))
        return "\(word) · \(day)"
    }
}
