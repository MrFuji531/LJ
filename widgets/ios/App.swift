import SwiftUI
import WidgetKit

@main struct LJToday: App {
    @Environment(\.openURL) private var openURL
    @State private var key = ""
    @State private var busy = false
    @State private var note = prefs.string(forKey:"key") == nil ? "Open Settings in LJ and copy your private key from LJ Today widget." : "Paired. Hold your Home Screen and add the LJ Today widget."
    var body: some Scene {
        WindowGroup {
            VStack(alignment:.leading,spacing:20) {
                Text("LJ Today").font(.largeTitle.bold())
                Text(note)
                SecureField("Private widget key", text:$key).textContentType(.oneTimeCode).textInputAutocapitalization(.never).textFieldStyle(.roundedBorder)
                Button("Pair widget") {
                    busy = true
                    let value = key.trimmingCharacters(in:.whitespacesAndNewlines)
                    Task {
                        defer { busy = false }
                        do {
                            _ = try await fetchWeek(value)
                            prefs.removeObject(forKey:"forecast")
                            prefs.set(value,forKey:"key")
                            WidgetCenter.shared.reloadAllTimelines()
                            note = "Paired. Hold your Home Screen, tap Edit, then Add Widget and choose the large LJ Today widget."
                            key = ""
                        } catch Problem.denied { note = "Check your private widget key." }
                        catch { note = "Couldn’t reach LJ. Try again." }
                    }
                }.buttonStyle(.borderedProminent).disabled(busy || key.isEmpty)
                Link("Open LJ",destination:URL(string:"https://mrfuji531.github.io/LJ/")!)
            }.onOpenURL { url in
                guard url.scheme == "ljtoday", url.host == "calendar" else { return }
                var target = URLComponents(string:"https://mrfuji531.github.io/LJ/")!
                if let day = URLComponents(url:url,resolvingAgainstBaseURL:false)?.queryItems?.first(where:{$0.name=="ljDay"}) {
                    target.queryItems = [day]
                }
                if let link = target.url { openURL(link) }
            }.padding(28).tint(.purple).preferredColorScheme(.dark)
        }
    }
}
