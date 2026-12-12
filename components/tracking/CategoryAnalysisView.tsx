"use client";

import { useMemo, useState } from "react";
import { IconChevronLeft, IconTrophy } from "@tabler/icons-react";
import type { Schedule } from "@/lib/useScheduleDB";
import {
  buildCategoryAnalysis,
  formatDelta,
  formatMinutes,
  weekLabel,
  type AnalysisKind,
  type AnalysisStat,
  type AnalysisWeek,
} from "@/lib/categoryAnalysis";
import { formatDistance, formatPace } from "@/lib/sessions";
import { categoryHex, accentStyles } from "@/lib/colorSystem";
import { formatDateShort } from "@/lib/dateUtils";
import { iconGlyph } from "@/components/SectionIcons";
import { CARD } from "@/components/ui/surfaces";
import SegmentedControl from "@/components/ui/SegmentedControl";
import WeeklyBars from "@/components/tracking/WeeklyBars";

const KIND_LABEL: Record<AnalysisKind, string> = { strength: "Weights", cardio: "Cardio", general: "Consistency" };

const WEEKDAYS: Record<string, string> = {
  monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun",
};

function Stat({ stat, points }: { stat: AnalysisStat; points: boolean }) {
  const delta = formatDelta(stat.delta, points);
  const up = (stat.delta ?? 0) > 0;
  return (
    <div className="min-w-0 px-3 py-2.5">
      <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400">{stat.label}</dt>
      <dd className="mt-0.5 truncate text-[20px] font-extrabold tabular-nums text-neutral-950 dark:text-white">{stat.value}</dd>
      {delta && (
        <dd className={`text-[12px] font-bold tabular-nums ${up ? "text-green-700 dark:text-green-400" : "text-neutral-500 dark:text-neutral-400"}`}>
          {delta} <span className="font-medium">vs before</span>
        </dd>
      )}
    </div>
  );
}

