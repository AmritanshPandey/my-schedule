import Foundation
#if canImport(React)
import React
#endif
#if canImport(FoundationModels)
import FoundationModels
#endif

/// The Assistant tab's conversations with Apple's on-device model.
///
/// Unlike PlanRAI (one-off calls), a conversation keeps one
/// LanguageModelSession, so each turn sees the earlier ones. The session can
/// look things up with tools that answer from a snapshot of the user's
/// schedule the app passes in when it opens (free time, current plans, how
/// they've done per category), so the 4K-token context only holds what the
/// model asks for.
///
/// Typed answers use a schema the TypeScript side describes as JSON
/// (src/lib/ai/assistantSchemas.ts), built here as a DynamicGenerationSchema,
/// so new kinds of card need no Swift. Text and typed answers stream: each
/// update is sent as a "PlanRAssistantStream" event, and the promise resolves
/// with the final text or JSON. Everything is checked in
/// @planr/core/lib/ai before the user sees it.
///
/// A turn may make only a few lookups. One that keeps going is stopped and
/// answered from what it already found (AssistantConversation below).
///
/// Errors reject with the same codes as PlanRAI: "unavailable", "guardrail",
/// "contextWindow" (the TS side then reopens the session from a compact
/// summary), "cancelled", "failed".
#if canImport(React)
@objc(PlanRAssistant)
final class PlanRAssistant: RCTEventEmitter {
  @objc override static func requiresMainQueueSetup() -> Bool { false }

  private var listening = false
  private var sessions: [String: AnyObject] = [:]
  private var running: [String: Task<Void, Never>] = [:]
  private let lock = NSLock()

  override func supportedEvents() -> [String]! { ["PlanRAssistantStream"] }

  /// The simulator can't run the model; the TS side uses sample answers there
  /// so the whole conversation can be checked (assistantFixtures.ts).
  override func constantsToExport() -> [AnyHashable: Any]! {
    #if targetEnvironment(simulator)
    return ["isSimulator": true]
    #else
    return ["isSimulator": false]
    #endif
  }
  override func startObserving() { listening = true }
  override func stopObserving() { listening = false }

  fileprivate func emit(_ body: [String: Any]) {
    if listening { sendEvent(withName: "PlanRAssistantStream", body: body) }
  }

  /// An empty `context` opens a conversation that can't look things up.
  @objc(open:instructions:context:resolver:rejecter:)
  func open(
    _ id: String,
    instructions: String,
    context: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      let session = AssistantConversation(instructions: instructions, context: context) { [weak self] tool, arg in
        self?.emit(["id": id, "tool": tool, "arg": arg])
      }
      lock.lock()
      sessions[id] = session
      lock.unlock()
      resolve(nil)
      return
    }
    #endif
    reject("unavailable", "On-device AI needs iOS 26.", nil)
  }

  /// One turn. `schema` empty means a plain-text reply.
  @objc(ask:prompt:schema:temperature:resolver:rejecter:)
  func ask(
    _ id: String,
    prompt: String,
    schema: String,
    temperature: NSNumber,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      lock.lock()
      let found = sessions[id] as? AssistantConversation
      lock.unlock()
      guard let session = found else {
        reject("failed", "No open conversation.", nil)
        return
      }
      start(id, reject) { [weak self] in
        let answer = try await session.ask(prompt, schema: schema, temperature: temperature.doubleValue) { partial in
          self?.emit(["id": id, schema.isEmpty ? "text" : "json": partial])
        }
        resolve(answer)
      }
      return
    }
    #endif
    reject("unavailable", "On-device AI needs iOS 26.", nil)
  }

  @objc(close:)
  func close(_ id: String) {
    lock.lock()
    running[id]?.cancel()
    running[id] = nil
    sessions[id] = nil
    lock.unlock()
  }

  @objc(cancel:)
  func cancel(_ id: String) {
    lock.lock()
    running[id]?.cancel()
    running[id] = nil
    lock.unlock()
  }

  #if canImport(FoundationModels)
  @available(iOS 26.0, *)
  private func start(_ id: String, _ reject: @escaping RCTPromiseRejectBlock, _ body: @escaping () async throws -> Void) {
    lock.lock()
    running[id]?.cancel()
    let task = Task {
      do {
        try await body()
      } catch is CancellationError {
        reject("cancelled", "Stopped.", nil)
      } catch let error as LanguageModelSession.GenerationError {
        switch error {
        case .guardrailViolation, .refusal:
          reject("guardrail", "The on-device model declined this request.", error)
        case .exceededContextWindowSize:
          reject("contextWindow", "The conversation got too long for the on-device model.", error)
        case .assetsUnavailable:
          reject("unavailable", "The on-device model isn't ready yet.", error)
        default:
          reject("failed", error.localizedDescription, error)
        }
      } catch {
        reject(Task.isCancelled ? "cancelled" : "failed", error.localizedDescription, error)
      }
    }
    running[id] = task
    lock.unlock()
  }
  #endif
}
#endif

