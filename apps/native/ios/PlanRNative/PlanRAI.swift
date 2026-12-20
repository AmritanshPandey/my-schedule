import Foundation
#if canImport(React)
import React
#endif
#if canImport(FoundationModels)
import FoundationModels
#endif

/// Apple's on-device language model (Foundation Models, iOS 26+), for the
/// app's TypeScript layer (src/lib/ai/onDeviceAI.ts).
///
/// The model only words things and drafts structures; the app decides. Every
/// result goes through @planr/core/lib/ai/onDeviceChecks.ts or
/// validateSummary before anyone sees it, and nothing is applied without the
/// user confirming. Structured answers use guided generation, so the model
/// returns typed values rather than JSON text that needs repairing.
///
/// Errors reject with a short code ("unavailable", "guardrail",
/// "contextWindow", "cancelled", "failed") that the TypeScript side turns into
/// a quiet fallback.
#if canImport(React)
@objc(PlanRAI)
final class PlanRAI: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  /// The request in flight, so leaving a screen can stop it.
  private var current: Task<Void, Never>?

  @objc func availability(_ resolve: @escaping RCTPromiseResolveBlock, rejecter _: @escaping RCTPromiseRejectBlock) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      switch SystemLanguageModel.default.availability {
      case .available:
        resolve("available")
      case .unavailable(.deviceNotEligible):
        resolve("notEligible")
      case .unavailable(.appleIntelligenceNotEnabled):
        resolve("notEnabled")
      case .unavailable(.modelNotReady):
        resolve("notReady")
      case .unavailable:
        resolve("notReady")
      }
      return
    }
    #endif
    resolve("unsupportedOS")
  }

  /// Plain text: the progress note, a category note, the weekly review.
  @objc func respond(
    _ instructions: String,
    prompt: String,
    maxTokens: NSNumber,
    temperature: NSNumber,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      run(reject) {
        let session = LanguageModelSession(instructions: instructions)
        let options = GenerationOptions(temperature: temperature.doubleValue, maximumResponseTokens: maxTokens.intValue)
        let response = try await session.respond(to: prompt, options: options)
        resolve(response.content)
      }
      return
    }
    #endif
    reject("unavailable", "On-device AI needs iOS 26.", nil)
  }

  /// Steps for one task. Resolves an array of { title, sets?, reps?, weightKg?, minutes? }.
  @objc func suggestSteps(
    _ instructions: String,
    prompt: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      run(reject) {
        let session = LanguageModelSession(instructions: instructions)
        let response = try await session.respond(
          to: prompt,
          generating: StepList.self,
          options: GenerationOptions(temperature: 0.4)
        )
        resolve(response.content.steps.map { $0.dictionary })
      }
      return
    }
    #endif
    reject("unavailable", "On-device AI needs iOS 26.", nil)
  }

  /// A task draft from one sentence. `context` names today and the user's
  /// categories. Resolves { title, weekday?, dateOffsetDays?, startTime?, durationMinutes?, categoryId? }.
  @objc func parseTask(
    _ instructions: String,
    text: String,
    context: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      run(reject) {
        let session = LanguageModelSession(instructions: instructions)
        let response = try await session.respond(
          to: "\(context)\n\nSentence: \(text)",
          generating: TaskDraft.self,
          options: GenerationOptions(temperature: 0)
        )
        resolve(response.content.dictionary)
      }
      return
    }
    #endif
    reject("unavailable", "On-device AI needs iOS 26.", nil)
  }

  /// The Assistant's builder: goal, milestones and weekly sessions, each a
  /// typed draft. Checked in @planr/core/lib/ai/assistantBuild.ts.
  @objc func draftGoal(
    _ instructions: String,
    prompt: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      run(reject) {
        let session = LanguageModelSession(instructions: instructions)
        let r = try await session.respond(to: prompt, generating: GoalPlanDraft.self, options: GenerationOptions(temperature: 0.3))
        resolve(r.content.dictionary)
      }
      return
    }
    #endif
    reject("unavailable", "On-device AI needs iOS 26.", nil)
  }

  @objc func draftMilestones(
    _ instructions: String,
    prompt: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      run(reject) {
        let session = LanguageModelSession(instructions: instructions)
        let r = try await session.respond(to: prompt, generating: MilestoneList.self, options: GenerationOptions(temperature: 0.4))
        resolve(r.content.milestones.map { ["title": $0.title, "week": $0.week] })
      }
      return
    }
    #endif
    reject("unavailable", "On-device AI needs iOS 26.", nil)
  }

  @objc func draftTaskPlans(
    _ instructions: String,
    prompt: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    #if canImport(FoundationModels)
    if #available(iOS 26.0, *) {
      run(reject) {
        let session = LanguageModelSession(instructions: instructions)
        let r = try await session.respond(to: prompt, generating: TaskPlanList.self, options: GenerationOptions(temperature: 0.4))
        resolve(r.content.tasks.map { ["title": $0.title, "sessionsPerWeek": $0.sessionsPerWeek, "minutes": $0.minutes] })
      }
      return
    }
    #endif
    reject("unavailable", "On-device AI needs iOS 26.", nil)
  }

  @objc func cancel() {
    current?.cancel()
    current = nil
  }

  #if canImport(FoundationModels)
  /// One request at a time: a new one stops the last (the screens only ever
  /// want the latest answer).
  @available(iOS 26.0, *)
  private func run(_ reject: @escaping RCTPromiseRejectBlock, _ body: @escaping () async throws -> Void) {
    current?.cancel()
    current = Task {
      do {
        try await body()
      } catch is CancellationError {
        reject("cancelled", "Stopped.", nil)
      } catch let error as LanguageModelSession.GenerationError {
        switch error {
        case .guardrailViolation, .refusal:
          reject("guardrail", "The on-device model declined this request.", error)
        case .exceededContextWindowSize:
          reject("contextWindow", "That was too long for the on-device model.", error)
        case .assetsUnavailable:
          reject("unavailable", "The on-device model isn't ready yet.", error)
        default:
          reject("failed", error.localizedDescription, error)
        }
      } catch {
        reject(Task.isCancelled ? "cancelled" : "failed", error.localizedDescription, error)
      }
    }
  }
  #else
  private func run(_ reject: @escaping RCTPromiseRejectBlock, _ body: @escaping () async throws -> Void) {
    reject("unavailable", "On-device AI isn't available.", nil)
  }
  #endif
}
#endif

