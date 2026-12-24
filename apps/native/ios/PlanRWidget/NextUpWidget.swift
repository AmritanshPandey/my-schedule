import SwiftUI
import WidgetKit

// The Overview's Next up card, on the home screen and the Lock Screen
// (docs/superpowers/specs/2026-11-08-ios-widget-design.md). DESIGN.md: ink
// text on a quiet surface, Momentum Green only for progress, a live streak
// and the Done tick (the One Signal Rule), sentence case, Avenir Next.
// Medium is a mini Today timeline; small is the next task with its ✓.

@main
struct PlanRWidgets: WidgetBundle {
  var body: some Widget {
    NextUpWidget()
    if #available(iOS 16.2, *) { FocusLiveActivity() }
  }
}

struct NextUpWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "NextUp", provider: NextUpProvider()) { entry in
      NextUpView(entry: entry)
    }
    .configurationDisplayName("Next up")
    .description("What to do now, and how the day is going.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline, .accessoryCircular])
  }
}

// MARK: - Tokens

/// The app's own values (apps/native tailwind + Today timeline), so the widget
/// reads as PlanR in both themes.
private enum Palette {
  static let ink = Color(light: 0x0A0A0A, dark: 0xFFFFFF)        // neutral-950 / white
  static let muted = Color(light: 0x737373, dark: 0xA3A3A3)      // neutral-500 / neutral-400
  static let surface = Color(light: 0xFFFFFF, dark: 0x171717)    // card: white / neutral-900
  static let track = Color(light: 0xE5E5E5, dark: 0x2E2E2E)      // neutral-200 / white 10%
  static let ring = Color(light: 0xD4D4D4, dark: 0x5C5C5C)       // neutral-300 / white 25%
  static let done = Color(hex: 0x10B981)                          // emerald-500, the done node
  static let missed = Color(hex: 0xF43F5E)                        // rose-500, the missed node
  static let now = Color(light: 0x008236, dark: 0x2FD46E)         // "Now" text, AA on the card
  static let streak = [Color(hex: 0xF43F5E), Color(hex: 0xF59E0B)] // the Overview's streak badge

  /// The category colour as the app draws it; the token is a fallback for
  /// snapshots from before accentHex.
  static func accent(_ item: WidgetItem) -> Color {
    if let hex = item.accentHex, let value = UInt32(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) {
      return Color(hex: value)
    }
    return accent(token: item.accent)
  }

  static func accent(token: String?) -> Color {
    switch token {
    case "red", "rose": return Color(hex: 0xF43F5E)
    case "orange": return Color(hex: 0xF97316)
    case "amber", "yellow": return Color(hex: 0xF59E0B)
    case "lime": return Color(hex: 0x84CC16)
    case "green", "emerald", "teal": return Color(hex: 0x10B981)
    case "cyan", "sky": return Color(hex: 0x06B6D4)
    case "blue", "indigo": return Color(hex: 0x3B82F6)
    case "violet", "purple", "fuchsia": return Color(hex: 0x8B5CF6)
    case "pink": return Color(hex: 0xEC4899)
    default: return muted
    }
  }
}

/// The app sets everything in Avenir Next and never goes past demi-bold.
private enum Fonts {
  static func demi(_ size: CGFloat, _ style: Font.TextStyle = .body) -> Font { .custom("AvenirNext-DemiBold", size: size, relativeTo: style) }
  static func medium(_ size: CGFloat, _ style: Font.TextStyle = .body) -> Font { .custom("AvenirNext-Medium", size: size, relativeTo: style) }
}

/// The category icon keys (apps/native SectionIcons registry, Tabler outline
/// glyphs) as their closest outline SF Symbols.
private func symbol(for icon: String?) -> String? {
  switch icon {
  case "run": return "figure.run"
  case "school": return "graduationcap"
  case "book": return "book"
  case "sleep": return "bed.double"
  case "star": return "star"
  case "briefcase": return "briefcase"
  case "car": return "car"
  case "brain": return "brain"
  case "barbell": return "dumbbell"
  case "code": return "chevron.left.forwardslash.chevron.right"
  case "heart": return "heart"
  case "music": return "music.note"
  case "palette": return "paintpalette"
  case "plane": return "airplane"
  case "chefhat": return "fork.knife"
  case "coin": return "dollarsign.circle"
  case "camera": return "camera"
  case "users": return "person.2"
  case "leaf": return "leaf"
  case "pencil": return "pencil"
  case "yoga": return "figure.yoga"
  case "bike": return "bicycle"
  case "mountain": return "mountain.2"
  case "droplet": return "drop"
  case "moodsmile": return "face.smiling"
  case "flame": return "flame"
  case "language": return "character.bubble"
  case "pill": return "pills"
  case "bolt": return "bolt"
  case "dna": return "atom"
  default: return nil
  }
}

