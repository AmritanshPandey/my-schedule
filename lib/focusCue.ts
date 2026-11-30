/**
 * The short sound focus mode plays when a rest or a timed step runs out.
 *
 * Two quiet blips from WebAudio plus a vibration where the browser has one.
 * iOS only lets audio start after a user gesture, so focus mode calls
 * `primeFocusCue()` from its buttons; until then the cue is vibration only.
 * Every failure is silent: the on-screen "Time's up" is the real signal.
 */
let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  return ctx;
}

/** Unlock audio from inside a tap so a later cue can play. */
export function primeFocusCue(): void {
  try {
    const c = context();
    if (c && c.state === "suspended") void c.resume();
  } catch {}
}

export function playFocusCue(): void {
  try {
    navigator.vibrate?.(200);
  } catch {}
  try {
    const c = context();
    if (!c || c.state !== "running") return;
    for (const offset of [0, 0.18]) {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      const at = c.currentTime + offset;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.15, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
      osc.connect(gain).connect(c.destination);
      osc.start(at);
      osc.stop(at + 0.13);
    }
  } catch {}
}
