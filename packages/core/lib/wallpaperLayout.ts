/**
 * Where everything goes on the lock-screen wallpaper of today's schedule.
 *
 * Shared by the web canvas renderer (lib/wallpaper.ts) and the native SVG one
 * (apps/native DayWallpaperSheet), so the two draw the same image. Pure: it
 * works in the export's pixels and knows nothing about drawing.
 *
 * The card sits in the band an iPhone lock screen leaves free: below the clock
 * and the widget row, above the flashlight and camera buttons. Items are
 * grouped by part of the day, with the Routine screen's cut-offs. A day too
 * long for the band keeps its type size and ends with "+N more" (the earliest
 * items stay) rather than shrinking every row until it's hard to read.
 */
import { RITUAL_TIME_BUCKETS } from "./ritualGrouping";

export type DayPartLabel = "Morning" | "Afternoon" | "Evening";

export function dayPartLabel(minutes: number): DayPartLabel {
  const bucket = RITUAL_TIME_BUCKETS.find((b) => b.max !== undefined && minutes < b.max);
  return (bucket?.label as DayPartLabel | undefined) ?? "Evening";
}

export type WallpaperRow<T> =
  | { kind: "group"; label: DayPartLabel; top: number; height: number }
  | { kind: "item"; item: T; top: number; height: number }
  | { kind: "more"; count: number; top: number; height: number }
  | { kind: "empty"; top: number; height: number };

export interface WallpaperLayout<T> {
  /** One iPhone point at the export's size (the design is drawn 390pt wide). */
  u: number;
  cardX: number;
  cardW: number;
  cardTop: number;
  cardH: number;
  radius: number;
  pad: number;
  /** The date line at the top of the card, when there is one. */
  header: { top: number; height: number } | null;
  rows: WallpaperRow<T>[];
  itemFontPx: number;
  groupFontPx: number;
  headerFontPx: number;
  iconPx: number;
  /** Centre line of the small wordmark under the card. */
  wordmarkY: number;
}

/** The free band of a lock screen, as fractions of its height. */
const BAND_TOP = 0.34;
const BAND_BOTTOM = 0.86;

export function layoutWallpaper<T extends { minutes: number }>(
  W: number,
  H: number,
  items: readonly T[],
  { header }: { header: boolean },
): WallpaperLayout<T> {
  const u = W / 390;
  const pad = 22 * u;
  const headerH = header ? 30 * u : 0;
  const itemH = 36 * u;
  const groupH = 26 * u;
  const groupGap = 8 * u;
  const moreH = 32 * u;
  const cardX = 22 * u;
  const cardTop = H * BAND_TOP;
  const rowsTop = cardTop + pad + headerH;
  const available = H * BAND_BOTTOM - pad - rowsTop;

  // Lays out the first `shown` items, plus "+N more" when that's not all.
  const build = (shown: number): { rows: WallpaperRow<T>[]; height: number } => {
    const rows: WallpaperRow<T>[] = [];
    let y = 0;
    let part: DayPartLabel | null = null;
    for (const item of items.slice(0, shown)) {
      const p = dayPartLabel(item.minutes);
      if (p !== part) {
        if (part !== null) y += groupGap;
        rows.push({ kind: "group", label: p, top: rowsTop + y, height: groupH });
        y += groupH;
        part = p;
      }
      rows.push({ kind: "item", item, top: rowsTop + y, height: itemH });
      y += itemH;
    }
    if (shown < items.length) {
      rows.push({ kind: "more", count: items.length - shown, top: rowsTop + y, height: moreH });
      y += moreH;
    }
    return { rows, height: y };
  };

  let laid: { rows: WallpaperRow<T>[]; height: number };
  if (items.length === 0) {
    laid = { rows: [{ kind: "empty", top: rowsTop, height: itemH }], height: itemH };
  } else {
    let shown = items.length;
    laid = build(shown);
    while (shown > 1 && laid.height > available) laid = build(--shown);
  }

  const cardH = pad * 2 + headerH + laid.height;
  return {
    u,
    cardX,
    cardW: W - cardX * 2,
    cardTop,
    cardH,
    radius: 26 * u,
    pad,
    header: header ? { top: cardTop + pad, height: headerH } : null,
    rows: laid.rows,
    itemFontPx: Math.round(17 * u),
    groupFontPx: Math.round(13 * u),
    headerFontPx: Math.round(13 * u),
    iconPx: 20 * u,
    wordmarkY: Math.min(cardTop + cardH + 24 * u, H - 22 * u),
  };
}