/// The Overview's done bar: amber while work is left, greening as it fills
/// (@planr/core doneBarColors.ts, ported so both draw the same colours).
private func doneBarColors(_ fraction: Double, dark: Bool) -> [Color] {
  func mix(_ t: Double) -> Color {
    if t <= 0 { return Color(hex: 0xF59E0B) }
    if t >= 1 { return Color(hex: dark ? 0x22C55E : 0x16A34A) }
    let from: (Double, Double, Double) = (38, 92, 50)
    let to: (Double, Double, Double) = dark ? (142, 71, 45) : (142, 76, 36)
    let h = from.0 + (to.0 - from.0) * t, s = (from.1 + (to.1 - from.1) * t) / 100, l = (from.2 + (to.2 - from.2) * t) / 100
    let a = s * min(l, 1 - l)
    func f(_ n: Double) -> Double {
      let k = (n + h / 30).truncatingRemainder(dividingBy: 12)
      return l - a * max(-1, min(k - 3, min(9 - k, 1)))
    }
    return Color(red: f(0), green: f(8), blue: f(4))
  }
  let t = max(0, min(1, fraction))
  return [mix(t * t), mix(t)]
}

// MARK: - Wording

private func clock(_ minutes: Int) -> String {
  let h = (minutes / 60) % 24
  let m = minutes % 60
  let h12 = h % 12 == 0 ? 12 : h % 12
  return m == 0 ? "\(h12) \(h < 12 ? "AM" : "PM")" : String(format: "%d:%02d %@", h12, m, h < 12 ? "AM" : "PM")
}

private func minutesIntoDay(_ date: Date) -> Int {
  let c = Calendar.current.dateComponents([.hour, .minute], from: date)
  return (c.hour ?? 0) * 60 + (c.minute ?? 0)
}

/// "Now · until 7:45 AM" inside the slot, else its start, else "Any time".
private func timeLabel(_ item: WidgetItem, at date: Date) -> String {
  guard let start = item.startMinutes else { return "Any time" }
  let now = minutesIntoDay(date)
  if let end = item.endMinutes, now >= start, now < end { return "Now · until \(clock(end))" }
  return clock(start)
}

private func isNow(_ item: WidgetItem, at date: Date) -> Bool {
  guard let start = item.startMinutes, let end = item.endMinutes else { return false }
  let now = minutesIntoDay(date)
  return now >= start && now < end
}

// MARK: - Views

struct NextUpView: View {
  let entry: NextUpEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryInline: InlineView(entry: entry)
    case .accessoryCircular: CircularView(entry: entry)
    case .accessoryRectangular: RectangularView(entry: entry)
    case .systemMedium: MediumView(entry: entry).widgetSurface()
    default: SmallView(entry: entry).widgetSurface()
    }
  }
}

/// What the day is when there's no task to show: done, empty, or not set up.
private struct Headline: View {
  let entry: NextUpEntry

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      switch entry.day?.state {
      case .dayDone?:
        Text("Today").font(Fonts.demi(12, .caption)).foregroundStyle(Palette.muted)
        Text("Day complete").font(Fonts.demi(18, .headline)).foregroundStyle(Palette.ink)
      case .empty?:
        Text("Next up").font(Fonts.demi(12, .caption)).foregroundStyle(Palette.muted)
        Text("Plan your day").font(Fonts.demi(18, .headline)).foregroundStyle(Palette.ink)
        Text("Nothing scheduled yet.").font(Fonts.medium(12, .caption)).foregroundStyle(Palette.muted)
      default:
        Text("PlanR").font(Fonts.demi(12, .caption)).foregroundStyle(Palette.muted)
        Text("Open PlanR to see what's next").font(Fonts.demi(16, .headline)).foregroundStyle(Palette.ink).lineLimit(3)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// The category's icon in a tinted tile, as the app's category rows draw it.
private struct CategoryTile: View {
  let item: WidgetItem
  var size: CGFloat = 26
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let color = Palette.accent(item)
    RoundedRectangle(cornerRadius: size * 0.3, style: .continuous)
      .fill(color.opacity(scheme == .dark ? 0.22 : 0.14))
      .frame(width: size, height: size)
      .overlay {
        if let name = symbol(for: item.icon) {
          Image(systemName: name).font(.system(size: size * 0.46, weight: .semibold)).foregroundStyle(color)
        } else {
          Circle().fill(color).frame(width: size * 0.3, height: size * 0.3)
        }
      }
      .accessibilityHidden(true)
  }
}

/// The streak as the Overview shows it: a rose-to-amber pill, only while there is one.
private struct StreakPill: View {
  let streak: Int

