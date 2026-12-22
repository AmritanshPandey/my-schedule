"use client";

/**
 * BrowserLocalProvider — runs a small language model entirely in-browser using
 * @huggingface/transformers (Transformers.js) with WebGPU acceleration where
 * available, falling back to WASM on devices without WebGPU.
 *
 * Design principles:
 * ─────────────────
 * • No cloud API calls. All inference happens on the user's own device.
 * • Lazy init: the pipeline is NOT created on page load. It initialises the
 *   first time a request arrives, keeping the browser snappy until the user
 *   explicitly triggers an AI feature.
 * • Singleton: one pipeline shared across all requests. Re-entrant callers
 *   await the in-flight initialisation promise rather than starting a second
 *   download.
 * • WebGPU → WASM fallback: attempts GPU-accelerated inference and silently
 *   falls back to the WASM/CPU backend when the browser or hardware doesn't
 *   support WebGPU.
 * • Quantized weights, chosen per backend at pipeline() call time — q4f16 on
 *   WebGPU, q4 on the WASM/CPU fallback (see dtypeFor). Both are far smaller
 *   than the fp32 default, though still larger than "4 bits × N params"
 *   suggests, since only the weights are quantised.
 * • Real token streaming: TextStreamer callbacks are bridged to an AsyncGenerator
 *   via a queue, giving the UI progressive "Found N tasks…" updates.
 * • PlanR-specialized prompts: all requests are rewritten via rewriteForBrowserModel()
 *   from browserPrompts.ts before inference — compact, few-shot-guided prompts
 *   tuned for ≲1B-param instruction models. aiActions.ts is not modified.
 * • Progress events: planr-browser-ai-status CustomEvents on window so any UI
 *   component can render a live download indicator without coupling.
 *
 * Status event shape (BrowserAIStatus):
 *   { phase: "loading"|"ready"|"error", progress?: number, message?: string }
 */

import { DEFAULT_BROWSER_CONFIG } from "../config";
import type { AIConnectionTestResult, AIGenerateOptions, AIMessage, AIProvider, AIProviderConfig } from "../types";
import { rewriteForBrowserModel } from "./browserPrompts";
import { captureInteraction, isCaptureEnabled } from "../capture";
import { onDeviceLLMSupport, OnDeviceModelUnavailableError } from "../deviceCapability";
import type { TextGenerationPipeline, PreTrainedTokenizer } from "@huggingface/transformers";

// ─── Status event ────────────────────────────────────────────────────────────

/** Fired when the in-browser model load progresses or completes — components
 *  observe it via lib/ai/useBrowserAI.ts rather than polling. */
export const BROWSER_AI_STATUS_EVENT = "planr:ai:browser-status";

/** Fired when AI is asked for and the model isn't on this device. The app
 *  answers with the size and a Download button (components/ai/AIDownloadSheet). */
export const BROWSER_AI_NEEDS_DOWNLOAD_EVENT = "planr:ai:browser-needs-download";

export interface BrowserAIStatus {
  phase: "loading" | "ready" | "error";
  /** 0–100 during download, absent after ready/error. */
  progress?: number;
  message?: string;
}

function emitStatus(status: BrowserAIStatus): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<BrowserAIStatus>(BROWSER_AI_STATUS_EVENT, { detail: status }));
}

/** The model this instance was constructed with, falling back to the default
 *  if the saved config is somehow blank (e.g. a cleared localStorage field). */
function resolveModel(config: AIProviderConfig): string {
  return config.model.trim() || DEFAULT_BROWSER_CONFIG.model;
}

/**
 * Models whose fp16 weights are known-good on WebGPU, verified by actually
 * generating with them rather than by assuming.
 *
 * `q4f16` is meaningfully smaller — ~460 MB versus ~750 MB for Qwen2.5-0.5B —
 * but it is NOT universally safe. SmolLM2-360M-Instruct-ONNX loads happily
 * under q4f16 and then generates an empty string every time, which surfaced to
 * the user as "Model loaded but returned no output". Plain q4 is the
 * conservative choice, so anything not on this list gets it: an unfamiliar or
 * user-typed model should download more rather than silently produce nothing.
 */
