import ActivityKit
import Foundation
import React
import UIKit

/// The focus session's Lock Screen timer (a Live Activity), and keeping the
/// screen on while focus is open. The app says what to show only when the
/// session changes; nothing runs in the background. Everything travels inside
/// the activity, so it needs no App Group.
@objc(PlanRFocusActivity)
final class PlanRFocusActivity: NSObject {
  private struct Payload: Decodable {
    let sessionId: String
    let title: String
    let step: String
    let mode: String
    let startMs: Double
    let endMs: Double
    let held: String
  }

  /// The last request in line. Each waits for the one before, so a quick pause
  /// and resume can't arrive out of order. Touched on the main queue only.
  private var pending: Task<Void, Never>?

  @objc static func requiresMainQueueSetup() -> Bool { false }
  @objc var methodQueue: DispatchQueue { .main }

  @objc func keepAwake(_ on: Bool) {
    UIApplication.shared.isIdleTimerDisabled = on
  }

  @objc func show(_ json: String) {
    guard #available(iOS 16.2, *),
          let payload = try? JSONDecoder().decode(Payload.self, from: Data(json.utf8)),
          let mode = FocusAttributes.ContentState.Mode(rawValue: payload.mode)
    else { return }
    let state = FocusAttributes.ContentState(
      step: payload.step,
      mode: mode,
      start: Date(timeIntervalSince1970: payload.startMs / 1000),
      end: Date(timeIntervalSince1970: payload.endMs / 1000),
      held: payload.held
    )
    // Going stale is how a finished countdown gets redrawn with the app closed.
    let counting = mode == .rest || mode == .down
    let content = ActivityContent(state: state, staleDate: counting ? state.end : nil)
    enqueue {
      var current: Activity<FocusAttributes>?
      for activity in Activity<FocusAttributes>.activities {
        let live = activity.activityState == .active || activity.activityState == .stale
        if current == nil, live, activity.attributes.sessionId == payload.sessionId, activity.attributes.title == payload.title {
          current = activity
        } else {
          await activity.end(nil, dismissalPolicy: .immediate)
        }
      }
      if let current {
        await current.update(content)
      } else if ActivityAuthorizationInfo().areActivitiesEnabled {
        // Throws when the app isn't in front; the timer is then simply not shown.
        _ = try? Activity.request(attributes: FocusAttributes(sessionId: payload.sessionId, title: payload.title), content: content)
      }
    }
  }

  @objc func end() {
    guard #available(iOS 16.2, *) else { return }
    enqueue {
      for activity in Activity<FocusAttributes>.activities {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }
  }

  private func enqueue(_ work: @escaping () async -> Void) {
    let previous = pending
    pending = Task {
      await previous?.value
      await work()
    }
  }
}