#if canImport(FoundationModels)

// MARK: - The user's schedule, as the tools see it

/// What the app passed in when the conversation opened (built in
/// @planr/core/lib/ai/assistantContext.ts). Plain lines, ready to read.
struct AssistantSnapshot: Sendable {
  let freeTime: [String: String]
  let plans: String
  let records: [String: String]

  init(json: String) {
    let obj = (try? JSONSerialization.jsonObject(with: Data(json.utf8))) as? [String: Any] ?? [:]
    freeTime = obj["freeTime"] as? [String: String] ?? [:]
    plans = obj["plans"] as? String ?? "No active plans."
    records = obj["records"] as? [String: String] ?? [:]
  }
}

/// Thrown out of a tool to end a turn that won't stop looking things up.
struct TooManyLookups: Error {}

/// The lookups of one turn. Reports each to the JS side, so the Assistant can
/// show what it checked ("Checked your evening free time") while it thinks,
/// and stops the turn when it goes round in circles: the model can otherwise
/// repeat the same lookup until the context fills up and never answer.
final class Lookups: @unchecked Sendable {
  /// A turn that answers usually makes one to five.
  static let most = 8
  /// The same lookup once more is harmless; a third time is a loop.
  static let mostRepeats = 2

  private let report: (String, String) -> Void
  private let lock = NSLock()
  private var total = 0
  private var counts: [String: Int] = [:]
  private var found: [String] = []

  init(_ report: @escaping (String, String) -> Void) { self.report = report }

  /// What this turn learned, each answer once.
  var facts: [String] { lock.withLock { found } }

  func startTurn() {
    lock.withLock {
      total = 0
      counts = [:]
      found = []
    }
  }

  /// Hands `answer` to the model, or throws when the turn has had enough.
  func answer(_ tool: String, _ arg: String, _ answer: String) throws -> String {
    try lock.withLock {
      let key = "\(tool):\(arg.lowercased())"
      total += 1
      counts[key, default: 0] += 1
      if total > Self.most || counts[key]! > Self.mostRepeats { throw TooManyLookups() }
      let fact = tool == "freeTime" ? "Free time, \(arg): \(answer)" : answer
      if !found.contains(fact) { found.append(fact) }
    }
    report(tool, arg)
    return answer
  }
}

/// One remembered conversation, with the schedule tools unless it was opened
/// with no schedule. Shared with the Mac eval runner (scripts/assistant-eval),
/// which compiles this file without React so it tests what the app runs.
@available(iOS 26.0, *)
final class AssistantConversation: @unchecked Sendable {
  private let instructions: String
  private let tools: [any Tool]
  private let lookups: Lookups
  private var session: LanguageModelSession
  /// Over twice the longest real answer (a plan's phases, about 400 tokens).
  /// Without a limit the model sometimes writes on without end; a typed answer
  /// cut off here can't be read, so it's asked again.
  private static let longestAnswer = 900
  /// Whether the last turn had to be asked a second time, without tools.
  private(set) var answeredWithoutTools = false

  init(instructions: String, context: String, onLookup: @escaping (String, String) -> Void) {
    let lookups = Lookups(onLookup)
    let snapshot = AssistantSnapshot(json: context)
    let tools: [any Tool] = context.isEmpty ? [] : [
      FreeTimeTool(snapshot: snapshot, lookups: lookups),
      CurrentPlansTool(snapshot: snapshot, lookups: lookups),
      TrackRecordTool(snapshot: snapshot, lookups: lookups),
    ]
    self.instructions = instructions
    self.lookups = lookups
    self.tools = tools
    session = LanguageModelSession(tools: tools, instructions: instructions)
  }