const FP16_SAFE_MODELS = new Set<string>([
  "onnx-community/Qwen2.5-0.5B-Instruct",
]);

/**
 * Which quantised weights to fetch.
 *
 * fp16 needs real hardware support, which WebGPU has (via shader-f16) and the
 * WASM/CPU backend does not reliably — so the smaller weights require both a
 * WebGPU backend and a model verified to produce output under them.
 */
function dtypeFor(device: "webgpu" | "wasm", model: string): "q4f16" | "q4" {
  return device === "webgpu" && FP16_SAFE_MODELS.has(model) ? "q4f16" : "q4";
}

/** True once a pipeline is live in this tab — no cache round-trip needed. */
export function isBrowserModelLoaded(model: string): boolean {
  return _pipeline !== null && _loadedModel === model;
}

/**
 * Whether this model's weights are already in the browser cache, i.e. whether
 * using AI right now would start a several-hundred-megabyte download.
 *
 * Transformers.js caches under `env.cacheKey` ('transformers-cache') keyed by
 * the full remote URL. Rather than rebuilding that URL here — which would
 * silently drift if the host or path template ever changed — this scans the
 * cache keys for one that mentions both this model and an .onnx weights file.
 *
 * Returns false rather than throwing wherever the Cache API is unavailable
 * (private browsing, an iframe with a strict policy), so the caller degrades
 * to "not downloaded" instead of breaking.
 */
/** Below this, a cached weights file is a stub rather than real weights. */
const REAL_WEIGHTS_MIN_BYTES = 50 * 1024 * 1024;

