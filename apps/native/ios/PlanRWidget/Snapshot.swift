import AppIntents
import Foundation
import WidgetKit

/// What the app hands the widget: the JSON from @planr/core widgetSnapshot.ts.
/// Keep the two in step; the shape is versioned so an older widget can tell.
struct WidgetSnapshot: Codable {
  let version: Int
  let generatedAt: String
  let streak: Int
  /// Today, then tomorrow.
  let days: [WidgetDay]

  static let appGroup = "group.com.amritansh.planr"
  static let key = "widgetSnapshot"
  /// Done taps waiting for the app (PlanRNative/PlanRWidgetBridge.swift
  /// drains them; @planr/core widgetCompletions.ts applies them).
  static let pendingKey = "widgetPendingDone"

  static func load() -> WidgetSnapshot? {
    guard
      let json = UserDefaults(suiteName: appGroup)?.string(forKey: key),
      let data = json.data(using: .utf8),
      let snapshot = try? JSONDecoder().decode(WidgetSnapshot.self, from: data),
      snapshot.version == 1
    else { return nil }
    return snapshot
  }

  func day(for date: Date) -> WidgetDay? {
    days.first { $0.dateISO == WidgetSnapshot.isoDate(date) }
  }

  static func isoDate(_ date: Date) -> String {
    let c = Calendar.current.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
  }
}

struct WidgetDay: Codable {
  enum State: String, Codable { case task, dayDone = "day-done", empty }
  let dateISO: String
  let state: State
  let done: Int
  let total: Int
  /// Open items, timed first; `leading(at:)` puts Next up in front.
  let items: [WidgetItem]
  /// The whole day in time order, done ones included, for the mini timeline.
  /// Absent in snapshots from before it existed.
  let agenda: [WidgetAgendaItem]?
}

struct WidgetAgendaItem: Codable, Identifiable {
  enum Status: String, Codable { case open, done, missed }
  let id: String
  let dateISO: String
  let title: String
  let planTitle: String?
  let startMinutes: Int?
  let endMinutes: Int?
  let accent: String?
  let accentHex: String?
  let icon: String?
  let slotIndex: Int?
  let status: Status

  /// Unique per row: a task split into blocks has one row per block.
  var key: String { "\(id)#\(slotIndex ?? -1)" }

  var asItem: WidgetItem {
    WidgetItem(id: id, dateISO: dateISO, title: title, planTitle: planTitle, startMinutes: startMinutes, endMinutes: endMinutes, accent: accent, accentHex: accentHex, icon: icon, slotIndex: slotIndex)
  }

  func with(status: Status) -> WidgetAgendaItem {
    WidgetAgendaItem(id: id, dateISO: dateISO, title: title, planTitle: planTitle, startMinutes: startMinutes, endMinutes: endMinutes, accent: accent, accentHex: accentHex, icon: icon, slotIndex: slotIndex, status: status)
  }
}

struct WidgetItem: Codable, Identifiable {
  let id: String
  let dateISO: String
  let title: String
  let planTitle: String?
  /// Minutes after midnight; absent for an anytime task.
  let startMinutes: Int?
  let endMinutes: Int?
  let accent: String?
  /// The category colour exactly as the app draws it ("#06B6D4").
  let accentHex: String?
  /// The category's icon key ("run", "code", …), drawn as an SF Symbol.
  let icon: String?
  /// Set for a task split into blocks: the block this row is.
  let slotIndex: Int?

  var deepLink: URL? {
    var parts = URLComponents()
    parts.scheme = "planr"
    parts.host = "task"
    parts.path = "/\(id)"
    parts.queryItems = [URLQueryItem(name: "date", value: dateISO)]
    return parts.url
  }
}

// MARK: - Done from the widget

extension WidgetSnapshot {
  /// Queue a Done tap for the app and hide the row now, so the widget answers
  /// the tap at once; the app applies the tap (and syncs) the next time it runs.
  static func queueDone(taskId: String, dateISO: String, slotIndex: Int?) {
    guard let defaults = UserDefaults(suiteName: appGroup) else { return }

    let existing = defaults.string(forKey: pendingKey).flatMap {
      try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [[String: Any]]
    } ?? []
    var tap: [String: Any] = ["taskId": taskId, "dateISO": dateISO]
    if let slotIndex { tap["slotIndex"] = slotIndex }
    if let data = try? JSONSerialization.data(withJSONObject: existing + [tap]), let json = String(data: data, encoding: .utf8) {
      defaults.set(json, forKey: pendingKey)
    }

    guard let snapshot = load(), let data = try? JSONEncoder().encode(snapshot.markingDone(taskId: taskId, dateISO: dateISO, slotIndex: slotIndex)),
          let json = String(data: data, encoding: .utf8) else { return }
    defaults.set(json, forKey: key)
  }

  /// This snapshot with one row ticked off: gone from the list, counted done.
  func markingDone(taskId: String, dateISO: String, slotIndex: Int?) -> WidgetSnapshot {
    let isRow = { (item: WidgetItem) in item.id == taskId && item.slotIndex == slotIndex }
    return WidgetSnapshot(version: version, generatedAt: generatedAt, streak: streak, days: days.map { day in
      guard day.dateISO == dateISO, day.items.contains(where: isRow) else { return day }
      let items = day.items.filter { !isRow($0) }
      // One block of a split task isn't the whole task yet.
      let done = slotIndex == nil ? min(day.done + 1, day.total) : day.done
      let state: WidgetDay.State = items.isEmpty && done >= day.total ? .dayDone : day.state
      let agenda = day.agenda?.map { entry in
        entry.id == taskId && entry.slotIndex == slotIndex ? entry.with(status: .done) : entry
      }
      return WidgetDay(dateISO: day.dateISO, state: state, done: done, total: day.total, items: items, agenda: agenda)
    })
  }
}

/// The widget's ✓. Runs in the widget's own process (iOS 17+ interactive
/// widgets); WidgetKit redraws the widget once it returns.
struct CompleteTaskIntent: AppIntent {
  static var title: LocalizedStringResource = "Mark done"
  static var isDiscoverable = false

  @Parameter(title: "Task") var taskId: String
  @Parameter(title: "Date") var dateISO: String
  @Parameter(title: "Block") var slotIndex: Int?

  init() {}

  init(item: WidgetItem) {
    taskId = item.id
    dateISO = item.dateISO
    slotIndex = item.slotIndex
  }

  func perform() async throws -> some IntentResult {
    WidgetSnapshot.queueDone(taskId: taskId, dateISO: dateISO, slotIndex: slotIndex)
    return .result()
  }
}
