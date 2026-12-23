import Foundation
struct Plan: Codable { let owner, title, time: String }
struct Day: Codable { let label, iso: String; let count: Int; let items: [Plan] }
struct Week: Codable { let label: String; let days: [Day] }
struct Forecast: Codable { let week: Week; let rollover: Double; let next: Week? }
let group = "group.app.lj.today"
let prefs = UserDefaults(suiteName: group)!
enum Problem: Error { case denied, offline }
func fetchWeek(_ key: String) async throws -> Forecast {
    var request = URLRequest(url: URL(string:"https://dgbbloirhopjkpnckrdp.supabase.co/functions/v1/lj-today")!)
    request.timeoutInterval = 10
    request.httpMethod = "POST"
    request.setValue("Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRnYmJsb2lyaG9wamtwbmNrcmRwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc3OTcwMzYsImV4cCI6MjA4MzM3MzAzNn0.iVWe7_wVqvQjCIG70Jr9qka_Gn1WeFlRxsIjIvd0Ayg", forHTTPHeaderField:"Authorization")
    request.setValue("application/json", forHTTPHeaderField:"Content-Type")
    request.httpBody = try JSONEncoder().encode(["action":"week","key":key])
    let (data,response) = try await URLSession.shared.data(for:request)
    let status = (response as? HTTPURLResponse)?.statusCode
    if status == 403 { throw Problem.denied }
    guard status == 200 else { throw Problem.offline }
    return try JSONDecoder().decode(Forecast.self,from:data)
}