export async function isBrowserModelCached(model: string): Promise<boolean> {
  if (isBrowserModelLoaded(model)) return true;
  try {
    if (typeof caches === "undefined") return false;
    const cache = await caches.open("transformers-cache");
    const keys = await cache.keys();
    const weights = keys.filter((req) => req.url.includes(model) && /\.onnx(_data)?$/.test(req.url));
    if (weights.length === 0) return false;

    // Larger ONNX exports keep the graph in `.onnx` and the actual tensors in a
    // sibling `.onnx_data` — gemma-3-1b is 339 KB of graph next to 819 MB of
    // weights. Matching on `.onnx` alone therefore reported "downloaded" for a
    // download that had barely started, which is exactly what this check
    // exists to prevent. The data file is fetched after the graph, so its
    // presence is the honest signal.
    if (weights.some((req) => req.url.endsWith(".onnx_data"))) return true;

    // Single-file model: the `.onnx` must itself be substantial. A cached
    // response keeps its headers, so this costs nothing — no body is read.
    for (const req of weights) {
      const res = await cache.match(req);
      const len = Number(res?.headers.get("content-length") ?? NaN);
      // Unknown length: trust it rather than claim "not downloaded" forever,
      // which would loop the user through a download they already completed.
      if (!Number.isFinite(len) || len >= REAL_WEIGHTS_MIN_BYTES) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Fetch and initialise the model without generating anything.
 *
 * For UI that offers the download ahead of first use, instead of letting it
 * start invisibly inside someone's first real request. Safe to call more than
 * once — getPipeline dedupes an in-flight load rather than starting a second
 * download — and progress reaches the UI through the usual status events.
 */
export async function preloadBrowserModel(model?: string): Promise<void> {
  await getPipeline(model?.trim() || DEFAULT_BROWSER_CONFIG.model);
}

/** Roughly what the first download costs, for UI that warns before starting
 *  it. Only the fp16-verified models get the smaller weights, so the estimate
 *  has to know which model is actually selected. */
export function browserModelDownloadLabel(model?: string): string {
  const webgpu = typeof navigator !== "undefined" && "gpu" in navigator;
  const fp16 = webgpu && !!model && FP16_SAFE_MODELS.has(model);
  // The unverified-model range covers plain q4 across the models this app
  // actually offers (roughly 400 MB at 0.5B params up to ~900 MB at 1B) —
  // widen it here rather than per-model if a bigger default is ever added.
  return fp16 ? "~460 MB" : "~400-900 MB";
}

// ─── Pipeline singleton ───────────────────────────────────────────────────────

// TextStreamer is stored after the first dynamic import so streamChat can use it
// without a redundant await import(). Type is the class constructor, not an instance.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _TextStreamer: (new (tokenizer: PreTrainedTokenizer, opts: Record<string, unknown>) => any) | null = null;

let _pipeline: TextGenerationPipeline | null = null;
let _initPromise: Promise<TextGenerationPipeline> | null = null;
let _loadedModel = "";

async function getPipeline(model: string): Promise<TextGenerationPipeline> {
  // The last line of defence: whatever UI path asked, never pull the weights
  // into a page that would be killed for it (see lib/ai/deviceCapability.ts).
  const support = onDeviceLLMSupport();
  if (!support.supported) throw new OnDeviceModelUnavailableError(support);

  // Return the cached pipeline if the model hasn't changed.
  if (_pipeline && _loadedModel === model) return _pipeline;

  // If a load is already in-flight, await it (deduplication).
  if (_initPromise) return _initPromise;

  _initPromise = (async (): Promise<TextGenerationPipeline> => {
    emitStatus({ phase: "loading", progress: 0, message: "Initialising…" });

    const { pipeline, env, TextStreamer } = await import("@huggingface/transformers");
    // Store TextStreamer for use in streamChat without re-importing.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    _TextStreamer = TextStreamer as any;

    // Use the browser's built-in Cache API for model files (persists across reloads).
    env.useBrowserCache = true;
    // Never try to resolve local filesystem paths.
    env.allowLocalModels = false;

    function onProgress(event: {
      status: string;
      progress?: number;
      file?: string;
    }) {
      if (event.status === "progress" && typeof event.progress === "number") {
        emitStatus({
          phase: "loading",
          progress: Math.round(event.progress),
          message: event.file
            ? `Downloading ${event.file.split("/").pop()}…`
            : "Downloading model…",
        });
      } else if (event.status === "initiate") {
        emitStatus({ phase: "loading", progress: 0, message: "Preparing…" });
      } else if (event.status === "done") {
        emitStatus({ phase: "loading", progress: 100, message: "Loading into memory…" });
      }
    }

    // Detect WebGPU; fall back to WASM/CPU.
    const device =
      typeof navigator !== "undefined" && "gpu" in navigator
        ? "webgpu"
        : "wasm";

    let pipe: TextGenerationPipeline;
    try {
      pipe = (await pipeline("text-generation", model, {
        device,
        dtype: dtypeFor(device, model),
        progress_callback: onProgress,
      })) as TextGenerationPipeline;
    } catch (gpuErr) {
      if (device === "webgpu") {
        // WebGPU init failed (driver issue, unsupported GPU…) — retry on WASM.
        // Note this also changes dtype, so the fp16 weights fetched so far are
        // not reused: a failed GPU init costs a second, larger download.
        emitStatus({ phase: "loading", progress: 0, message: "Falling back to CPU…" });
        pipe = (await pipeline("text-generation", model, {
          device: "wasm",
          dtype: dtypeFor("wasm", model),
          progress_callback: onProgress,
        })) as TextGenerationPipeline;
      } else {
        throw gpuErr;
      }
    }

    _pipeline = pipe;
    _loadedModel = model;
    _initPromise = null;
    emitStatus({ phase: "ready", message: model });
    return pipe;
  })().catch((err: unknown) => {
    _initPromise = null;
    const message = err instanceof Error ? err.message : "Unknown error loading model.";
    emitStatus({ phase: "error", message });
    throw err;
  });

  return _initPromise;
}

/** Prepends `systemPrompt` onto the first user turn instead of sending it as
 *  its own "system" role message — see the Gemma comment at this function's
 *  one call site for why. Falls back to a lone user turn carrying just the
 *  system prompt in the (never expected in practice) case of an empty
 *  message list, rather than dropping it silently. */
function foldSystemIntoFirstUserTurn(systemPrompt: string, messages: AIMessage[]): AIMessage[] {
  if (messages.length === 0) return [{ role: "user", content: systemPrompt }];
  const [first, ...rest] = messages;
  return [{ role: "user", content: `${systemPrompt}\n\n${first.content}` }, ...rest];
}

// ─── Real token streaming ─────────────────────────────────────────────────────
//
// TextStreamer.put() fires synchronously inside each generation step of pipe().
// We bridge it to an AsyncGenerator via a callback queue:
//   • Tokens accumulate in `chunks[]`
//   • `notify()` resolves the generator's current suspension point
//   • The generator drains the queue, then suspends again until the next token
// JS is single-threaded so there are no race conditions; the queue handles burst
// arrivals (multiple tokens before the generator resumes).

async function* streamGenerate(
  model: string,
  systemPrompt: string,
  messages: AIMessage[],
  opts: AIGenerateOptions,
): AsyncGenerator<string> {
  const pipe = await getPipeline(model);
  const rewritten = rewriteForBrowserModel({ messages, systemPrompt, signal: opts.signal, actionHint: opts.actionHint, recentRejections: opts.recentRejections });

  const maxNewTokens = opts.maxTokens ?? rewritten._maxNewTokens ?? 512;
  const temperature  = opts.temperature ?? rewritten._temperature ?? 0.1;
  // Small models decoding greedily fall into repetition loops — the visible
  // symptom was the assistant restating the user's request forever instead of
  // answering. A mild penalty breaks the cycle. Deliberately mild, and without
  // no_repeat_ngram_size, because valid JSON legitimately repeats short
  // sequences (`","title":`) and a hard n-gram ban would corrupt it.
  const REPETITION_PENALTY = 1.12;
  // The system prompt is a real turn, not metadata — rewriteForBrowserModel
  // only rewrites systemPrompt/messages text, it doesn't fold one into the
  // other. AIMessage's role type is deliberately just "user"|"assistant"
  // (every other provider's wire format), so the "system" turn is added here,
  // on the looser shape Transformers.js's pipe() actually accepts.
  //
  // Gemma is the one documented exception: Google's own chat-template docs
  // say Gemma recognizes only user/model turns, and an unsupported system
  // turn gets silently DROPPED by the template rather than erroring — which
  // would quietly strip every JSON-schema instruction this app depends on
  // with no visible failure. Fold it into the first user turn instead for
  // any Gemma model; every other model here already accepts a real system
  // turn, so they're untouched.
  const chatInput = /gemma/i.test(model)
    ? foldSystemIntoFirstUserTurn(rewritten.systemPrompt, rewritten.messages)
    : [{ role: "system", content: rewritten.systemPrompt }, ...rewritten.messages];

  // Read once per request — negligible cost, and keeps the hot streaming
  // path a single skipped branch when capture is off (the default). See
  // lib/ai/capture.ts for what this feeds into.
  const capturing = isCaptureEnabled();
  const recordCapture = (response: string) => {
    if (!capturing) return;
    try {
      captureInteraction({
        action: rewritten._actionType ?? "unknown",
        model,
        systemPrompt: rewritten.systemPrompt,
        messages: rewritten.messages,
        response,
      });
    } catch {
      /* best effort — never let capture break a real generation */
    }
  };

  // Fallback to batch completion if TextStreamer wasn't stored yet (shouldn't
  // happen since getPipeline() above sets it, but guard defensively).
  if (!_TextStreamer) {
    const result = await pipe(chatInput, {
      max_new_tokens: maxNewTokens,
      temperature,
      do_sample: temperature > 0,
      repetition_penalty: REPETITION_PENALTY,
      return_full_text: false,
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    const text = extractText(result);
    recordCapture(text);
    yield text;
    return;
  }

  const chunks: string[] = [];
  let isDone = false;
  let notify: () => void = () => {};
  let fullResponse = "";

  // The Transformers.js type omits .tokenizer but it exists on the runtime object.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tokenizer = (pipe as any).tokenizer as PreTrainedTokenizer;
  const streamer = new _TextStreamer(tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (text: string) => {
      chunks.push(text);
      if (capturing) fullResponse += text;
      notify(); // wake the generator if it's waiting
    },
  });

  const inferencePromise = (pipe(chatInput, {
    max_new_tokens: maxNewTokens,
    temperature,
    do_sample: temperature > 0,
    repetition_penalty: REPETITION_PENALTY,
    return_full_text: false,
    streamer,
    ...(opts.signal ? { signal: opts.signal } : {}),
  }) as Promise<unknown>)
    .then(() => { isDone = true; notify(); })
    .catch((err: unknown) => { isDone = true; notify(); throw err; });

  // Drain the queue; suspend between tokens.
  while (!isDone || chunks.length > 0) {
    if (chunks.length > 0) {
      yield chunks.shift()!;
    } else {
      await new Promise<void>((resolve) => { notify = resolve; });
    }
  }

  // Re-throw any inference error so aiActions.ts error handling still fires.
  // Capture only fires here, past the await — never on abort/error.
  await inferencePromise;
  recordCapture(fullResponse);
}

// Extracts text from the various generated_text shapes Transformers.js may return.
function extractText(result: unknown): string {
  const raw = (Array.isArray(result) ? result[0] : result) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (typeof raw?.generated_text === "string") return raw.generated_text;
  if (Array.isArray(raw?.generated_text)) {
    const last = raw.generated_text[raw.generated_text.length - 1] as unknown;
    if (typeof last === "string") return last;
    if (last && typeof last === "object" && "content" in last) {
      const content = (last as { content: unknown }).content;
      return typeof content === "string" ? content : "";
    }
  }
  return "";
}

// ─── Exports ──────────────────────────────────────────────────────────────────

export class BrowserProvider implements AIProvider {
  readonly kind = "browser";
  private config: AIProviderConfig;

  constructor(config: AIProviderConfig) {
    this.config = config;
  }

  async *generate(systemPrompt: string, messages: AIMessage[], opts: AIGenerateOptions = {}): AsyncGenerator<string> {
    const model = resolveModel(this.config);
    // Never start the download from inside a request: ask first, with the size.
    // An unsupported device falls through to getPipeline, which says why.
    if (onDeviceLLMSupport().supported && !_initPromise && !(await isBrowserModelCached(model))) {
      window.dispatchEvent(new Event(BROWSER_AI_NEEDS_DOWNLOAD_EVENT));
      throw new Error("The AI model isn't on this device yet. Download it, then try again.");
    }
    yield* streamGenerate(model, systemPrompt, messages, opts);
  }

  async testConnection(): Promise<AIConnectionTestResult> {
    const started = performance.now();
    try {
      let text = "";
      // Settings names the size on its own button, so testing may download.
      for await (const chunk of streamGenerate(
        resolveModel(this.config),
        "You are a terse assistant. Reply only with the text requested.",
        [{ role: "user", content: "Reply with: OK" }],
        { maxTokens: 16, temperature: 0 },
      )) {
        text += chunk;
      }
      const elapsedSeconds = (performance.now() - started) / 1000;
      const ok = text.trim().length > 0;
      return ok
        ? { ok: true, model: resolveModel(this.config), tokensPerSecond: elapsedSeconds > 0 ? Math.round(text.length / 4 / elapsedSeconds) : undefined }
        : { ok: false, error: "Model loaded but returned no output. Try a different model." };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Could not initialise in-browser model." };
    }
  }
}