  /// One turn; `schema` empty means plain text. A turn that loops on lookups,
  /// or whose answer can't be read, is asked once more with the tools taken
  /// away and the facts it found written into the prompt.
  func ask(_ prompt: String, schema: String, temperature: Double, onUpdate: @escaping (String) -> Void) async throws -> String {
    let before = session.transcript
    lookups.startTurn()
    answeredWithoutTools = false
    do {
      return try await turn(session, prompt, schema, temperature, onUpdate)
    } catch {
      guard !tools.isEmpty, Self.worthAskingAgain(error) else { throw error }
    }
    try Task.checkCancellation()
    answeredWithoutTools = true

    // What was said so far, without the old lookups: they only take up room.
    let said = before.filter { entry in
      switch entry {
      case .prompt, .response: return true
      default: return false
      }
    }
    let plain = "\(instructions)\nYou have already looked up what you need. Your tools are switched off: answer now."
    let without = LanguageModelSession(tools: [], transcript: Transcript(entries: [Self.entry(plain, tools: [])] + said))
    let facts = lookups.facts
    let asked = facts.isEmpty ? prompt : "\(prompt)\n\nWhat you found in their schedule:\n" + facts.map { "- \($0)" }.joined(separator: "\n")
    do {
      let answer = try await turn(without, asked, schema, temperature, onUpdate)
      // Later turns can look things up again.
      resume(from: without.transcript.filter { if case .instructions = $0 { false } else { true } })
      return answer
    } catch {
      resume(from: said)
      throw error
    }
  }

  private func resume(from said: [Transcript.Entry]) {
    session = LanguageModelSession(tools: tools, transcript: Transcript(entries: [Self.entry(instructions, tools: tools)] + said))
  }

  private func turn(_ session: LanguageModelSession, _ prompt: String, _ schema: String, _ temperature: Double, _ onUpdate: (String) -> Void) async throws -> String {
    let options = GenerationOptions(temperature: temperature, maximumResponseTokens: Self.longestAnswer)
    var last = ""
    if schema.isEmpty {
      for try await snapshot in session.streamResponse(to: prompt, options: options) {
        last = snapshot.content
        onUpdate(last)
      }
    } else {
      let built = try SchemaBuilder.build(json: schema)
      for try await snapshot in session.streamResponse(to: prompt, schema: built, options: options) {
        last = snapshot.content.jsonString
        onUpdate(last)
      }
    }
    return last
  }

  private static func worthAskingAgain(_ error: Error) -> Bool {
    if let e = error as? LanguageModelSession.ToolCallError { return e.underlyingError is TooManyLookups }
    if let e = error as? LanguageModelSession.GenerationError, case .decodingFailure = e { return true }
    return error is TooManyLookups
  }

  private static func entry(_ text: String, tools: [any Tool]) -> Transcript.Entry {
    .instructions(Transcript.Instructions(
      segments: [.text(Transcript.TextSegment(content: text))],
      toolDefinitions: tools.map { Transcript.ToolDefinition(tool: $0) }
    ))
  }
}

@available(iOS 26.0, *)
struct FreeTimeTool: Tool {
  let snapshot: AssistantSnapshot
  let lookups: Lookups
  let name = "freeTime"
  let description = "How much free time the person has on each day of the week, in the morning, middle of the day or evening."

  @Generable
  struct Arguments {
    @Guide(description: "Part of the day", .anyOf(["morning", "midday", "evening"]))
    var partOfDay: String
  }

  func call(arguments: Arguments) async throws -> String {
    try lookups.answer(name, arguments.partOfDay, snapshot.freeTime[arguments.partOfDay] ?? "No free-time information.")
  }
}

@available(iOS 26.0, *)
struct CurrentPlansTool: Tool {
  let snapshot: AssistantSnapshot
  let lookups: Lookups
  let name = "currentPlans"
  let description = "The person's active goals and plans, with weeks left and sessions a week. Use it to avoid duplicating a plan they already have."

  @Generable
  struct Arguments {
    @Guide(description: "A word to look for, or empty for all")
    var search: String
  }

  func call(arguments: Arguments) async throws -> String {
    try lookups.answer(name, arguments.search, find(arguments.search))
  }

