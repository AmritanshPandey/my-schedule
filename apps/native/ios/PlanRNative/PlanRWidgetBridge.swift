import Foundation
import React
import WidgetKit

/// Hands the widget what to draw. The app works out the snapshot in
/// TypeScript (@planr/core widgetSnapshot.ts) and passes it here as JSON;
/// this saves it where the widget extension can read it (the shared App
/// Group) and asks WidgetKit to redraw. Reloads asked for by the app while
/// it's in the foreground don't count against the widget's refresh budget.
@objc(PlanRWidgetBridge)
final class PlanRWidgetBridge: NSObject {
  static let appGroup = "group.com.amritansh.planr"
  static let snapshotKey = "widgetSnapshot"
  /// Done taps the widget queued (JSON array of { taskId, dateISO, slotIndex }).
  /// Keep in step with PlanRWidget/CompleteTaskIntent.swift.
  static let pendingKey = "widgetPendingDone"

  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc func setSnapshot(_ json: String) {
    UserDefaults(suiteName: Self.appGroup)?.set(json, forKey: Self.snapshotKey)
    WidgetCenter.shared.reloadAllTimelines()
  }

  /// Hands the app the widget's queued Done taps and empties the queue, so
  /// each tap is applied once. Resolves null when there are none.
  @objc func takePendingCompletions(_ resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
    let defaults = UserDefaults(suiteName: Self.appGroup)
    let json = defaults?.string(forKey: Self.pendingKey)
    defaults?.removeObject(forKey: Self.pendingKey)
    resolve(json)
  }

  /// Signing out: the widget stops showing the previous account's tasks, and
  /// taps queued for that account are dropped.
  @objc func clear() {
    let defaults = UserDefaults(suiteName: Self.appGroup)
    defaults?.removeObject(forKey: Self.snapshotKey)
    defaults?.removeObject(forKey: Self.pendingKey)
    WidgetCenter.shared.reloadAllTimelines()
  }
}
