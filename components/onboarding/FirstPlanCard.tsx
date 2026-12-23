"use client";

/**
 * The first thing a new user sees: one question. The answer becomes a plan
 * with work in it and one step for today (lib/firstPlan.ts). Used by the
 * desktop Overview and the phone shell; the iPhone app has its own twin.
 */

import { useEffect, useRef, useState } from "react";
import {
  FIRST_PLAN_STARTERS,
  firstPlanEndISO,
  STARTER_DEFAULT_TASKS,
  TIMES_OF_DAY,
  startFirstPlan,
  starterFor,
  starterTaskWhen,
  starterTasks,
  type FirstPlanStarter,
  type TimeOfDay,
} from "@/lib/firstPlan";
import type { Schedule } from "@/lib/useScheduleDB";
import { formatDateShort } from "@/lib/dateUtils";
import { haptic } from "@/lib/haptics";
import Button from "@/components/ui/Button";
import { ChoiceChip, FieldError } from "@/components/ui/FormChips";
import Input from "@/components/ui/Input";
import Toggle from "@/components/ui/Toggle";

interface FirstPlanCardProps {
  onStart: (updater: (prev: Schedule) => Schedule) => void;
  /** "Run a 5K" asks its own questions and dates every run. */
  onRun5k: () => void;
  onDismiss: () => void;
}

export default function FirstPlanCard({ onStart, onRun5k, onDismiss }: FirstPlanCardProps) {
  const [title, setTitle] = useState("");
  const [asked, setAsked] = useState(true);
  const [starter, setStarter] = useState<FirstPlanStarter | null>(null);
  const [firstStep, setFirstStep] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set(STARTER_DEFAULT_TASKS));
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>("morning");
  const [everyDay, setEveryDay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stepRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const moved = useRef(false);

  // The question is replaced in place, so focus has to follow it.
  useEffect(() => {
    if (moved.current) (asked ? titleRef : stepRef).current?.focus();
  }, [asked]);

  function choose(name: string, match: FirstPlanStarter | null) {
    haptic("light");
    moved.current = true;
    setTitle(name);
    setStarter(match);
    setFirstStep(match?.firstStep ?? "");
    setPicked(new Set(STARTER_DEFAULT_TASKS));
    if (match) setTimeOfDay(match.timeOfDay);
    setEveryDay(false);
    setError(null);
    setAsked(false);
  }

  function submitTitle() {
    const name = title.trim();
    if (!name) return setError("Type what you want to get done, or pick one below.");
    choose(name, starterFor(name));
  }

  function submitPlan() {
    if (!firstStep.trim()) return setError("Write one small thing you can do today.");
    haptic("medium");
    onStart(
      startFirstPlan({
        title,
        firstStep,
        starterId: starter?.id ?? null,
        taskIndexes: [...picked],
        timeOfDay,
        everyDay: !starter && everyDay,
      }),
    );
  }

  const heading = "text-[22px] font-extrabold leading-[1.15] tracking-[-0.02em] text-neutral-950 [text-wrap:balance] [overflow-wrap:anywhere] dark:text-white sm:text-[24px]";
  const label = "mb-2 block text-[14px] font-semibold text-neutral-700 dark:text-neutral-300";

  return (
    <section
      data-testid="first-plan"
      aria-labelledby="first-plan-title"
      className="w-full max-w-[640px] rounded-2xl border border-emerald-600/15 bg-emerald-50/70 p-5 dark:border-emerald-400/15 dark:bg-emerald-400/[0.06] sm:p-6"
    >
      {asked ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); submitTitle(); }}>
          <h2 id="first-plan-title" className={heading}>What do you want to get done?</h2>
          <p className="mt-1.5 text-[14px] font-medium text-neutral-600 dark:text-neutral-400">
            Name one thing. It becomes a plan, with something to do today.
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <Input
                ref={titleRef}
                aria-label="What you want to get done"
                placeholder="Get fit, learn Spanish, write a book"
                value={title}
                maxLength={80}
                enterKeyHint="next"
                autoComplete="off"
                onChange={(e) => { setTitle(e.target.value); setError(null); }}
              />
              {error && <FieldError>{error}</FieldError>}
            </div>
            <Button type="submit" className="h-11 shrink-0">Continue</Button>
          </div>

          <p className="mb-2 mt-5 text-[13px] font-semibold text-neutral-600 dark:text-neutral-400">Or start with one of these</p>
          <div className="flex flex-wrap gap-2">
            {FIRST_PLAN_STARTERS.map((s) => (
              <ChoiceChip key={s.id} active={false} label={s.label} onClick={() => choose(s.label, s)} />
            ))}
            <ChoiceChip active={false} label="Run a 5K" onClick={() => { haptic("light"); onRun5k(); }} />
          </div>
          <Button variant="ghost" size="md" onClick={() => { haptic("light"); onDismiss(); }} className="-ml-4 mt-3 min-h-11">
            I&apos;ll do this later
          </Button>
        </form>
      ) : (
        <form noValidate onSubmit={(e) => { e.preventDefault(); submitPlan(); }}>
          <h2 id="first-plan-title" className={heading}>{title}</h2>
          <div className="mt-4">
            <label htmlFor="first-plan-step" className={label}>One small step for today</label>
            <Input
              ref={stepRef}
              id="first-plan-step"
              placeholder="Something quick to start with"
              value={firstStep}
              maxLength={120}
              enterKeyHint="done"
              autoComplete="off"
              onChange={(e) => { setFirstStep(e.target.value); setError(null); }}
            />
            {error && <FieldError>{error}</FieldError>}
          </div>

          {starter ? (
            <fieldset className="mt-5">
              <legend className={label}>Then, from tomorrow</legend>
              <div role="group" aria-label="Time of day" className="mb-3 flex flex-wrap gap-2">
                {TIMES_OF_DAY.map((t) => (
                  <ChoiceChip key={t.id} active={timeOfDay === t.id} label={t.label} onClick={() => { haptic("light"); setTimeOfDay(t.id); }} />
                ))}
              </div>
              <div className="divide-y divide-neutral-200/80 rounded-xl bg-white/90 px-4 dark:divide-white/[0.07] dark:bg-white/[0.05]">
                {starterTasks(starter, timeOfDay).map((task, i) => (
                  <label key={task.title} className="flex min-h-[56px] cursor-pointer items-center gap-3 py-2">
                    <input
                      type="checkbox"
                      checked={picked.has(i)}
                      onChange={() => {
                        haptic("light");
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if (!next.delete(i)) next.add(i);
                          return next;
                        });
                      }}
                      className="h-5 w-5 shrink-0 accent-[#00A63E]"
                    />
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold text-neutral-950 dark:text-white">{task.title}</span>
                      <span className="block text-[13px] tabular-nums text-neutral-600 dark:text-neutral-400">{starterTaskWhen(task)}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <div className="mt-4 flex min-h-11 items-center justify-between gap-3">
              <span className="text-[15px] font-semibold text-neutral-800 dark:text-neutral-200">Do this every day</span>
              <Toggle on={everyDay} onChange={setEveryDay} label="Do this every day" />
            </div>
          )}

          <p className="mt-4 text-[13px] text-neutral-600 dark:text-neutral-400">
            Runs until {formatDateShort(firstPlanEndISO(starter))}. You can change any of this later.
          </p>
          <div className="mt-4 flex items-center gap-2">
            <Button type="submit" className="h-11 flex-1 sm:flex-none">Start plan</Button>
            <Button variant="ghost" onClick={() => { haptic("light"); setError(null); setAsked(true); }} className="h-11">Back</Button>
          </div>
        </form>
      )}
    </section>
  );
}
