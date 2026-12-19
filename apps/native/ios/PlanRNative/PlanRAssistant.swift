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
      let report = ToolReporter { [weak self] tool, arg in self?.emit(["id": id, "tool": tool, "arg": arg]) }
      let session = makeAssistantSession(instructions: instructions, context: context, report: report)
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
      let found = sessions[id] as? LanguageModelSession
      lock.unlock()
      guard let session = found else {
        reject("failed", "No open conversation.", nil)
        return
      }
      let options = GenerationOptions(temperature: temperature.doubleValue)
      start(id, reject) { [weak self] in
        if schema.isEmpty {
          var last = ""
          for try await snapshot in session.streamResponse(to: prompt, options: options) {
            last = snapshot.content
            self?.emit(["id": id, "text": last])
          }
          resolve(last)
        } else {
          let built = try SchemaBuilder.build(json: schema)
          var last = ""
          for try await snapshot in session.streamResponse(to: prompt, schema: built, options: options) {
            last = snapshot.content.jsonString
            self?.emit(["id": id, "json": last])
          }
          resolve(last)
        }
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

/// Tells the JS side when the model looks something up, so the Assistant can
/// show what it checked ("Checked your evening free time") while it thinks.
final class ToolReporter: @unchecked Sendable {
  private let send: (String, String) -> Void
  init(_ send: @escaping (String, String) -> Void) { self.send = send }
  func called(_ tool: String, _ arg: String) { send(tool, arg) }
}

/// One conversation with the schedule tools. Shared with the Mac eval runner
/// (scripts/assistant-eval), which compiles this file without React so it
/// tests the same tools and schemas the app uses.
@available(iOS 26.0, *)
func makeAssistantSession(instructions: String, context: String, report: ToolReporter) -> LanguageModelSession {
  let snapshot = AssistantSnapshot(json: context)
  let tools: [any Tool] = [
    FreeTimeTool(snapshot: snapshot, report: report),
    CurrentPlansTool(snapshot: snapshot, report: report),
    TrackRecordTool(snapshot: snapshot, report: report),
  ]
  return LanguageModelSession(tools: tools, instructions: instructions)
}

@available(iOS 26.0, *)
struct FreeTimeTool: Tool {
  let snapshot: AssistantSnapshot
  let report: ToolReporter
  let name = "freeTime"
  let description = "How much free time the person has on each day of the week, in the morning, middle of the day or evening."

  @Generable
  struct Arguments {
    @Guide(description: "Part of the day", .anyOf(["morning", "midday", "evening"]))
    var partOfDay: String
  }

  func call(arguments: Arguments) async throws -> String {
    report.called(name, arguments.partOfDay)
    return snapshot.freeTime[arguments.partOfDay] ?? "No free-time information."
  }
}

@available(iOS 26.0, *)
struct CurrentPlansTool: Tool {
  let snapshot: AssistantSnapshot
  let report: ToolReporter
  let name = "currentPlans"
  let description = "The person's active goals and plans, with weeks left and sessions a week. Use it to avoid duplicating a plan they already have."

  @Generable
  struct Arguments {
    @Guide(description: "A word to look for, or empty for all")
    var search: String
  }

  func call(arguments: Arguments) async throws -> String {
    report.called(name, arguments.search)
    let q = arguments.search.trimmingCharacters(in: .whitespaces).lowercased()
    guard !q.isEmpty else { return snapshot.plans }
    let hits = snapshot.plans.split(separator: "\n").filter { $0.lowercased().contains(q) }
    return hits.isEmpty ? "No active plan mentions \(arguments.search)." : hits.joined(separator: "\n")
  }
}

@available(iOS 26.0, *)
struct TrackRecordTool: Tool {
  let snapshot: AssistantSnapshot
  let report: ToolReporter
  let name = "trackRecord"
  let description = "How reliably the person has done planned sessions in a category recently: done rate, streak, typical sessions a week. Use it to size a plan to what they really manage."

  @Generable
  struct Arguments {
    @Guide(description: "The category, e.g. Running, Reading, Language")
    var category: String
  }

  func call(arguments: Arguments) async throws -> String {
    report.called(name, arguments.category)
    let q = arguments.category.lowercased()
    if let hit = snapshot.records.first(where: { $0.key.lowercased() == q || $0.key.lowercased().contains(q) || q.contains($0.key.lowercased()) }) {
      return "\(hit.key): \(hit.value)"
    }
    return snapshot.records.isEmpty
      ? "No history yet."
      : "No category called \(arguments.category). Categories: " + snapshot.records.keys.sorted().joined(separator: ", ")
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
