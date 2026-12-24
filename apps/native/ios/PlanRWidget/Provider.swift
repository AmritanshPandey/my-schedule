import WidgetKit

struct NextUpEntry: TimelineEntry {
  let date: Date
  /// The day this entry falls on, or nil when the app hasn't written one yet
  /// (never opened, signed out, or the snapshot is from an older day).
  let day: WidgetDay?
  let streak: Int
}

/// The app's snapshot already says what's on the day; the timeline adds an entry
/// at every start and end time, so "Now · until 7:45" flips on time, half an hour
/// before each start, when timed work takes over from an any-time task, and at
/// midnight, so tomorrow takes over without the app being opened.
struct NextUpProvider: TimelineProvider {
  func placeholder(in context: Context) -> NextUpEntry {
    NextUpEntry(date: .now, day: .sample, streak: 4)
  }

  func getSnapshot(in context: Context, completion: @escaping (NextUpEntry) -> Void) {
    if context.isPreview, WidgetSnapshot.load() == nil {
      completion(placeholder(in: context))
      return
    }
    completion(entry(at: .now, from: WidgetSnapshot.load()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<NextUpEntry>) -> Void) {
    let snapshot = WidgetSnapshot.load()
    let now = Date.now
    let calendar = Calendar.current
    let midnight = calendar.startOfDay(for: calendar.date(byAdding: .day, value: 1, to: now) ?? now)

    var dates: Set<Date> = [now, midnight]
    for day in snapshot?.days ?? [] {
      guard let start = Self.date(fromISO: day.dateISO) else { continue }
      for item in day.items {
        let takesOver = item.startMinutes.map { max(0, $0 - WidgetDay.nextUpLeadMinutes) }
        for minutes in [takesOver, item.startMinutes, item.endMinutes].compactMap({ $0 }) {
          let at = start.addingTimeInterval(TimeInterval(minutes * 60))
          if at > now { dates.insert(at) }
        }
      }
    }

    let entries = dates.sorted().map { entry(at: $0, from: snapshot) }
    // Ask again after tomorrow ends; the app reloads sooner whenever it runs.
    let refresh = calendar.date(byAdding: .day, value: 1, to: midnight) ?? midnight
    completion(Timeline(entries: entries, policy: .after(refresh)))
  }

  private func entry(at date: Date, from snapshot: WidgetSnapshot?) -> NextUpEntry {
    NextUpEntry(date: date, day: snapshot?.day(for: date)?.leading(at: date), streak: snapshot?.streak ?? 0)
  }

  static func date(fromISO iso: String) -> Date? {
    let parts = iso.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
  }
}

extension WidgetDay {
  /// Keep in step with @planr/core todayTasks.ts NEXT_UP_LEAD_MINUTES.
  static let nextUpLeadMinutes = 30

  /// This day with Next up in front: the first any-time item while the next
  /// timed one is more than half an hour off (@planr/core anytimeGoesFirst).
  func leading(at date: Date) -> WidgetDay {
    let clock = Calendar.current.dateComponents([.hour, .minute], from: date)
    let now = (clock.hour ?? 0) * 60 + (clock.minute ?? 0)
    guard let start = items.first?.startMinutes, start > now + Self.nextUpLeadMinutes,
          let index = items.firstIndex(where: { $0.startMinutes == nil }) else { return self }
    var reordered = items
    reordered.insert(reordered.remove(at: index), at: 0)
    return WidgetDay(dateISO: dateISO, state: state, done: done, total: total, items: reordered, agenda: agenda)
  }

  static let sample = WidgetDay(
    dateISO: WidgetSnapshot.isoDate(.now),
    state: .task,
    done: 2,
    total: 5,
    items: [
      WidgetItem(id: "1", dateISO: "", title: "Strength workout", planTitle: "Get lean", startMinutes: 7 * 60, endMinutes: 8 * 60, accent: "orange", accentHex: "#F97316", icon: "barbell", slotIndex: nil),
      WidgetItem(id: "2", dateISO: "", title: "Deep work: portfolio", planTitle: "Portfolio", startMinutes: 10 * 60, endMinutes: 12 * 60, accent: "blue", accentHex: "#3B82F6", icon: "code", slotIndex: nil),
      WidgetItem(id: "3", dateISO: "", title: "Evening walk", planTitle: "Get lean", startMinutes: 19 * 60, endMinutes: 19 * 60 + 45, accent: "lime", accentHex: "#84CC16", icon: "leaf", slotIndex: nil),
    ],
    agenda: nil
  )
}
