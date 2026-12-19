import Foundation
import FoundationModels

/// The Assistant eval's model runner, for the Mac (macOS 26+, Apple
/// Intelligence on). It's compiled together with the app's own
/// PlanRAssistant.swift and PlanRAI.swift (React parts left out), so the
/// sessions, schedule tools, JSON schemas and typed drafts are the ones the
/// iPhone runs.
///
/// Protocol: one JSON request per line on stdin, one JSON answer per line on
/// stdout, in order. Driven by scripts/assistant-eval/run.mjs.
///   {op:"open", id, instructions, context}
///   {op:"ask", id, prompt, schema, temperature}   -> {text, tools}
///   {op:"close", id}
///   {op:"parseTask", instructions, text, context}  -> {value}
///   {op:"suggestSteps", instructions, prompt}      -> {value}
///   {op:"respond", instructions, prompt, maxTokens, temperature} -> {text}
/// Failures answer {ok:false, code} with the app's codes: unavailable,
/// guardrail, contextWindow, failed.

/// The tools called in a turn. The model may call several at once, so it's
/// locked. Each call also goes to stderr, so the driver still knows about
/// them when it has to give up on the turn.
final class Calls: @unchecked Sendable {
  private var calls: [[String]] = []
  private let lock = NSLock()
  var list: [[String]] { lock.withLock { calls } }
  func clear() { lock.withLock { calls = [] } }
  func add(_ tool: String, _ arg: String) {
    lock.withLock {
      calls.append([tool, arg])
      let line = (try? JSONSerialization.data(withJSONObject: ["tool": [tool, arg]])) ?? Data()
      FileHandle.standardError.write(line + Data("\n".utf8))
    }
  }
}

@main
struct Runner {
  static func main() async {
    var sessions: [String: (LanguageModelSession, Calls)] = [:]
    var asked: Calls?
    while let line = readLine() {
      guard let req = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any], let op = req["op"] as? String else {
        reply(["ok": false, "code": "failed", "message": "bad request"])
        continue
      }
      let started = SuspendingClock.now // stops while the Mac sleeps
      asked = nil
      var out: [String: Any] = ["ok": true]
      do {
        switch op {
        case "open":
          let calls = Calls()
          let session = makeAssistantSession(
            instructions: req["instructions"] as? String ?? "",
            context: req["context"] as? String ?? "{}",
            report: ToolReporter { tool, arg in calls.add(tool, arg) }
          )
          sessions[req["id"] as? String ?? ""] = (session, calls)
        case "close":
          sessions[req["id"] as? String ?? ""] = nil
        case "ask":
          guard let (session, calls) = sessions[req["id"] as? String ?? ""] else { throw Bad("no session") }
          calls.clear()
          asked = calls
          let prompt = req["prompt"] as? String ?? ""
          let schema = req["schema"] as? String ?? ""
          let options = GenerationOptions(temperature: (req["temperature"] as? Double) ?? 0.4)
          if schema.isEmpty {
            out["text"] = try await session.respond(to: prompt, options: options).content
          } else {
            out["text"] = try await session.respond(to: prompt, schema: try SchemaBuilder.build(json: schema), options: options).content.jsonString
          }
          out["tools"] = calls.list
        case "parseTask":
          let session = LanguageModelSession(instructions: req["instructions"] as? String ?? "")
          let r = try await session.respond(
            to: "\(req["context"] as? String ?? "")\n\nSentence: \(req["text"] as? String ?? "")",
            generating: TaskDraft.self,
            options: GenerationOptions(temperature: 0)
          )
          out["value"] = r.content.dictionary
        case "suggestSteps":
          let session = LanguageModelSession(instructions: req["instructions"] as? String ?? "")
          let r = try await session.respond(to: req["prompt"] as? String ?? "", generating: StepList.self, options: GenerationOptions(temperature: 0.4))
          out["value"] = r.content.steps.map { $0.dictionary }
        case "respond":
          let session = LanguageModelSession(instructions: req["instructions"] as? String ?? "")
          let options = GenerationOptions(temperature: (req["temperature"] as? Double) ?? 0.3, maximumResponseTokens: (req["maxTokens"] as? Int) ?? 220)
          out["text"] = try await session.respond(to: req["prompt"] as? String ?? "", options: options).content
        case "availability":
          out["text"] = "\(SystemLanguageModel.default.availability)"
        default:
          throw Bad("unknown op \(op)")
        }
      } catch let error as LanguageModelSession.GenerationError {
        out = ["ok": false, "message": error.localizedDescription]
        switch error {
        case .guardrailViolation, .refusal: out["code"] = "guardrail"
        case .exceededContextWindowSize: out["code"] = "contextWindow"
        case .assetsUnavailable: out["code"] = "unavailable"
        default: out["code"] = "failed"
        }
      } catch {
        out = ["ok": false, "code": "failed", "message": "\(error)"]
      }
      if let asked, out["tools"] == nil { out["tools"] = asked.list }
      out["ms"] = Int((SuspendingClock.now - started) / .milliseconds(1))
      reply(out)
    }
  }

  static func reply(_ obj: [String: Any]) {
    let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{\"ok\":false,\"code\":\"failed\"}".utf8)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data("\n".utf8))
  }
}

struct Bad: Error, CustomStringConvertible {
  let description: String
  init(_ d: String) { description = d }
}
