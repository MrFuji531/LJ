import SwiftUI
import WidgetKit

struct Entry: TimelineEntry {
    let date = Date()
    var day: Day?
    var note = "Pair LJ Today"
}
struct Feed: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry() }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        if context.isPreview {
            completion(Entry(day:Day(date:"Fri, 25 Dec",count:2,items:[Plan(owner:"Lee",title:"Breakfast",time:"9:00 am"),Plan(owner:"James",title:"Lunch",time:"1:30 pm")])))
        } else { getTimeline(in:context){ completion($0.entries[0]) } }
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            var entry = Entry()
            if let key = prefs.string(forKey:"key") {
                do { entry = Entry(day:try await fetchDay(key),note:"No plans today") }
                catch Problem.denied { entry.note = "Check widget key" }
                catch { entry.note = "Couldn’t refresh" }
            }
            var cal = Calendar(identifier:.gregorian)
            cal.timeZone = TimeZone(identifier:"Australia/Melbourne")!
            let midnight = cal.date(byAdding:.day,value:1,to:cal.startOfDay(for:Date()))!
            completion(Timeline(entries:[entry],policy:.after(min(midnight,Date().addingTimeInterval(1800)))))
        }
    }
}
@main struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind:"LJToday",provider:Feed()) { entry in
            VStack(alignment:.leading,spacing:7) {
                HStack {
                    Text("LJ").font(.system(size:22,weight:.bold,design:.serif)).foregroundStyle(Color(red:0.91,green:0.27,blue:0.42))
                    Text("Our Calendar").font(.subheadline.bold())
                    Spacer()
                    Text(entry.day?.date ?? "").font(.caption)
                    if let n = entry.day?.count, n>3 { Text("+\(n-3)").font(.caption) }
                }
                Divider().overlay(.white.opacity(0.2))
                if let day = entry.day, !day.items.isEmpty {
                    ForEach(day.items.indices,id:\.self) { i in
                        let item = day.items[i]
                        let tint = item.owner == "Lee" ? Color(red:1,green:0.59,blue:0.31) : Color(red:0.70,green:0.54,blue:1)
                        HStack {
                            Capsule().fill(tint).frame(width:4,height:15)
                            Text(item.time).font(.caption).frame(width:64,alignment:.leading)
                            Text(item.title).font(.subheadline.bold()).privacySensitive()
                            Spacer(minLength:2)
                            Text(item.owner).font(.caption).foregroundStyle(tint)
                        }
                    }
                } else { Text(entry.note).font(.subheadline) }
                Spacer(minLength:0)
            }.lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(.white)
             .widgetURL(entry.day == nil ? nil : URL(string:"ljtoday://calendar"))
             .containerBackground(Color(red:0.08,green:0.055,blue:0.067),for:.widget)
        }.configurationDisplayName("LJ Today").description("Today in Our Calendar").supportedFamilies([.systemMedium])
    }
}
