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
/// LanguageModelSession, so each turn sees the earlier ones. What the model
/// should know about the user's schedule comes in with the instructions. It
/// has no tools: the model called them over and over and often never answered.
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

  private func emit(_ body: [String: Any]) {
    if listening { sendEvent(withName: "PlanRAssistantStream", body: body) }
  }

  @objc(open:instructions:resolver:rejecter:)
  func open(
    _ id: String,
    instructions: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      let session = LanguageModelSession(instructions: instructions)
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
