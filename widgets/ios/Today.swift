import SwiftUI
import WidgetKit

struct Entry: TimelineEntry {
    var date = Date()
    var week: Week?
    var note = "Pair LJ Today"
}
struct Feed: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry() }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        if context.isPreview {
            let days = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].enumerated().map { i, label in
                let plan = Plan(owner:i%2==0 ? "Lee":"James", title:["Gym","Tennis","Dinner","", "Lunch","Beach walk","Movie night"][i],time:"1 pm")
                return Day(label:"\(label) \(21+i)",iso:"2026-12-\(21+i)",count:i==3 ? 0 : i==4 ? 3 : 1,items:i==3 ? [] : [plan])
            }
            completion(Entry(week:Week(label:"21 – 27 Dec",days:days)))
        } else { getTimeline(in:context){ completion($0.entries[0]) } }
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            var data: Forecast?
            var note = "Pair LJ Today"
            if let key = prefs.string(forKey:"key") {
                do {
                    data = try await fetchWeek(key)
                    prefs.set(try JSONEncoder().encode(data),forKey:"forecast")
                } catch Problem.denied {
                    prefs.removeObject(forKey:"forecast")
                    note = "Check widget key"
                } catch {
                    note = "Couldn’t refresh"
                    if let cache = prefs.data(forKey:"forecast") {
                        data = try? JSONDecoder().decode(Forecast.self,from:cache)
                    }
                }
            }
            let now = Date()
            var entries = [Entry(date:now,note:note)]
            if let data {
                let cutoff = Date(timeIntervalSince1970:data.rollover)
                if now < cutoff {
                    entries = [Entry(date:now,week:data.week)]
                    if let next = data.next { entries.append(Entry(date:cutoff,week:next)) }
                } else if let next = data.next, now.timeIntervalSince(cutoff) < 86400 {
                    entries = [Entry(date:now,week:next)]
                }
            }
            completion(Timeline(entries:entries,policy:.after(now.addingTimeInterval(1800))))
        }
    }
}
struct WeekView: View {
    let week: Week
    let date: Date
    var today: String {
        let f = DateFormatter()
        f.locale = Locale(identifier:"en_US_POSIX")
        f.timeZone = TimeZone(identifier:"Australia/Melbourne")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from:date)
    }
    func limits(_ height:CGFloat) -> [Int] {
        var slots = Array(repeating:1,count:7)
        var budget = max(0,Int((height-7*31)/19))
        let order = week.days.indices.sorted { (week.days[$0].iso == today ? -1 : $0) < (week.days[$1].iso == today ? -1 : $1) }
        for n in 2...3 {
            for i in order where budget>0 && week.days[i].items.count>=n {
                slots[i]+=1
                budget-=1
            }
        }
        return slots
    }
    func row(_ day:Day, _ limit:Int) -> some View {
        let hidden = day.count - min(limit,day.items.count)
        return HStack(spacing:6) {
            Text(day.label).font(.system(size:13,weight:.semibold))
                .frame(width:49,alignment:.leading).foregroundStyle(day.iso==today ? Color.pink : .white.opacity(0.8))
            VStack(spacing:2) {
                if day.items.isEmpty { Text("—").frame(maxWidth:.infinity,alignment:.leading).opacity(0.6) }
                ForEach(0..<min(day.items.count,limit),id:\.self) { i in
                    let item = day.items[i]
                    let tint = item.owner=="Lee" ? Color(red:1,green:0.59,blue:0.31) : Color(red:0.70,green:0.54,blue:1)
                    HStack(spacing:5) {
                        Capsule().fill(tint).frame(width:3,height:14)
                        Text(item.title).font(.system(size:14,weight:.medium)).frame(maxWidth:.infinity,alignment:.leading).privacySensitive()
                        Text(item.time).font(.system(size:12)).foregroundStyle(tint).layoutPriority(1)
                    }.frame(height:17)
                }
            }
            if hidden>0 { Text("+\(hidden)").font(.caption.bold()).padding(4).background(.white.opacity(0.12),in:Capsule()).layoutPriority(1) }
        }.padding(.horizontal,5).frame(maxHeight:.infinity)
         .background(day.iso==today ? Color.pink.opacity(0.15) : .clear,in:RoundedRectangle(cornerRadius:9))
    }
    var body: some View {
        GeometryReader { geo in
            let slots = limits(geo.size.height)
            let base = (geo.size.height-CGFloat(slots.reduce(0,+)-7)*19)/7
            VStack(spacing:0) {
                ForEach(week.days.indices,id:\.self) { i in
                    let day=week.days[i]
                    Link(destination:URL(string:"ljtoday://calendar?ljDay="+day.iso)!) {
                        row(day,slots[i]).frame(height:base+CGFloat(slots[i]-1)*19)
                    }.overlay(alignment:.bottom){ if i<6 { Divider().overlay(.white.opacity(0.12)) } }
                }
            }
        }
    }
}
@main struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind:"LJToday",provider:Feed()) { entry in
            VStack(alignment:.leading,spacing:6) {
                HStack {
                    Text("LJ").font(.system(size:22,weight:.bold,design:.serif)).foregroundStyle(Color(red:0.91,green:0.27,blue:0.42))
                    Text("Our Calendar").font(.subheadline.bold())
                    Spacer()
                    Text(entry.week?.label ?? "").font(.caption)
                }
                Divider().overlay(.white.opacity(0.2))
                if let week=entry.week { WeekView(week:week,date:entry.date) }
                else { Text(entry.note); Spacer() }
            }.lineLimit(1).foregroundStyle(.white)
             .containerBackground(Color(red:0.08,green:0.055,blue:0.067),for:.widget)
        }.configurationDisplayName("LJ Today").description("Your week in Our Calendar").supportedFamilies([.systemLarge])
    }
}
