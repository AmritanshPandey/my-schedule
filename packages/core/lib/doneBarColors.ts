/**
 * The day's done bar: amber while there's work left, green when it's all done.
 *
 * Returns the gradient's two ends for a share done (0–100). The leading edge
 * greens in step with progress and the start follows more slowly, so a
 * half-done day reads amber-into-green and a finished one is fully green.
 * Pure, so web and iOS draw the same colours.
 */
// Blended by hue (HSL), not by RGB: a straight RGB blend of amber and green
// passes through a muddy olive, while the hue path runs through yellow-green.
const AMBER: [number, number, number] = [38, 92, 50]; // amber-500 #f59e0b
const GREEN = { light: [142, 76, 36] as [number, number, number], dark: [142, 71, 45] as [number, number, number] }; // green-600 / green-500

function hex(h: number, s: number, l: number): string {
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${[f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`;
}

function mix(t: number, dark: boolean): string {
  // The ends are the exact palette colours; HSL round-trips can drift a step.
  if (t <= 0) return "#f59e0b";
  if (t >= 1) return dark ? "#22c55e" : "#16a34a";
  const to = dark ? GREEN.dark : GREEN.light;
  const [h, s, l] = AMBER.map((c, i) => c + (to[i] - c) * t);
  return hex(h, s, l);
}

export function doneBarColors(pct: number, dark = false): [string, string] {
  const t = Math.max(0, Math.min(100, pct)) / 100;
  return [mix(t * t, dark), mix(t, dark)];
}