  var body: some View {
    if streak > 0 {
      HStack(spacing: 3) {
        Image(systemName: "flame.fill").font(.system(size: 10, weight: .bold))
        Text("\(streak)").font(Fonts.demi(12, .caption)).monospacedDigit()
      }
      .foregroundStyle(.white)
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(Capsule().fill(LinearGradient(colors: Palette.streak, startPoint: .leading, endPoint: .trailing)))
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(streak)-day streak")
    }
  }
}

/// The Overview's done bar: a capsule, amber greening as the day fills.
private struct DoneBar: View {
  let day: WidgetDay
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    let fraction = day.total > 0 ? Double(day.done) / Double(day.total) : 0
    GeometryReader { proxy in
      ZStack(alignment: .leading) {
        Capsule().fill(Palette.track)
        Capsule()
          .fill(LinearGradient(colors: doneBarColors(fraction, dark: scheme == .dark), startPoint: .leading, endPoint: .trailing))
          .frame(width: fraction > 0 ? max(8, proxy.size.width * fraction) : 0)
      }
    }
    .frame(height: 8)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(day.done) of \(day.total) done today")
  }
}

/// The ✓ that ticks a task off from the home screen: the app's primary
/// button (ink, inverted in dark mode). iOS 17+; older systems open the task.
private struct DoneButton: View {
  let item: WidgetItem
  var size: CGFloat = 30

  var body: some View {
    if #available(iOSApplicationExtension 17.0, *) {
      Button(intent: CompleteTaskIntent(item: item)) {
        Circle()
          .fill(Palette.ink)
          .frame(width: size, height: size)
          .overlay(Image(systemName: "checkmark").font(.system(size: size * 0.4, weight: .bold)).foregroundStyle(Palette.surface))
          .contentShape(Circle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Mark \(item.title) done")
    }
  }
}

private struct SmallView: View {
  let entry: NextUpEntry

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let day = entry.day, day.state == .task, let item = day.items.first {
        HStack(alignment: .center) {
          CategoryTile(item: item, size: 26)
          Spacer(minLength: 4)
          StreakPill(streak: entry.streak)
        }
        Spacer(minLength: 6)
        Text(timeLabel(item, at: entry.date))
          .font(Fonts.demi(12, .caption))
          .foregroundStyle(isNow(item, at: entry.date) ? Palette.now : Palette.muted)
          .lineLimit(1)
        Text(item.title)
          .font(Fonts.demi(17, .headline))
          .foregroundStyle(Palette.ink)
          .lineLimit(2)
          .minimumScaleFactor(0.85)
        Spacer(minLength: 8)
        HStack(alignment: .center, spacing: 10) {
          VStack(alignment: .leading, spacing: 4) {
            Text("\(day.done)/\(day.total) done").font(Fonts.medium(11, .caption)).foregroundStyle(Palette.muted).monospacedDigit()
            DoneBar(day: day)
          }
          DoneButton(item: item, size: 30)
        }
      } else {
        Headline(entry: entry)
        Spacer(minLength: 8)
        if let day = entry.day, day.total > 0 {
          HStack(alignment: .center) {
            DoneBar(day: day)
            StreakPill(streak: entry.streak)
          }
        }
      }
    }
    .widgetURL(entry.day?.items.first?.deepLink ?? URL(string: "planr://today"))
  }
}