  /// A search that finds nothing gives every plan: "running" should still
  /// turn up "Couch to 5K", and there's nothing left to search for.
  private func find(_ search: String) -> String {
    let q = search.trimmingCharacters(in: .whitespaces).lowercased()
    guard !q.isEmpty else { return snapshot.plans }
    let hits = snapshot.plans.split(separator: "\n").filter { $0.lowercased().contains(q) }
    return hits.isEmpty ? "None is called \(search). All of them:\n\(snapshot.plans)" : hits.joined(separator: "\n")
  }
}

@available(iOS 26.0, *)
struct TrackRecordTool: Tool {
  let snapshot: AssistantSnapshot
  let lookups: Lookups
  let name = "trackRecord"
  let description = "How reliably the person has done planned sessions in a category recently: done rate, streak, typical sessions a week. Use it to size a plan to what they really manage."

  @Generable
  struct Arguments {
    @Guide(description: "The category, e.g. Running, Reading, Language")
    var category: String
  }

  func call(arguments: Arguments) async throws -> String {
    try lookups.answer(name, arguments.category, find(arguments.category))
  }

  /// No such category gives the whole record, so there's no need to guess again.
  private func find(_ category: String) -> String {
    let q = category.lowercased()
    if let hit = snapshot.records.first(where: { $0.key.lowercased() == q || $0.key.lowercased().contains(q) || q.contains($0.key.lowercased()) }) {
      return "\(hit.key): \(hit.value)"
    }
    guard !snapshot.records.isEmpty else { return "No history yet." }
    let all = snapshot.records.sorted { $0.key < $1.key }.map { "\($0.key): \($0.value)" }
    return "No history for \(category). What there is:\n" + all.joined(separator: "\n")
  }
}

// MARK: - Schemas described in JSON

/// Builds a GenerationSchema from the small JSON shape in
/// src/lib/ai/assistantSchemas.ts:
///   {type:"object", name, description?, properties:[{name, description?, optional?, schema}]}
///   {type:"array", items, min?, max?}
///   {type:"string", description?, anyOf?}
///   {type:"integer", min?, max?} | {type:"number"} | {type:"boolean"}
@available(iOS 26.0, *)
enum SchemaBuilder {
  struct Bad: Error {}

  static func build(json: String) throws -> GenerationSchema {
    guard let obj = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] else { throw Bad() }
    var counter = 0
    return try GenerationSchema(root: node(obj, &counter), dependencies: [])
  }

  private static func node(_ o: [String: Any], _ counter: inout Int) throws -> DynamicGenerationSchema {
    switch o["type"] as? String {
    case "object":
      counter += 1
      let name = (o["name"] as? String) ?? "Object\(counter)"
      var props: [DynamicGenerationSchema.Property] = []
      for p in (o["properties"] as? [[String: Any]]) ?? [] {
        guard let pname = p["name"] as? String, let ps = p["schema"] as? [String: Any] else { throw Bad() }
        props.append(.init(name: pname, description: p["description"] as? String, schema: try node(ps, &counter), isOptional: (p["optional"] as? Bool) ?? false))
      }
      return DynamicGenerationSchema(name: name, description: o["description"] as? String, properties: props)
    case "array":
      guard let items = o["items"] as? [String: Any] else { throw Bad() }
      return DynamicGenerationSchema(arrayOf: try node(items, &counter), minimumElements: o["min"] as? Int, maximumElements: o["max"] as? Int)
    case "string":
      if let choices = o["anyOf"] as? [String], !choices.isEmpty {
        counter += 1
        return DynamicGenerationSchema(name: (o["name"] as? String) ?? "Choice\(counter)", description: o["description"] as? String, anyOf: choices)
      }
      return DynamicGenerationSchema(type: String.self)
    case "integer":
      let lo = o["min"] as? Int, hi = o["max"] as? Int
      if let lo, let hi { return DynamicGenerationSchema(type: Int.self, guides: [.range(lo...hi)]) }
      if let lo { return DynamicGenerationSchema(type: Int.self, guides: [.minimum(lo)]) }
      return DynamicGenerationSchema(type: Int.self)
    case "number":
      return DynamicGenerationSchema(type: Double.self)
    case "boolean":
      return DynamicGenerationSchema(type: Bool.self)
    default:
      throw Bad()
    }
  }
}
#endif
