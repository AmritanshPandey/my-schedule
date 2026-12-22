import ActivityKit
import Foundation

/// The focus session on the Lock Screen and in the Dynamic Island. Built into
/// both the app (which starts and updates it) and the widget extension (which
/// draws it). Keep in step with FocusActivityContent in
/// apps/native/src/lib/focusActivity.ts.
@available(iOS 16.2, *)
struct FocusAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    enum Mode: String, Codable { case up, down, rest, paused }
    var step: String
    var mode: Mode
    /// Moments the system counts from and to; it draws the ticking clock.
    var start: Date
    var end: Date
    /// The clock as it stood when paused.
    var held: String
  }

  var sessionId: String
  var title: String
}