/** Done vs missed per week, as a split bar — the consistency every kind shares. */
function ConsistencyStrip({ weeks }: { weeks: readonly AnalysisWeek[] }) {
  const total = weeks.reduce((n, w) => n + w.done + w.missed, 0);
  if (total === 0) return null;
  return (
    <section aria-labelledby="analysis-consistency" className={`${CARD} px-4 py-3`}>
      <h2 id="analysis-consistency" className="text-[15px] font-extrabold text-neutral-950 dark:text-white">Showed up</h2>
      <ul className="mt-2 flex flex-col gap-1.5">
        {weeks.map((w, i) => {
          const resolved = w.done + w.missed;
          const last = i === weeks.length - 1;
          return (
            <li key={w.weekStart} className="flex items-center gap-3 text-[12px]">
              <span className="w-14 shrink-0 font-semibold text-neutral-500 dark:text-neutral-400">{last ? "This wk" : weekLabel(w.weekStart)}</span>
              <span className="flex h-2 flex-1 overflow-hidden rounded-full bg-neutral-100 dark:bg-white/[0.06]" aria-hidden>
                {resolved > 0 && (
                  <>
                    <span className="h-full bg-green-600 dark:bg-green-500" style={{ width: `${(w.done / resolved) * 100}%` }} />
                    <span className="h-full bg-rose-400/70 dark:bg-rose-400/60" style={{ width: `${(w.missed / resolved) * 100}%` }} />
                  </>
                )}
              </span>
              <span className="w-16 shrink-0 text-right font-bold tabular-nums text-neutral-700 dark:text-neutral-300">
                {resolved ? `${w.done}/${resolved}` : "–"}
                <span className="sr-only"> done</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function CategoryAnalysisView({
  schedule,
  categoryId,
  onBack,
}: {
  schedule: Schedule;
  categoryId: string;
  onBack: () => void;
}) {
  const [weeks, setWeeks] = useState<"4" | "12">("4");
  const analysis = useMemo(
    () => buildCategoryAnalysis({ schedule, categoryId, weeks: Number(weeks) }),
    [schedule, categoryId, weeks],
  );
  if (!analysis) return null;
  const { category, kind } = analysis;
  const Icon = iconGlyph(category.icon);
  const accent = accentStyles(category.color);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to all categories"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-neutral-200 bg-white transition-transform active:scale-95 dark:border-white/[0.10] dark:bg-neutral-900"
        >
          <IconChevronLeft size={20} strokeWidth={2} className="text-neutral-950 dark:text-white" />
        </button>
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${accent.tint} ${accent.icon}`}>
          <Icon size={19} strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[20px] font-extrabold text-neutral-950 dark:text-white">{category.title}</h1>
          <p className="text-[12px] font-semibold text-neutral-500 dark:text-neutral-400">{KIND_LABEL[kind]}</p>
        </div>
        <SegmentedControl
          ariaLabel="Period"
          options={[{ value: "4", label: "4 weeks" }, { value: "12", label: "12 weeks" }]}
          value={weeks}
          onChange={setWeeks}
          className="w-full sm:w-auto"
        />
      </div>

      {analysis.empty ? (
        <div className={`${CARD} px-4 py-8 text-center`}>
          <p className="text-[15px] font-extrabold text-neutral-950 dark:text-white">Nothing logged yet</p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-neutral-500 dark:text-neutral-400">
            {kind === "strength"
              ? "Log sets in focus mode and your volume, lifts and records build up here."
              : kind === "cardio"
                ? "Log a run or mark sessions done and distance, time and pace show up here."
                : "Mark these tasks done or missed and how often you follow through shows up here."}
          </p>
        </div>
      ) : (
        <>
          <dl className={`grid grid-cols-2 divide-neutral-200/80 rounded-2xl bg-neutral-100/70 dark:bg-white/[0.05] lg:grid-cols-4`}>
            {analysis.stats.map((stat) => (
              <Stat key={stat.label} stat={stat} points={stat.label === "Done rate"} />
            ))}
          </dl>

          <section aria-labelledby="analysis-chart" className={`${CARD} px-4 pb-3 pt-3`}>
            <h2 id="analysis-chart" className="mb-2 text-[15px] font-extrabold text-neutral-950 dark:text-white">
              {analysis.chart.label} per week
            </h2>
            <WeeklyBars weeks={analysis.weekly} color={categoryHex(category.color)} unit={analysis.chart.unit} label={analysis.chart.label} />
          </section>

          {kind === "strength" && analysis.exercises.length > 0 && (
            <section aria-labelledby="analysis-list" className={`${CARD} px-4 py-3`}>
              <h2 id="analysis-list" className="text-[15px] font-extrabold text-neutral-950 dark:text-white">Lifts</h2>
              <ul className="mt-1 divide-y divide-neutral-100 dark:divide-white/[0.06]">
                {analysis.exercises.map((e) => {
                  const diff = Math.round((e.latest - e.start) * 10) / 10;
                  return (
                    <li key={`${e.taskId}~${e.subtaskId}`} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 truncate text-[14px] font-bold text-neutral-900 dark:text-white">
                          <span className="truncate">{e.name}</span>
                          {e.records > 0 && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
                              <IconTrophy size={12} strokeWidth={2.25} aria-hidden />
                              {e.records > 1 ? `${e.records} PRs` : "PR"}
                              <span className="sr-only"> (personal record)</span>
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
                          {e.taskTitle} · {e.series.length} {e.series.length === 1 ? "session" : "sessions"} · best {e.best} {e.unit}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[15px] font-extrabold tabular-nums text-neutral-950 dark:text-white">{e.latest} {e.unit}</p>
                        {e.series.length > 1 && (
                          <p className={`text-[12px] font-bold tabular-nums ${diff > 0 ? "text-green-700 dark:text-green-400" : "text-neutral-500 dark:text-neutral-400"}`}>
                            {diff > 0 ? `+${diff}` : diff < 0 ? `−${Math.abs(diff)}` : "±0"} {e.unit}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {kind === "cardio" && analysis.cardio.length > 0 && (
            <section aria-labelledby="analysis-list" className={`${CARD} px-4 py-3`}>
              <h2 id="analysis-list" className="text-[15px] font-extrabold text-neutral-950 dark:text-white">Sessions</h2>
              <ul className="mt-1 divide-y divide-neutral-100 dark:divide-white/[0.06]">
                {analysis.cardio.slice(0, 12).map((e, i) => (
                  <li key={`${e.dateISO}-${i}`} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-bold text-neutral-900 dark:text-white">{e.title}</p>
                      <p className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400">{formatDateShort(e.dateISO)}</p>
                    </div>
                    <p className="shrink-0 text-right text-[13px] font-bold tabular-nums text-neutral-800 dark:text-neutral-200">
                      {[
                        e.distanceM ? formatDistance(e.distanceM) : null,
                        e.durationSec ? formatMinutes(e.durationSec / 60) : null,
                        e.paceSecPerKm ? formatPace(e.paceSecPerKm) : null,
                      ].filter(Boolean).join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {kind === "general" && analysis.tasks.length > 0 && (
            <section aria-labelledby="analysis-list" className={`${CARD} px-4 py-3`}>
              <h2 id="analysis-list" className="text-[15px] font-extrabold text-neutral-950 dark:text-white">Tasks</h2>
              <ul className="mt-1 divide-y divide-neutral-100 dark:divide-white/[0.06]">
                {analysis.tasks.map((t) => (
                  <li key={t.taskId} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-bold text-neutral-900 dark:text-white">{t.title}</p>
                      <p className="truncate text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
                        {t.currentRun > 1 ? `${t.currentRun} in a row` : t.resolved ? "Run starts next time" : "Nothing marked yet"}
                        {t.bestWeekday ? ` · Best on ${WEEKDAYS[t.bestWeekday]}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[15px] font-extrabold tabular-nums text-neutral-950 dark:text-white">
                        {t.rate != null ? `${Math.round(t.rate * 100)}%` : "–"}
                      </p>
                      <p className="text-[12px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">{t.completed}/{t.resolved} done</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <ConsistencyStrip weeks={analysis.weekly} />
        </>
      )}
    </div>
  );
}
