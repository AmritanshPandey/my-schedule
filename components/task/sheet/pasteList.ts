/**
 * "Paste a list": one subtask per non-empty line, with a leading bullet,
 * dash, checkbox or number ("1." / "2)") stripped.
 */
export function pastedLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•–]|\[[ xX]?\]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
}