#if canImport(FoundationModels)
@available(iOS 26.0, *)
@Generable
struct StepList {
  @Guide(description: "The steps, in the order they are done", .count(2...6))
  var steps: [Step]
}

@available(iOS 26.0, *)
@Generable
struct Step {
  @Guide(description: "Short step title, 2-6 words, or the exercise name")
  var title: String
  @Guide(description: "Sets, for a weight exercise only", .range(1...10))
  var sets: Int?
  @Guide(description: "Reps per set, for a weight exercise only", .range(1...30))
  var reps: Int?
  @Guide(description: "Starting weight in kilograms, for a weight exercise only")
  var weightKg: Double?
  @Guide(description: "Minutes, for a timed step only", .range(1...240))
  var minutes: Int?

  var dictionary: [String: Any] {
    var d: [String: Any] = ["title": title]
    if let sets { d["sets"] = sets }
    if let reps { d["reps"] = reps }
    if let weightKg { d["weightKg"] = weightKg }
    if let minutes { d["minutes"] = minutes }
    return d
  }
}

@available(iOS 26.0, *)
@Generable
struct TaskDraft {
  @Guide(description: "The activity in 2-6 words, without the day or time")
  var title: String
  @Guide(description: "Full weekday name, only if one is named", .anyOf(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]))
  var weekday: String?
  @Guide(description: "0 for today, 1 for tomorrow, and so on; only if a day is said", .range(0...13))
  var dateOffsetDays: Int?
  @Guide(description: "Start time as 24-hour HH:MM, only if a time is said")
  var startTime: String?
  @Guide(description: "Length in minutes, only if a length is said", .range(5...480))
  var durationMinutes: Int?
  @Guide(description: "One category id from the list, only if it clearly fits")
  var categoryId: String?

  var dictionary: [String: Any] {
    var d: [String: Any] = ["title": title]
    if let weekday { d["weekday"] = weekday }
    if let dateOffsetDays { d["dateOffsetDays"] = dateOffsetDays }
    if let startTime { d["startTime"] = startTime }
    if let durationMinutes { d["durationMinutes"] = durationMinutes }
    if let categoryId { d["categoryId"] = categoryId }
    return d
  }
}
@available(iOS 26.0, *)
@Generable
struct GoalPlanDraft {
  @Guide(description: "The outcome they want, 3-8 words")
  var goalTitle: String
  @Guide(description: "The plan that gets there, 2-5 words")
  var planTitle: String
  @Guide(description: "One plain sentence on what the plan works on")
  var summary: String
  @Guide(description: "A realistic length for the plan in weeks", .range(2...52))
  var weeks: Int
  @Guide(description: "One category id from the list, only if it clearly fits")
  var categoryId: String?
  @Guide(description: "The kind of work", .anyOf(["run", "barbell", "book", "school", "brain", "code", "briefcase", "sleep", "star"]))
  var icon: String

  var dictionary: [String: Any] {
    var d: [String: Any] = ["goalTitle": goalTitle, "planTitle": planTitle, "summary": summary, "weeks": weeks, "icon": icon]
    if let categoryId { d["categoryId"] = categoryId }
    return d
  }
}

@available(iOS 26.0, *)
@Generable
struct MilestoneList {
  @Guide(description: "Checkpoints in order", .count(3...5))
  var milestones: [MilestoneItem]
}

@available(iOS 26.0, *)
@Generable
struct MilestoneItem {
  @Guide(description: "A checkpoint someone can tell they reached, 3-8 words")
  var title: String
  @Guide(description: "Week of the plan it is reached by", .range(1...52))
  var week: Int
}

@available(iOS 26.0, *)
@Generable
struct TaskPlanList {
  @Guide(description: "The kinds of weekly session", .count(1...3))
  var tasks: [TaskPlanItem]
}

@available(iOS 26.0, *)
@Generable
struct TaskPlanItem {
  @Guide(description: "The activity, 2-5 words")
  var title: String
  @Guide(description: "Times a week", .range(1...7))
  var sessionsPerWeek: Int
  @Guide(description: "Minutes per session", .range(10...180))
  var minutes: Int
}
#endif