/// The rows the mini timeline shows: the next open task, the one before it
/// for context (usually just done), and what follows, three at most.
private func timelineRows(_ day: WidgetDay) -> [WidgetAgendaItem] {
  let agenda = day.agenda ?? day.items.map {
    WidgetAgendaItem(id: $0.id, dateISO: $0.dateISO, title: $0.title, planTitle: $0.planTitle, startMinutes: $0.startMinutes, endMinutes: $0.endMinutes, accent: $0.accent, accentHex: $0.accentHex, icon: $0.icon, slotIndex: $0.slotIndex, status: .open)
  }
  guard !agenda.isEmpty else { return [] }
  let first = day.items.first
  // An any-time task sits last in the agenda; as Next up it leads instead,
  // with the timed work it is filling the gap before.
  if let first, first.startMinutes == nil {
    let isFirst = { (row: WidgetAgendaItem) in row.id == first.id && row.slotIndex == first.slotIndex }
    let lead = agenda.first(where: isFirst) ?? WidgetAgendaItem(id: first.id, dateISO: first.dateISO, title: first.title, planTitle: first.planTitle, startMinutes: nil, endMinutes: nil, accent: first.accent, accentHex: first.accentHex, icon: first.icon, slotIndex: first.slotIndex, status: .open)
    let after = agenda.filter { $0.status == .open && !isFirst($0) }.prefix(2)
    let before = agenda.last { $0.status == .done }
    let rows = [lead] + after
    return rows.count < 3 ? (before.map { [$0] } ?? []) + rows : rows
  }
  let next = agenda.firstIndex { $0.status == .open && $0.id == first?.id && $0.slotIndex == first?.slotIndex }
    ?? agenda.firstIndex { $0.status == .open } ?? 0
  let start = max(0, min(next - 1, agenda.count - 3))
  return Array(agenda[start..<min(start + 3, agenda.count)])
}

/// One stop on the mini timeline, drawn like a Today row: time, the rail and
/// its node, the category icon and the task.
private struct TimelineRow: View {
  let entry: WidgetAgendaItem
  let date: Date
  let isNext: Bool
  let aboveDone: Bool
  let isFirst: Bool
  let isLast: Bool

  var body: some View {
    let item = entry.asItem
    let now = isNext && isNow(item, at: date)
    HStack(alignment: .center, spacing: 8) {
      Text(now ? "Now" : entry.startMinutes.map(clock) ?? "Any time")
        .font(Fonts.demi(11, .caption))
        .foregroundStyle(now ? Palette.now : Palette.muted)
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .frame(width: 46, alignment: .trailing)
      ZStack {
        VStack(spacing: 0) {
          Rectangle().fill(isFirst ? .clear : (aboveDone ? Palette.done.opacity(0.7) : Palette.track)).frame(width: 1.5)
          Rectangle().fill(isLast ? .clear : (entry.status == .done ? Palette.done.opacity(0.7) : Palette.track)).frame(width: 1.5)
        }
        node
      }
      .frame(width: 16)
      .frame(maxHeight: .infinity)
      CategoryTile(item: item, size: isNext ? 22 : 18)
      VStack(alignment: .leading, spacing: 0) {
        Text(entry.title)
          .font(isNext ? Fonts.demi(15, .headline) : Fonts.medium(13))
          .foregroundStyle(entry.status == .done ? Palette.muted : Palette.ink)
          .lineLimit(1)
        if isNext, let end = entry.endMinutes, now {
          Text("until \(clock(end))").font(Fonts.medium(11, .caption)).foregroundStyle(Palette.muted).lineLimit(1)
        }
      }
      Spacer(minLength: 4)
      if isNext { DoneButton(item: item, size: 28) }
    }
    .frame(maxHeight: .infinity)
  }

  @ViewBuilder private var node: some View {
    switch entry.status {
    case .done:
      Circle().fill(Palette.done).frame(width: 14, height: 14)
        .overlay(Image(systemName: "checkmark").font(.system(size: 7, weight: .black)).foregroundStyle(.white))
    case .missed:
      Circle().fill(Palette.missed).frame(width: 14, height: 14)
        .overlay(Image(systemName: "xmark").font(.system(size: 6.5, weight: .black)).foregroundStyle(.white))
    case .open where isNext:
      Circle().fill(Palette.surface).frame(width: 14, height: 14)
        .overlay(Circle().stroke(Palette.done, lineWidth: 2))
        .overlay(Circle().fill(Palette.done).frame(width: 6, height: 6))
    case .open:
      Circle().fill(Palette.surface).frame(width: 12, height: 12)
        .overlay(Circle().stroke(Palette.ring, lineWidth: 2))
    }
  }
}

private struct MediumView: View {
  let entry: NextUpEntry

