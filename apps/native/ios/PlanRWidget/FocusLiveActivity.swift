import ActivityKit
import SwiftUI
import WidgetKit

// A running focus session, away from the app: the task, the step in hand and
// one clock (docs/superpowers/specs/2026-12-22-focus-counts-design.md). No
// buttons; tapping opens focus. Colours come from the system so it reads on
// any wallpaper; the ring is the only accent.

@available(iOS 16.2, *)
struct FocusLiveActivity: Widget {
  private static let link = URL(string: "planr://focus")

  var body: some WidgetConfiguration {
    ActivityConfiguration(for: FocusAttributes.self) { context in
      FocusRow(title: context.attributes.title, state: context.state, over: context.isStale)
        .padding(.horizontal, 18)
        .padding(.vertical, 16)
        .widgetURL(Self.link)
    } dynamicIsland: { context in
      let state = context.state
      let over = context.isStale
      return DynamicIsland {
        // One row under the camera, so the ring, words and clock share a line.
        DynamicIslandExpandedRegion(.bottom) {
          FocusRow(title: context.attributes.title, state: state, over: over, clockSize: 28)
            .padding(.horizontal, 6)
            .padding(.bottom, 4)
        }
      } compactLeading: {
        FocusRing(state: state, over: over).frame(width: 20, height: 20)
      } compactTrailing: {
        FocusClock(state: state, over: over).font(demi(14)).frame(maxWidth: 52, alignment: .trailing)
      } minimal: {
        FocusRing(state: state, over: over).frame(width: 20, height: 20)
      }
      .widgetURL(Self.link)
    }
  }
}

private func demi(_ size: CGFloat) -> Font { .custom("AvenirNext-DemiBold", size: size, relativeTo: .body) }
private func medium(_ size: CGFloat) -> Font { .custom("AvenirNext-Medium", size: size, relativeTo: .body) }

/// The line under the task: what the clock is about.
@available(iOS 16.2, *)
private func caption(_ state: FocusAttributes.ContentState, over: Bool) -> String {
  switch state.mode {
  case .paused: return state.step.isEmpty ? "Paused" : "Paused · \(state.step)"
  case .rest:
    let name = over ? "Rest's over" : "Rest"
    return state.step.isEmpty ? name : "\(name) · \(state.step)"
  case .down where over: return state.step.isEmpty ? "Time's up" : "Time's up · \(state.step)"
  case .up, .down: return state.step.isEmpty ? "Focus" : state.step
  }
}

/// The ring, the task with what the clock is about, and the clock.
@available(iOS 16.2, *)
private struct FocusRow: View {
  let title: String
  let state: FocusAttributes.ContentState
  let over: Bool
  var clockSize: CGFloat = 30

  var body: some View {
    HStack(spacing: 14) {
      FocusRing(state: state, over: over).frame(width: 40, height: 40)
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(demi(17)).lineLimit(1)
        Text(caption(state, over: over)).font(medium(15)).foregroundStyle(.secondary).lineLimit(1)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .accessibilityElement(children: .combine)
      FocusClock(state: state, over: over).font(demi(clockSize)).frame(maxWidth: 124, alignment: .trailing)
    }
  }
}

/// The clock, drawn by the system so it ticks with the app closed.
@available(iOS 16.2, *)
private struct FocusClock: View {
  let state: FocusAttributes.ContentState
  let over: Bool

  var body: some View {
    Group {
      switch state.mode {
      case .paused: Text(state.held)
      case .up: Text(timerInterval: state.start...Date.distantFuture, countsDown: false)
      case .down, .rest:
        if over || state.end <= state.start { Text("0:00") } else { Text(timerInterval: state.start...state.end, countsDown: true) }
      }
    }
    .monospacedDigit()
    .multilineTextAlignment(.trailing)
    .lineLimit(1)
    .minimumScaleFactor(0.6)
    .foregroundStyle(state.mode == .paused ? .secondary : .primary)
  }
}

/// Time left as a ring, when there is an end; otherwise a mark for running or paused.
@available(iOS 16.2, *)
private struct FocusRing: View {
  let state: FocusAttributes.ContentState
  let over: Bool

  var body: some View {
    Group {
      if state.mode == .down || state.mode == .rest, !over, state.end > state.start {
        ProgressView(timerInterval: state.start...state.end, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })
          .progressViewStyle(.circular)
          .tint(.green)
      } else {
        ZStack {
          Circle().strokeBorder(.secondary.opacity(0.5), lineWidth: 2)
          Image(systemName: state.mode == .paused ? "pause.fill" : over ? "bell.fill" : "play.fill")
            .resizable().scaledToFit().scaleEffect(0.42)
        }
      }
    }
    .accessibilityHidden(true)
  }
}