  var body: some View {
    if let day = entry.day, day.state == .task, let first = day.items.first {
      let rows = timelineRows(day)
      VStack(alignment: .leading, spacing: 6) {
        HStack(alignment: .center, spacing: 8) {
          Text(entry.date.formatted(.dateTime.weekday(.wide).day().month(.abbreviated)))
            .font(Fonts.demi(13, .caption))
            .foregroundStyle(Palette.ink)
          Spacer(minLength: 4)
          Text("\(day.done)/\(day.total)").font(Fonts.demi(12, .caption)).foregroundStyle(Palette.muted).monospacedDigit()
          StreakPill(streak: entry.streak)
        }
        DoneBar(day: day)
        VStack(spacing: 0) {
          ForEach(Array(rows.enumerated()), id: \.element.key) { index, row in
            Link(destination: row.asItem.deepLink ?? URL(string: "planr://today")!) {
              TimelineRow(
                entry: row,
                date: entry.date,
                isNext: row.status == .open && row.id == first.id && row.slotIndex == first.slotIndex,
                aboveDone: index > 0 && rows[index - 1].status == .done,
                isFirst: index == 0,
                isLast: index == rows.count - 1
              )
            }
          }
        }
        .frame(maxHeight: .infinity)
      }
      .widgetURL(first.deepLink ?? URL(string: "planr://today"))
    } else {
      VStack(alignment: .leading, spacing: 10) {
        HStack(alignment: .top) {
          Headline(entry: entry)
          StreakPill(streak: entry.streak)
        }
        Spacer(minLength: 0)
        if let day = entry.day, day.total > 0 { DoneBar(day: day) }
      }
      .widgetURL(URL(string: "planr://today"))
    }
  }
}

// MARK: Lock Screen

private struct RectangularView: View {
  let entry: NextUpEntry

  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      if let day = entry.day, day.state == .task, let item = day.items.first {
        Text(isNow(item, at: entry.date) ? timeLabel(item, at: entry.date) : "Next · \(timeLabel(item, at: entry.date))").font(Fonts.demi(12, .caption)).lineLimit(1)
        Text(item.title).font(Fonts.demi(15, .headline)).lineLimit(2)
        Text("\(day.done) of \(day.total) done").font(Fonts.medium(12, .caption)).foregroundStyle(.secondary)
      } else if let day = entry.day, day.state == .dayDone {
        Text("Today").font(Fonts.demi(12, .caption))
        Text("Day complete").font(Fonts.demi(15, .headline))
        Text("\(day.done) of \(day.total) done").font(Fonts.medium(12, .caption)).foregroundStyle(.secondary)
      } else {
        Text("Next up").font(Fonts.demi(12, .caption))
        Text(entry.day == nil ? "Open PlanR" : "Plan your day").font(Fonts.demi(15, .headline))
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .widgetURL(entry.day?.items.first?.deepLink ?? URL(string: "planr://today"))
    .lockScreenBackground()
  }
}

private struct InlineView: View {
  let entry: NextUpEntry

  var body: some View {
    if let day = entry.day, day.state == .task, let item = day.items.first {
      Text("\(item.startMinutes.map(clock) ?? "Next") · \(item.title)")
    } else if entry.day?.state == .dayDone {
      Text("Day complete")
    } else {
      Text("Plan your day")
    }
  }
}

private struct CircularView: View {
  let entry: NextUpEntry

  var body: some View {
    let day = entry.day
    let total = max(day?.total ?? 0, 1)
    Gauge(value: Double(day?.done ?? 0), in: 0...Double(total)) {
      Text("Done")
    } currentValueLabel: {
      Text("\(day?.done ?? 0)/\(day?.total ?? 0)").font(Fonts.demi(13)).monospacedDigit()
    }
    .gaugeStyle(.accessoryCircularCapacity)
    .widgetURL(URL(string: "planr://today"))
    .lockScreenBackground()
  }
}

// MARK: - Helpers

private extension View {
  /// iOS 17 draws the widget's background itself and adds margins; earlier
  /// versions need both done by hand.
  @ViewBuilder func widgetSurface() -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      self.containerBackground(Palette.surface, for: .widget)
    } else {
      self.padding(16).background(Palette.surface)
    }
  }

  @ViewBuilder func lockScreenBackground() -> some View {
    if #available(iOSApplicationExtension 17.0, *) {
      self.containerBackground(.clear, for: .widget)
    } else {
      self
    }
  }
}

private extension Color {
  init(hex: UInt32) {
    self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
  }

  init(light: UInt32, dark: UInt32) {
    self.init(UIColor { traits in
      let hex = traits.userInterfaceStyle == .dark ? dark : light
      return UIColor(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    })
  }
}

#if DEBUG
struct NextUpWidget_Previews: PreviewProvider {
  static var previews: some View {
    let entry = NextUpEntry(date: .now, day: .sample, streak: 4)
    NextUpView(entry: entry).previewContext(WidgetPreviewContext(family: .systemSmall))
    NextUpView(entry: entry).previewContext(WidgetPreviewContext(family: .systemMedium))
    NextUpView(entry: entry).previewContext(WidgetPreviewContext(family: .accessoryRectangular))
  }
}
#endif
