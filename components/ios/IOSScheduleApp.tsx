"use client";

import { splitAllDay } from "@/lib/allDayItems";
import { dayTitle } from "@/lib/leadSentence";
import { dismissSplash } from "@/lib/splash";
import { dayKeyOfISO } from "@/lib/scheduleConstants";
import { useFinanceLogging } from "@/lib/useFinanceLogging";
import { useCombineDuplicates } from "@/lib/useCombineDuplicates";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCalendar,
  IconChevronLeft,
  IconChevronRight,
  IconCheck,
  IconClockHour3,
  IconEdit,
  IconMenu2,
  IconNotes,
  IconPhoto,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconSettings,
  IconTargetArrow,
  IconTemplate,
  IconTrash,
} from "@tabler/icons-react";
import { placeForNewTask, saveTask, type TaskSave } from "@/lib/taskPlace";
import type { MilestoneSaveData } from "@/components/plan/MilestoneSheet";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import type { CategoryDraft } from "@/components/category/CategorySheet";
import { setCategorySubtaskFields } from "@/lib/subtaskLine";
import type { SubtaskFieldKey } from "@planr/core/lib/scheduleTypes";
import IOSBottomNav from "@/components/ios/IOSBottomNav";
import IOSMenu, { type MenuDestination } from "@/components/ios/IOSMenu";
import PlanrWordmark from "@/components/ios/PlanrWordmark";
import AnytimeList from "@/components/timeline/AnytimeList";
import IOSTimelineRow from "@/components/ios/IOSTimelineRow";
import IOSMergedTimelineRow from "@/components/ios/IOSMergedTimelineRow";
import { useNowMinutes } from "@/lib/timeline/useNowMinutes";
import SignInPrompt from "@/components/auth/SignInPrompt";
import TodayTaskList from "@/components/today/TodayTaskList";
import VacationBanner from "@/components/vacation/VacationBanner";
import { endVacationEarly, trackingScope, vacationOn } from "@/lib/vacation";
import DayActionsSheet from "@/components/DayActionsSheet";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import {
  DAYS,
  DAY_FULL_LABELS,
  type DayKey,
  type MetricEntry,
  type Milestone,
  type Note,
  type Plan,
  type PlanCoachMessage,
  type ProgressTracker,
  type Ritual,
  type RunPlanInputs,
  type Schedule,
  type Session,
  type Task,
  type TaskTypeValue,
  type TrackerCadence,
  resetStaleCompletions,
} from "@/lib/useScheduleDB";
import { markActivated } from "@/lib/activation";
import EmptyState from "@/components/ui/EmptyState";
import { useScheduleDB } from "@/lib/useScheduleDB";
import { ensureCategoryIn } from "@/lib/taskCategories";
import { taskIdentity, categoriesById } from "@/lib/taskIdentity";
import { constrainTaskToPlanWindow } from "@/lib/planTaskWindow";
import { useReminders } from "@/lib/useReminders";
import { bootLog, isIOSSafeMode, isStandalonePWA } from "@/lib/iosSafeMode";
import { todayISO, localISODate, addDaysToISO, formatDayNoteLabel } from "@/lib/dateUtils";
import { recentEntries, type TrackingPage } from "@/lib/trackerDisplay";
import { quickAmountsForUnit } from "@/lib/quickAmounts";
import { valueForDate } from "@/lib/metricEntries";
import {
  applyTaskDelete,
  addTimesToTask,
  createTaskDeleteSnapshot,
  getSlots,
  removeTaskSlot,
  deleteTimeOptions,
  uid,
  swapDays,
  duplicateDay,
  clearDay,
  summarizeDayClear,
  setTaskException,
  clearTaskException,
  addSubtaskToTasks,
  type TaskRemovalScope,
} from "@/lib/taskMutations";
import { mergeTasks, unmergeTask, findMergePairs } from "@/lib/taskMerge";
import { completionForDate, getTaskCheckableItems, getTaskSubtaskSummary, isTaskCompleted, isTrackedTask, snoozeTaskLater } from "@/lib/taskCompletion";
import { diffException, occurrenceNote, resolveOccurrence } from "@/lib/taskOccurrence";
import { validateDatedTasks } from "@/lib/scheduleRules";
import { resolveTimes as resolveParsedTimes } from "@/lib/scheduleParser";
import { recallPlace, rememberPlace } from "@/lib/shellPlace";
import { applyTemplate } from "@/lib/templates";
import type { Template } from "@/lib/templates";
import { cascadeMilestoneDates, moveMilestone, normalizeMilestoneTimeline } from "@/lib/roadmapDates";
import {
  addRoutine,
  deleteRoutineTask,
  logRoutineAmount,
  loggedOn,
  markRoutineDone,
  removeRoutineLog,
  routineTitles,
  routinesOf,
  taskHistory,
  toggleRoutineDay,
  toggleRoutineStep,
  undoLastRoutineLog,
  unmarkRoutineDone,
  updateRoutine,
} from "@/lib/routines";
import { deleteGoal } from "@/lib/goalMutations";
import { addTracker, deleteTrackerNote, deleteTrackers, updateTracker } from "@/lib/trackerMutations";
import { isPlanRunning, togglePlanPaused } from "@/lib/planLifecycle";
import { deletePlan, keptRoutineDeletionCopy } from "@/lib/planDeletion";
import { planForNoteTask } from "@/lib/planTasks";
import { selectDayTasks } from "@/lib/dayTasks";
import { listedPlans } from "@/lib/goalTarget";
import { catchUpDoneLine, moveMissedToToday, selectCatchUp } from "@planr/core/lib/catchUp";
import { dismissAllAttention, dismissibleCount, dismissAttentionKey } from "@/lib/attentionDismissal";
import { applyAdaptation } from "@/lib/milestoneAdaptation";
import { calculateMilestoneState, type MilestoneState } from "@/lib/milestoneHealth";
import type { MilestoneLinkKind } from "@/lib/milestoneLinks";
import AdaptMilestoneSheet from "@/components/plan/AdaptMilestoneSheet";
import { formatDisplayTime, inputToDisplayTime, minutesToInputTime, parseTimeToMinutes, toScheduleDayMinutes } from "@/lib/timeUtils";
import { ritualScheduledOnDate } from "@/lib/consistency/calculateRitualStreak";
import { completedRitualIdsOn } from "@/lib/consistency/ritualDayStatus";
import { useAIEnabled } from "@/lib/ai/useAIEnabled";
import { overviewGreeting } from "@/lib/overview";
import { selectNeedsAttention, type MissedTask } from "@/lib/needsAttention";
import IOSOverview from "@/components/ios/IOSOverview";
import { toggleTaskOn, toggleSubtaskOn, toggleSlotOn, markMissedOn, finishTaskAfter } from "@/lib/taskActions";
import { doneSubtaskIds, stepsLeft } from "@/lib/subtaskMode";
import { daysBetween } from "@/lib/dateUtils";
import MissedTaskSheet from "@/components/MissedTaskSheet";
import QuickRetimeSheet, { type QuickRetimeTarget } from "@/components/QuickRetimeSheet";
import { rescheduleMissedTaskOnce, markMissedDone, acknowledgeMiss } from "@/lib/missedRecovery";
import { haptic } from "@/lib/haptics";
import CheckDraw from "@/components/ui/CheckDraw";
import type { CreateTaskFromNoteInput } from "@/components/notes/NotesView";
import { useCoachTour } from "@/lib/onboarding/useCoachTour";
import { TOUR_STEPS, type TourId } from "@/lib/onboarding/tours";
import { setMilestoneLink } from "@/lib/milestoneAutoLinks";
import { useMilestoneAutoComplete } from "@/lib/useMilestoneAutoComplete";
import { upsertSetLog } from "@/lib/setLogs";
import { useFocusSession } from "@/lib/useFocusSession";
import { focusedSecondsOn } from "@/lib/focusLogs";
import { decideProgression, pendingProgressionsForTask } from "@/lib/subtaskProgression";
import FocusHost, { focusItems, runningFocusTitle } from "@/components/focus/FocusHost";
import { FocusResumeDock } from "@/components/focus/FocusResumeBar";
import SessionRow from "@/components/session/SessionRow";
import SessionDetailSheet from "@/components/session/SessionDetailSheet";
import LogRunSheet from "@/components/session/LogRunSheet";
import RunPlanSetupSheet from "@/components/session/RunPlanSetupSheet";
import {
  actualFor,
  logSessionRun,
  markSessionDone,
  moveSession,
  sessionState,
  sessionsForDate,
  skipSession,
  undoSessionDone,
} from "@/lib/sessions";
import { createRunPlan, updateRunInputs } from "@/lib/runPlan";
import { decideAdjustment, evaluateFinishedWeeks } from "@/lib/runAdjustments";

const IOSMotionBoundary = dynamic(() => import("@/components/ios/IOSMotionBoundary"), { ssr: false });
const TaskSheet = dynamic(() => import("@/components/task/TaskSheet").then((m) => ({ default: m.TaskSheet })), { ssr: false });
const AddPlanSheet = dynamic(() => import("@/components/plan/AddPlanSheet"), { ssr: false });
const EditPlanSheet = dynamic(() => import("@/components/plan/EditPlanSheet"), { ssr: false });
const PlanDetailView = dynamic(() => import("@/components/plan/PlanDetailView"), { ssr: false });
import { addRoutineToGoal, routineTaskId } from "@/lib/goalGroups";
import GoalsList from "@/components/goal/GoalsList";
import GoalDetailView from "@/components/goal/GoalDetailView";
import GoalFormSheet from "@/components/goal/GoalFormSheet";
const RitualView = dynamic(() => import("@/components/activity/RitualView"), { ssr: false });
const TrackingView = dynamic(() => import("@/components/tracking/TrackingView"), { ssr: false });
const SettingsView = dynamic(() => import("@/components/SettingsView").then((m) => ({ default: m.SettingsView })), { ssr: false });
const AIView = dynamic(() => import("@/components/AIView").then((m) => ({ default: m.AIView })), { ssr: false });
// Off the boot path: the weekly read is analysis-heavy and not needed to paint.
const DayWallpaperSheet = dynamic(() => import("@/components/DayWallpaperSheet"), { ssr: false });
const TemplatesSheet = dynamic(() => import("@/components/TemplatesSheet").then((m) => ({ default: m.TemplatesSheet })), { ssr: false });
const NotesView = dynamic(() => import("@/components/notes/NotesView"), { ssr: false });
const TaskDetailView = dynamic(() => import("@/components/activity/TaskDetailView"), { ssr: false });
const AddEntryModal = dynamic(() => import("@/components/AddEntryModal"), { ssr: false });
const RoutineDetailView = dynamic(() => import("@/components/activity/RoutineDetailView"), { ssr: false });
const RitualSheet = dynamic(() => import("@/components/activity/RitualSheet").then((m) => ({ default: m.RitualSheet })), { ssr: false });
const CoachMarks = dynamic(() => import("@/components/onboarding/CoachMarks"), { ssr: false });

const JS_DAYS: DayKey[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

type ConfirmState = {
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  /** Narrower choices, least destructive first, shown above Cancel/Confirm. */
  options?: Array<{ label: string; onSelect: () => void }>;
};

type TaskDeleteRequest = {
  taskId: string;
  sourceDay: DayKey;
};

function getWeekDates(offset: number): Array<{ day: DayKey; date: Date }> {
  const today = new Date();
  const dow = today.getDay();
  const daysToMon = dow === 0 ? 6 : dow - 1;
  const monday = new Date(today);
  monday.setDate(today.getDate() - daysToMon + offset * 7);
  monday.setHours(0, 0, 0, 0);
  return DAYS.map((day, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return { day, date: d };
  });
}



function quickTaskTimeRange(now = new Date()): { startTime: string; endTime: string } {
  const current = now.getHours() * 60 + now.getMinutes();
  const start = Math.min(23 * 60 + 30, Math.ceil(current / 15) * 15);
  return {
    startTime: inputToDisplayTime(minutesToInputTime(start)),
    endTime: inputToDisplayTime(minutesToInputTime(start + 15)),
  };
}

const GLASS_ICON = "text-neutral-800 dark:text-neutral-100";

type HeaderAction = {
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  label: string;
  onClick: () => void;
  destructive?: boolean;
  /** `data-tour` id, when a coach-mark step points at this action. */
  tour?: string;
};

/**
 * A page's own title row, inside the scrolling content: the title, a small
 * count under it, and the page's actions on one glass capsule (edit, add).
 * The three main tabs put their actions here rather than in the header,
 * which only carries the wordmark and the menu.
 */
function PageHeading({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: HeaderAction[] }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="truncate text-[24px] font-bold leading-tight tracking-[-0.02em] text-neutral-950 dark:text-white">{title}</h2>
        {subtitle && <p className="mt-0.5 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">{subtitle}</p>}
      </div>
      {actions?.length ? (
        <div data-glass className="liquid-glass flex shrink-0 items-center rounded-full px-1">
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <IconButton key={action.label} label={action.label} variant="ghost" size="lg" onClick={action.onClick} data-tour={action.tour}>
                <Icon size={22} strokeWidth={2} className={GLASS_ICON} />
              </IconButton>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function IOSHeader({
  title,
  onBack,
  actions,
  brand,
  onMenu,
}: {
  title: string;
  onBack?: () => void;
  /** The three main tabs: the planr. wordmark and the menu button, no title. */
  brand?: boolean;
  onMenu?: () => void;
  actions?: HeaderAction[];
}) {
  if (brand) {
    return (
      <header data-glass data-scroll-edge className="ios-scroll-edge fixed inset-x-0 top-0 z-30 px-4 pb-2 pt-[calc(env(safe-area-inset-top)+10px)]">
        <div className="mx-auto flex h-14 max-w-[720px] items-center justify-between gap-3">
          <h1 className="sr-only">{title}</h1>
          <PlanrWordmark className="pl-1" />
          {onMenu && (
            <button
              type="button"
              onClick={onMenu}
              aria-label="Menu"
              data-glass
              className="liquid-glass flex h-14 w-14 items-center justify-center rounded-full transition-transform duration-150 active:scale-[0.94]"
            >
              <IconMenu2 size={24} strokeWidth={1.9} className={GLASS_ICON} />
            </button>
          )}
        </div>
      </header>
    );
  }
  return (
    // No bar: content scrolls up under a fade of the page color, and the
    // controls float on liquid glass — the shape of iOS's own navigation bar.
    // Dropping the full-width backdrop blur is also the cheaper option: blur
    // is only paid for on the two small capsules.
    <header data-glass data-scroll-edge className="ios-scroll-edge fixed inset-x-0 top-0 z-30 px-4 pb-2 pt-[calc(env(safe-area-inset-top)+10px)]">
      <div className="mx-auto flex h-12 max-w-[720px] items-center justify-between gap-3">
        <div className="min-w-0">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label={`Back from ${title}`}
              className="group flex min-h-[44px] items-center gap-2.5 text-left"
            >
              <span data-glass className="liquid-glass flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform duration-150 group-active:scale-[0.94]">
                <IconChevronLeft size={22} strokeWidth={2} className="text-neutral-900 dark:text-white" />
              </span>
              <h1 className="truncate text-[16px] font-semibold leading-snug text-neutral-950 dark:text-white">{title}</h1>
            </button>
          ) : (
            <h1 className="truncate text-[16px] font-semibold leading-snug text-neutral-950 dark:text-white">{title}</h1>
          )}
        </div>
        {actions?.length ? (
          // One capsule for the group, like a system toolbar.
          <div data-glass className="liquid-glass flex shrink-0 items-center rounded-full">
            {actions.map((action) => {
              const Icon = action.icon;
              return (
                <IconButton
                  key={action.label}
                  label={action.label}
                  variant={action.destructive ? "destructive" : "ghost"}
                  size="lg"
                  onClick={action.onClick}
                  data-tour={action.tour}
                >
                  {/* On glass the icons sit on a moving backdrop, so they take full ink. */}
                  <Icon size={21} strokeWidth={2} className={action.destructive ? undefined : GLASS_ICON} />
                </IconButton>
              );
            })}
          </div>
        ) : null}
      </div>
    </header>
  );
}

function ConfirmOverlay({ state, onClose }: { state: ConfirmState; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/30 px-3 pb-3">
      <div className="w-full rounded-2xl border border-neutral-200 bg-white p-5 dark:border-white/[0.10] dark:bg-neutral-900">
        <div className="mb-4 flex items-start gap-3">
          <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${state.destructive ? "bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" : "bg-neutral-100 text-neutral-500 dark:bg-white/[0.07] dark:text-neutral-300"}`}>
            <IconAlertCircle size={18} strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <p className="text-[16px] font-black text-neutral-950 dark:text-white">{state.title}</p>
            <p className="mt-1 text-[14px] font-medium leading-snug text-neutral-500 dark:text-neutral-400">{state.description}</p>
          </div>
        </div>
        {state.options?.length ? (
          <div className="mb-2 space-y-2">
            {state.options.map((option) => (
              <Button
                key={option.label}
                variant="destructiveSecondary"
                size="md"
                fullWidth
                onClick={() => {
                  option.onSelect();
                  onClose();
                }}
              >
                {option.label}
              </Button>
            ))}
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={state.destructive ? "destructive" : "primary"}
            size="md"
            onClick={() => {
              state.onConfirm();
              onClose();
            }}
          >
            {state.confirmLabel ?? "Confirm"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function IOSScheduleApp() {
  bootLog("APP_BOOT_START");
  bootLog(isIOSSafeMode() ? "IOS_SAFE_MODE_ENABLED" : "PHONE_SHELL_ENABLED");
  void isStandalonePWA();

  const { schedule, setSchedule, ready, synced, clearData, restoreData, undo } = useScheduleDB();
  // Hand over from the first-paint splash the moment the schedule is ready.
  useEffect(() => {
    if (ready) dismissSplash();
  }, [ready]);

  // The first task is the moment the app stops being empty; the install and
  // back-up prompts wait for it (lib/activation.ts).
  const hasAnyTask = DAYS.some((day) => (schedule.activities[day] ?? []).length > 0);
  useEffect(() => {
    if (ready && hasAnyTask) markActivated();
  }, [ready, hasAnyTask]);
  useReminders(schedule, ready);
  const [todayKey, setTodayKey] = useState<DayKey>(() => JS_DAYS[new Date().getDay()]);
  const [activeDay, setActiveDay] = useState<DayKey>(() => JS_DAYS[new Date().getDay()]);
  const [dayActionsOpen, setDayActionsOpen] = useState(false);
  /** The weekday awaiting a "clear day" confirmation, or null. */
  const [dayClearRequest, setDayClearRequest] = useState<DayKey | null>(null);
  const [missedSheet, setMissedSheet] = useState<MissedTask | null>(null);
  const [quickRetimeTarget, setQuickRetimeTarget] = useState<(QuickRetimeTarget & { day: DayKey; dateISO: string }) | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  // Run sessions (the 5K template): which one is open, which is being logged, and the setup sheet.
  const [sessionDetailId, setSessionDetailId] = useState<string | null>(null);
  const [logRunId, setLogRunId] = useState<string | null>(null);
  const [runSetupOpen, setRunSetupOpen] = useState(false);
  // Today tab starts as a clean execution surface; editing affordances (per-card
  // pencil, day actions, wallpaper, add-task) are revealed only in edit mode.
  const [todayEditMode, setTodayEditMode] = useState(false);
  // Drives the timeline "in progress" ring on today's list. One 30s tick for the
  // whole Today list (the desktop isolates this to a leaf layer; the mobile list
  // is small enough to re-render).
  const nowMinutes = useNowMinutes();
  const [activeTab, setActiveTab] = useState(() => {
    const tab = recallPlace()?.tab;
    return tab !== undefined && [0, 1, 2, 4, 5, 6, 8].includes(tab) ? tab : 4;
  });
  // The tracker or category open inside Tracking; leaving the tab closes it.
  const [trackingPage, setTrackingPage] = useState<TrackingPage>(null);
  useEffect(() => {
    if (activeTab !== 8) setTrackingPage(null);
  }, [activeTab]);
  const trackingPageKey = trackingPage ? `${trackingPage.kind}:${trackingPage.id}` : "";
  useEffect(() => {
    if (trackingPageKey) window.scrollTo(0, 0);
  }, [trackingPageKey]);
  const aiEnabled = useAIEnabled();
  // The three main tabs sit on the tab bar; everything else opens from the
  // header menu and its back button returns to the main tab it came from.
  const isMainTab = activeTab === 4 || activeTab === 0 || activeTab === 1;
  const [menuOpen, setMenuOpen] = useState(false);
  const lastMainTabRef = useRef(4);
  useEffect(() => {
    if (isMainTab) lastMainTabRef.current = activeTab;
  }, [activeTab, isMainTab]);

  // Settings is the only way into the AI tab, and that link is gated on the
  // same value — but the AI screen carries its own master switch, so turning
  // AI off from there would otherwise leave the user sitting on it.
  useEffect(() => {
    if (!aiEnabled && activeTab === 7) setActiveTab(5);
  }, [aiEnabled, activeTab]);

  // A short, skippable coach-mark tour per tab — mirrors the desktop shell's
  // wiring in ScheduleApp.tsx. This is the mobile shell (see
  // ScheduleAppClient.tsx's shouldUseIOSAppShell fork), a completely separate
  // component tree, so it needs its own copy of this hook-up rather than
  // inheriting the desktop one. Overview (4) and Settings (5) intentionally
  // have no entry in TOUR_STEPS — see lib/onboarding/tours.ts.
  const activeTourId: TourId | null =
    activeTab === 0 ? "today" : activeTab === 1 ? "plans" : activeTab === 2 ? "routine" : activeTab === 8 ? "tracking" : null;

  const [iosSetupDismissed, setIosSetupDismissed] = useState(() => {
    try {
      return localStorage.getItem("planr-getting-started-dismissed") === "1";
    } catch {
      return false;
    }
  });
  const dismissIosSetup = useCallback(() => {
    setIosSetupDismissed(true);
    try {
      localStorage.setItem("planr-getting-started-dismissed", "1");
    } catch {
      // storage unavailable — dismissal just won't persist
    }
  }, []);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(() => recallPlace()?.planId ?? null);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(() => recallPlace()?.goalId ?? null);
  useEffect(() => rememberPlace({ tab: activeTab, planId: selectedPlanId, goalId: selectedGoalId }), [activeTab, selectedPlanId, selectedGoalId]);
  /** The goal form: a goal to edit, or a new one (for a plan that has none, when it names one). */
  const [goalForm, setGoalForm] = useState<{ goalId?: string; forPlanId?: string } | null>(null);
  /** The goal a new plan or routine is being added to. */
  const [addPlanGoalId, setAddPlanGoalId] = useState<string | null>(null);
  const [addRoutineGoalId, setAddRoutineGoalId] = useState<string | null>(null);
  const [taskSheetOpen, setTaskSheetOpen] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [taskSheetMode, setTaskSheetMode] = useState<"create" | "edit">("create");
  const [taskSheetTask, setTaskSheetTask] = useState<Task | null>(null);
  const [taskSheetPlanId, setTaskSheetPlanId] = useState<string | null>(null);
  const [taskSheetRoutineId, setTaskSheetRoutineId] = useState<string | null>(null);
  const [taskSheetGoalId, setTaskSheetGoalId] = useState<string | null>(null);
  const [taskSheetDateISO, setTaskSheetDateISO] = useState("");
  const [taskSheetInitialPage, setTaskSheetInitialPage] = useState<"details" | undefined>(undefined);
  const [taskSheetInitialType, setTaskSheetInitialType] = useState<TaskTypeValue>("task");
  const [addingPlan, setAddingPlan] = useState(false);
  const [adaptingMilestoneId, setAdaptingMilestoneId] = useState<string | null>(null);
  // Resolved from the live schedule rather than captured at open time, so the
  // sheet reflects any edit made underneath it.
  const adaptingMilestone = adaptingMilestoneId
    ? (schedule.milestones ?? []).find((m) => m.id === adaptingMilestoneId) ?? null
    : null;
  const adaptingMilestonePlan = adaptingMilestone
    ? schedule.plans.find((p) => p.id === adaptingMilestone.planId) ?? null
    : null;

  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [ritualAddOpen, setRitualAddOpen] = useState(false);
  const [detailRitualId, setDetailRitualId] = useState<string | null>(null);
  const [editRitualId, setEditRitualId] = useState<string | null>(null);
  // Routines are bundles of tasks (model v2); the routine screens read them
  // through this view, shaped the way they were written against.
  const routineData = useMemo(
    () => routinesOf({ activities: schedule.activities, routines: schedule.routines, plans: schedule.plans }),
    [schedule.activities, schedule.routines, schedule.plans],
  );
  const routineTitleById = useMemo(() => routineTitles(schedule.routines), [schedule.routines]);
  const detailRitual = detailRitualId ? routineData.rituals.find((r) => r.id === detailRitualId) ?? null : null;
  // The routine the open routine page's task sits in, for "Add task to …".
  const detailRoutine = useMemo(() => {
    if (!detailRitualId) return null;
    const task = DAYS.flatMap((day) => schedule.activities[day] ?? []).find((t) => t.id === detailRitualId);
    return task?.routineId ? (schedule.routines ?? []).find((r) => r.id === task.routineId && !r.archived) ?? null : null;
  }, [detailRitualId, schedule.activities, schedule.routines]);
  const editingRitual = editRitualId ? routineData.rituals.find((r) => r.id === editRitualId) ?? null : null;
  const [subtasksRef, setSubtasksRef] = useState<{ id: string; day: DayKey; dateISO: string } | null>(null);
  // Focus mode: device-local, restored on load if a session from today is open.
  const focus = useFocusSession();
  /** Start focus on a task's occurrence, or go back to it when it's the one running. */
  function startFocusOn(task: Task, day: DayKey, dateISO: string) {
    focus.start({
      taskId: task.id,
      day,
      dateISO,
      stepIds: focusItems(task, plansById).map((item) => item.id),
      alreadyDone: doneSubtaskIds(task),
    });
  }
  const [entryTracker, setEntryTracker] = useState<ProgressTracker | null>(null);
  const openTracking =
    activeTab !== 8 || !trackingPage
      ? undefined
      : trackingPage.kind === "tracker"
        ? schedule.progressTrackers.find((t) => t.id === trackingPage.id)
        : schedule.categories.find((c) => c.id === trackingPage.id);
  /** Edit goes back to the tracker; a tracker or category goes back to the list. */
  const closeTrackingPage = () => setTrackingPage((p) => (p?.kind === "tracker" && p.editing ? { kind: "tracker", id: p.id } : null));
  // Quick log for a counted task tapped in the Any time list.
  const [logTask, setLogTask] = useState<{ task: Task; dateISO: string } | null>(null);
  // A tab's tour explains what's on it, so it waits until there is something
  // there: on an empty tab the empty state's own button is the guidance, and
  // the tour's full-screen layer only swallowed the first tap on it. It also
  // waits while a sheet covers the page.
  const tourTabHasContent =
    activeTab === 0
      ? DAYS.some((day) => (schedule.activities[day] ?? []).length > 0)
      : activeTab === 1
        ? listedPlans(schedule.plans).length > 0 || (schedule.goals ?? []).length > 0
        : activeTab === 2
          ? (schedule.routines ?? []).length > 0
          : activeTab === 8
            ? schedule.progressTrackers.length > 0
            : false;
  const tourPageCovered = taskSheetOpen || addingPlan || ritualAddOpen || templatesOpen || !!entryTracker || !!selectedPlanId || !!selectedGoalId || !!goalForm;
  const tour = useCoachTour(activeTourId ?? "none", {
    enabled: activeTourId !== null && tourTabHasContent && !tourPageCovered,
    delayMs: 1200,
  });
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [taskDeleteRequest, setTaskDeleteRequest] = useState<TaskDeleteRequest | null>(null);
  const [toastState, setToastState] = useState<{ message: string; actionLabel?: string; onAction?: () => void } | null>(null);
  const toast = toastState?.message ?? null;
  /**
   * Accepts a bare string so every existing caller keeps working, or a shape
   * with an action so a destructive change can offer "Undo" — which this
   * surface previously had no way to express.
   */
  // Completing a Finance task logs its amount to the chosen tracker.
  useFinanceLogging(schedule, setSchedule, ready);

  const setToast = useCallback((next: string | { message: string; actionLabel?: string; onAction?: () => void } | null) => {
    setToastState(next === null ? null : typeof next === "string" ? { message: next } : next);
  }, []);
  // A milestone whose targets are all met completes itself, with Undo.
  useMilestoneAutoComplete(schedule, setSchedule, ready, setToast);
  // One block, one task: duplicates of the same block are combined, with Undo.
  const notifyCombined = useCallback((message: string, onUndo: () => void) => {
    setToast({ message, actionLabel: "Undo", onAction: () => { onUndo(); setToast(null); } });
  }, [setToast]);
  useCombineDuplicates(schedule, setSchedule, ready && synced, notifyCombined);
  const [initialNoteId, setInitialNoteId] = useState<string | null>(null);
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;

  useEffect(() => {
    bootLog("TIMELINE_SKIPPED_ON_IOS");
  }, []);

  useEffect(() => {
    if (!ready) return;
    bootLog("DASHBOARD_READY");
    bootLog("APP_BOOT_COMPLETE");
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    // stamp: false — this is deterministic housekeeping both devices compute
    // identically from the date. Recording it as an edit would let a device
    // that was merely left open outrank one that actually did work.
    setSchedule((prev) => resetStaleCompletions(prev, todayISO()), { stamp: false });
  }, [todayKey, ready, setSchedule]);

  // A finished plan week may bring one suggestion for the next (lib/runAdjustments).
  // Returns the same schedule when there's nothing to ask, so this is free most days.
  useEffect(() => {
    if (!ready) return;
    setSchedule((prev) => evaluateFinishedWeeks(prev, todayISO(), new Date().toISOString()));
  }, [todayKey, ready, setSchedule]);

  useEffect(() => {
    const currentKey = JS_DAYS[new Date().getDay()];
    if (todayKey !== currentKey) {
      setTodayKey(currentKey);
      return;
    }
    const now = new Date();
    const msUntilMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
    const id = window.setTimeout(() => setTodayKey(JS_DAYS[new Date().getDay()]), msUntilMidnight);
    return () => window.clearTimeout(id);
  }, [todayKey]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), toastState?.actionLabel ? 5000 : 2200);
    return () => window.clearTimeout(id);
  }, [toastState, toast, setToast]);

  const plansById = useMemo(() => new Map(schedule.plans.map((plan) => [plan.id, plan])), [schedule.plans]);

  // Every milestone's success-metric tracker, keyed by tracker id, with its
  // live health/pace already computed — the Tracking tab's own view of the
  // same relationship PlanDetailView already shows, from the same
  // calculateMilestoneState call so the two surfaces never disagree.
  //
  // A tracker can be the success metric for more than one milestone along a
  // roadmap (e.g. "Beta signups" gating both an earlier and a later
  // milestone) — the still-relevant (not completed), earliest-in-roadmap one
  // wins, since that's the one someone logging today actually cares about,
  // not one further down the line. Explicit sortOrder comparison rather than
  // relying on array order, since schedule.milestones isn't guaranteed
  // sortOrder-sorted.
  const milestoneByTrackerId = useMemo(() => {
    const map = new Map<string, { milestone: Milestone; state: MilestoneState }>();
    for (const m of schedule.milestones ?? []) {
      const trackerId = m.linkedTrackers?.[0];
      if (!trackerId) continue;
      const existing = map.get(trackerId);
      if (existing) {
        const existingDone = existing.milestone.status === "completed";
        const candidateDone = m.status === "completed";
        const candidateIsBetter = existingDone
          ? !candidateDone || m.sortOrder < existing.milestone.sortOrder
          : !candidateDone && m.sortOrder < existing.milestone.sortOrder;
        if (!candidateIsBetter) continue;
      }
      const plan = plansById.get(m.planId);
      if (!plan) continue;
      map.set(trackerId, {
        milestone: m,
        state: calculateMilestoneState({
          milestone: m,
          plan,
          activities: schedule.activities,
          goals: schedule.goals,
          trackers: schedule.progressTrackers,
          metricEntries: schedule.metricEntries,
          trackingStart: trackingScope(schedule.preferences),
          milestones: schedule.milestones,
          rituals: routineData.rituals,
          ritualCompletions: routineData.ritualCompletions,
        }),
      });
    }
    return map;
  }, [schedule.milestones, plansById, schedule.activities, schedule.goals, schedule.progressTrackers, schedule.metricEntries, schedule.preferences, routineData]);

  function performDayClear() {
    if (!dayClearRequest) return;
    const label = DAY_FULL_LABELS[dayClearRequest];
    const { total } = summarizeDayClear(schedule, dayClearRequest);
    setSchedule(clearDay(dayClearRequest));
    setDayClearRequest(null);
    haptic("medium");
    // One undo entry, because clearDay is a single updater — so "Undo"
    // restores the whole day rather than the last task of it.
    setToast({
      message: `Cleared ${total} ${total === 1 ? "task" : "tasks"} from ${label}`,
      actionLabel: "Undo",
      onAction: () => { undo(); setToast(null); haptic("light"); },
    });
  }

  /**
   * One-tap increment from the Tracking page. An increment is just another
   * entry on today's date — multiple entries per (tracker, date) are already
   * legal, which is why `sumEntriesForDate` exists — so no new storage shape.
   */
  const handleLogTrackerAmount = useCallback((trackerId: string, planId: string, value: number) => {
    setSchedule((prev) => ({
      ...prev,
      metricEntries: [...prev.metricEntries, { id: uid(), planId, trackerId, value, date: todayISO() }],
    }));
  }, [setSchedule]);

  const handleDeleteEntry = useCallback((entryId: string) => {
    setSchedule((prev) => ({
      ...prev,
      metricEntries: prev.metricEntries.filter((entry) => entry.id !== entryId),
    }));
  }, [setSchedule]);
  /** Persist a category created from inside the task sheet; returns its id. */
  const handleCreateCategory = useCallback((draft: CategoryDraft) => {
    const id = `cat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    setSchedule((prev) => ({ ...prev, categories: [...prev.categories, { id, ...draft }] }));
    return id;
  }, [setSchedule]);

  const handleSetCategorySubtaskFields = useCallback((id: string, fields: SubtaskFieldKey[] | undefined) => {
    setSchedule((prev) => ({ ...prev, categories: setCategorySubtaskFields(prev.categories, id, fields) }));
  }, [setSchedule]);

  const categoryMap = useMemo(() => categoriesById(schedule.categories), [schedule.categories]);

  const taskEffectiveItemCount = useCallback(
    (task: Task) => {
      const linkedPlan = task.planId ? plansById.get(task.planId) ?? null : null;
      return getTaskSubtaskSummary(task, linkedPlan).totalCount;
    },
    [plansById]
  );
  const weekDates = useMemo(() => getWeekDates(weekOffset), [weekOffset, todayKey]);
  const weekLabel = weekDates[2].date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const activeDateISO = useMemo(() => {
    const found = weekDates.find((item) => item.day === activeDay);
    return found ? localISODate(found.date) : todayISO();
  }, [activeDay, weekDates]);
  const activeVacation = vacationOn(schedule.preferences?.vacations, activeDateISO);

  const dayTasksView = useMemo(
    () => selectDayTasks(schedule, activeDateISO, activeDay, todayISO()),
    [schedule, activeDateISO, activeDay, todayKey] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const visiblePlans = listedPlans(schedule.plans);
  // A plan converted to a routine has no page, so it can't be the open one.
  const selectedPlan = visiblePlans.find((p) => p.id === selectedPlanId) ?? null;
  const selectedGoal = (schedule.goals ?? []).find((g) => g.id === selectedGoalId) ?? null;
  const taskSheetActiveDays = useMemo(() => {
    if (taskSheetMode !== "edit" || !taskSheetTask) return [activeDay];
    const days = DAYS.filter((day) => schedule.activities[day].some((task) => task.id === taskSheetTask.id));
    return days.length > 0 ? days : [activeDay];
  }, [activeDay, schedule.activities, taskSheetMode, taskSheetTask]);
  const subtasksTask = useMemo(() => {
    if (!subtasksRef) return null;
    const task = schedule.activities[subtasksRef.day]?.find((item) => item.id === subtasksRef.id) ?? null;
    if (!task) return null;
    const resolved = resolveOccurrence(task, subtasksRef.dateISO);
    return subtasksRef.dateISO === todayISO() ? resolved : { ...resolved, ...completionForDate(task, subtasksRef.dateISO) };
  }, [schedule.activities, subtasksRef]);
  const taskDeleteDetails = useMemo(() => {
    if (!taskDeleteRequest) return null;
    const activeDays = DAYS.filter((day) => schedule.activities[day].some((task) => task.id === taskDeleteRequest.taskId));
    const sourceDay = activeDays.includes(taskDeleteRequest.sourceDay) ? taskDeleteRequest.sourceDay : activeDays[0] ?? taskDeleteRequest.sourceDay;
    const task = schedule.activities[sourceDay]?.find((item) => item.id === taskDeleteRequest.taskId) ?? null;
    if (!task) return null;
    return { task, activeDays, sourceDay };
  }, [schedule.activities, taskDeleteRequest]);
  const ritualWeekHistory = useMemo(() => {
    const today = todayISO();
    const rituals = routineData.rituals;
    const completions = routineData.ritualCompletions;
    const labels = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDaysToISO(today, i - 6);
      const jsDay = new Date(`${date}T00:00:00`).getDay();
      const dueCount = rituals.filter((ritual) => ritualScheduledOnDate(ritual, date, schedule.preferences?.startDate)).length;
      const completedCount = completedRitualIdsOn(rituals, completions, date).size;
      return { date, label: labels[jsDay], isToday: date === today, completedCount, dueCount };
    });
  }, [routineData, todayKey, schedule.preferences?.startDate]);

  // Counts cover tracked work only. dayTasksView keeps commitments — it drives
  // the rendered day list, which does show them.
  const dayTracked = useMemo(() => dayTasksView.filter(isTrackedTask), [dayTasksView]);
  // Runs count like tasks; a skipped one is off the day's list.
  const daySessions = sessionsForDate(schedule, activeDateISO).filter((s) => s.status !== "skipped");
  const dayDone =
    dayTracked.filter((task) => isTaskCompleted(task, taskEffectiveItemCount(task))).length +
    daySessions.filter((s) => s.status === "done").length;
  const needsAttention = useMemo(() => {
    // trackingType-aware — a half-logged quantity routine must still count as
    // unfinished here, or its at-risk warning is silently suppressed.
    const doneRitualIds = completedRitualIdsOn(
      routineData.rituals,
      routineData.ritualCompletions,
      todayISO(),
    );
    return selectNeedsAttention(schedule, todayISO(), todayKey, doneRitualIds);
  }, [schedule, todayKey]);
	  const openConfirm = useCallback((state: ConfirmState) => setConfirmState(state), []);

  function openCreateSheet(initialPlanId?: string | null, initialType: TaskTypeValue = "task", initialRoutineId?: string | null, initialGoalId?: string | null) {
    // Opened from nowhere in particular: the only goal there is, while nothing is scheduled yet.
    const start = initialPlanId || initialRoutineId || initialGoalId ? {} : placeForNewTask(scheduleRef.current);
    setTaskSheetPlanId(initialPlanId ?? start.planId ?? null);
    setTaskSheetGoalId(initialGoalId ?? start.goalId ?? null);
    // From Today, a task starts on the day in view; anywhere else, today.
    setTaskSheetDateISO(activeTab === 0 && activeDateISO > todayISO() ? activeDateISO : todayISO());
    setTaskSheetRoutineId(initialRoutineId ?? null);
    setTaskSheetTask(null);
    setTaskSheetMode("create");
    setTaskSheetInitialType(initialType);
    setTaskSheetOpen(true);
  }

  // PWA app-shortcut actions (manifest "shortcuts" → /?action=…)
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get("action");
    if (!action) return;
    if (action === "add-task") {
      setActiveTab(0);
      openCreateSheet();
    } else if (action === "log-tracker") {
      setActiveTab(8); // Tracking — the page built for exactly this
    }
    params.delete("action");
    const qs = params.toString();
    window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const openEditSheet = useCallback((task: Task, dateISO?: string, initialPage?: "details") => {
    const template = DAYS.flatMap((day) => scheduleRef.current.activities[day] ?? []).find((item) => item.id === task.id) ?? task;
    setTaskSheetTask(template);
    setTaskSheetPlanId(template.planId);
    setTaskSheetDateISO(dateISO ?? activeDateISO);
    setTaskSheetInitialPage(initialPage);
    setTaskSheetInitialType(template.taskType ?? "task");
    setTaskSheetMode("edit");
    setTaskSheetOpen(true);
  }, [activeDateISO]);

  function closeTaskSheet() {
    setTaskSheetOpen(false);
    setTaskSheetTask(null);
    setTaskSheetPlanId(null);
    setTaskSheetRoutineId(null);
    setTaskSheetGoalId(null);
    setTaskSheetDateISO("");
    setTaskSheetInitialPage(undefined);
  }

  function handleTaskSheetSave(data: TaskSave) {
    if (data.taskId && data.scope === "occurrence" && taskSheetDateISO && taskSheetTask) {
      const patch = diffException(taskSheetTask, {
        title: data.taskDraft.title,
        startTime: data.taskDraft.startTime,
        endTime: data.taskDraft.endTime,
        description: data.taskDraft.description,
      });
      if (Object.keys(patch).length > 0) setSchedule(setTaskException(data.taskId, taskSheetDateISO, patch));
      closeTaskSheet();
      return;
    }
    setSchedule(saveTask(data));
    closeTaskSheet();
  }

  function handleToggleTaskComplete(taskId: string, allSubtaskIds: string[], day: DayKey = activeDay, dateISO?: string) {
    if (dateISO && dateISO !== todayISO()) return;
    // Today's bucket comes from the date, not the todayKey state: that state
    // only rolls over when the app reports it is active again, so a tap made
    // right after reopening on a new day would land on yesterday's copy.
    if (dateISO) day = dayKeyOfISO(dateISO);
    // …and the screen rolls over with the tap (a no-op on the same day).
    if (dateISO) setTodayKey(JS_DAYS[new Date().getDay()]);
    setSchedule(toggleTaskOn(day, taskId, allSubtaskIds));
  }

  function handleToggleSubtask(taskId: string, subtaskId: string, day: DayKey = activeDay, dateISO?: string) {
    if (dateISO && dateISO !== todayISO()) return;
    // Today's bucket comes from the date, not the todayKey state: that state
    // only rolls over when the app reports it is active again, so a tap made
    // right after reopening on a new day would land on yesterday's copy.
    if (dateISO) day = dayKeyOfISO(dateISO);
    // …and the screen rolls over with the tap (a no-op on the same day).
    if (dateISO) setTodayKey(JS_DAYS[new Date().getDay()]);
    setSchedule(toggleSubtaskOn(day, taskId, subtaskId));
  }

  // Independent completion for one phase of a multi-slot task (same-day
  // multiple time blocks) — mirrors handleToggleSubtask, keyed by slot index.
  function handleToggleSlot(taskId: string, slotIndex: number, day: DayKey = activeDay, dateISO?: string) {
    if (dateISO && dateISO !== todayISO()) return;
    // Today's bucket comes from the date, not the todayKey state: that state
    // only rolls over when the app reports it is active again, so a tap made
    // right after reopening on a new day would land on yesterday's copy.
    if (dateISO) day = dayKeyOfISO(dateISO);
    // …and the screen rolls over with the tap (a no-op on the same day).
    if (dateISO) setTodayKey(JS_DAYS[new Date().getDay()]);
    setSchedule(toggleSlotOn(day, taskId, slotIndex));
  }

  function handleMarkTaskMissed(taskId: string, allSubtaskIds: string[], day: DayKey = activeDay, dateISO?: string) {
    if (dateISO && dateISO !== todayISO()) return;
    // Today's bucket comes from the date, not the todayKey state: that state
    // only rolls over when the app reports it is active again, so a tap made
    // right after reopening on a new day would land on yesterday's copy.
    if (dateISO) day = dayKeyOfISO(dateISO);
    // …and the screen rolls over with the tap (a no-op on the same day).
    if (dateISO) setTodayKey(JS_DAYS[new Date().getDay()]);
    setSchedule(markMissedOn(day, taskId, allSubtaskIds));
  }

  /** Every step is done and the user asked to end the task: today is its last day. */
  function handleFinishTask(taskId: string) {
    haptic("medium");
    setSchedule(finishTaskAfter(taskId, todayISO()));
    setToast("Task finished");
  }

  /**
   * Push a task to the next free slot later today. Ports the desktop handler
   * (ScheduleApp.handleSnoozeTaskLater) so both shells defer identically —
   * this shell previously offered no way to defer a task at all.
   */
  function handleSnoozeTaskLater(taskId: string, day: DayKey = activeDay, dateISO?: string) {
    // Only today is editable — deferring a past/future occurrence is meaningless.
    if (dateISO && dateISO !== todayISO()) return;
    // Today's bucket comes from the date, not the todayKey state: that state
    // only rolls over when the app reports it is active again, so a tap made
    // right after reopening on a new day would land on yesterday's copy.
    if (dateISO) day = dayKeyOfISO(dateISO);
    // …and the screen rolls over with the tap (a no-op on the same day).
    if (dateISO) setTodayKey(JS_DAYS[new Date().getDay()]);
    const task = (schedule.activities[day] ?? []).find((t) => t.id === taskId);
    if (!task) return;
    const patch = snoozeTaskLater(task);
    // No room left later today — say so rather than silently doing nothing.
    if (!patch.startTime) {
      haptic("light");
      setToast("No room left today — try tomorrow");
      return;
    }
    haptic("medium");
    setSchedule((prev) => ({
      ...prev,
      activities: {
        ...prev.activities,
        [day]: (prev.activities[day] ?? []).map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
      },
    }));
    setToast(`Moved to ${formatDisplayTime(patch.startTime)}`);
  }

  /** Mark this date's occurrence skipped (or restore it). Mirrors desktop. */
  function handleSkipOccurrence(taskId: string, dateISO?: string) {
    const date = dateISO ?? todayISO();
    const isSkipped = DAYS.some((day) =>
      (schedule.activities[day] ?? []).some((t) => t.id === taskId && t.exceptions?.[date]?.skipped)
    );
    haptic("medium");
    // `{ skipped: false }` un-skips while preserving any other per-date edits.
    setSchedule(setTaskException(taskId, date, { skipped: !isSkipped }));
    setToast(isSkipped ? "Restored this day" : "Skipped this day");
  }

  /** See handleSaveDayNote in components/ScheduleApp.tsx for why this writes
   *  `note` rather than the per-date `description` override. */
  function handleSaveDayNote(taskId: string, note: string, dateISO?: string) {
    haptic("light");
    setSchedule(setTaskException(taskId, dateISO ?? todayISO(), { note }));
  }

  function requestDeleteTask(taskId: string, sourceDay: DayKey = activeDay) {
    setTaskDeleteRequest({ taskId, sourceDay });
  }

  /**
   * Removal scopes only. Mobile's confirm overlay is a single-choice dialog, so
   * it never produces "date" — and it doesn't need to: the dated skip lives on
   * the task detail view here ("Skip this day"), which is where mobile actually
   * resolves a day's work. Typing it narrowly keeps that an explicit decision
   * rather than a silent fall-through to deleting the whole weekday.
   */
  function performTaskDelete(scope: TaskRemovalScope) {
    if (!taskDeleteDetails) return;
    const snapshot = createTaskDeleteSnapshot(schedule, taskDeleteDetails.task.id, taskDeleteDetails.sourceDay, scope);
    setSchedule(applyTaskDelete(snapshot));
    setTaskDeleteRequest(null);
    setToast(`Deleted "${taskDeleteDetails.task.title}"`);
  }

  function handleAddRitual(data: Omit<Ritual, "id">) {
    setSchedule(addRoutine(data));
  }

  function handleUpdateRitual(id: string, data: Omit<Ritual, "id">) {
    setSchedule(updateRoutine(id, data));
  }

  // One handler for every milestone link — task, tracker or routine, from
  // either side (the milestone view or the item's own view).
  function handleSetMilestoneLink(milestoneId: string, kind: MilestoneLinkKind, itemId: string, linked: boolean) {
    setSchedule((prev) => ({
      ...prev,
      milestones: setMilestoneLink(prev, milestoneId, kind, itemId, linked),
    }));
  }

  function handleDeleteRitual(id: string) {
    const ritual = routineData.rituals.find((item) => item.id === id);
    openConfirm({
      title: "Delete routine?",
      description: ritual?.title ? `"${ritual.title}" will be removed from your daily practice.` : "This routine will be removed from your daily practice.",
      confirmLabel: "Delete",
      destructive: true,
      // Also drops it from every milestone: a deleted routine can't advance anything.
      onConfirm: () => setSchedule(deleteRoutineTask(id)),
    });
  }

  function handleToggleRitualComplete(id: string, dateISO: string = todayISO()) {
    setSchedule(toggleRoutineDay(id, dateISO));
  }

  function handleLogRitualAmount(ritualId: string, amount: number, dateISO: string) {
    setSchedule(logRoutineAmount(ritualId, dateISO, amount));
  }

  function handleUndoRitualLog(ritualId: string, dateISO: string) {
    setSchedule(undoLastRoutineLog(ritualId, dateISO));
  }

  /** Mark a routine done for a day, rated for how closely it was followed. */
  function handleMarkRitualDone(ritualId: string, dateISO: string, followed: number) {
    setSchedule(markRoutineDone(ritualId, dateISO, followed));
  }

  function handleUnmarkRitualDone(ritualId: string, dateISO: string) {
    setSchedule(unmarkRoutineDone(ritualId, dateISO));
  }

  function handleSetTrackerCadence(trackerId: string, cadence: TrackerCadence) {
    setSchedule((prev) => ({
      ...prev,
      progressTrackers: prev.progressTrackers.map((t) => (t.id === trackerId ? { ...t, cadence } : t)),
    }));
  }

  function handleToggleRitualStep(ritualId: string, stepId: string, dateISO: string = todayISO()) {
    setSchedule(toggleRoutineStep(ritualId, stepId, dateISO));
  }

  // ── Run sessions ─────────────────────────────────────────────────────────
  const stampNow = () => new Date().toISOString();

  function handleToggleSession(sessionId: string) {
    setSchedule((prev) => {
      const session = prev.sessions?.find((s) => s.id === sessionId);
      if (!session) return prev;
      return session.status === "done" ? undoSessionDone(prev, sessionId, stampNow()) : markSessionDone(prev, sessionId, stampNow());
    });
  }

  function handleCreateRunPlan(inputs: RunPlanInputs, createGoal: boolean) {
    const { schedule: next, planId } = createRunPlan(schedule, inputs, { createGoal }, stampNow());
    setSchedule(() => next);
    setRunSetupOpen(false);
    setSelectedPlanId(planId);
    setActiveTab(1);
    setToast("Plan created");
  }

  function handleDeletePlan(planId: string) {
    const plan = schedule.plans.find((item) => item.id === planId);
    openConfirm({
      title: "Delete plan?",
      description: keptRoutineDeletionCopy(schedule, planId) ?? (plan?.title ? `"${plan.title}" and its linked tasks, trackers, and entries will be deleted.` : "This plan and linked data will be deleted."),
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: () => {
        setSchedule((current) => deletePlan(current, planId, todayISO()));
        setSelectedPlanId((current) => (current === planId ? null : current));
      },
    });
  }

  /**
   * Clear every row on "Needs attention".
   *
   * Dismissal only — no miss event, milestone date or streak is touched, so
   * analytics stay honest and each row returns if the same problem recurs on
   * a new day or against a new target. The undo restores `preferences`
   * wholesale rather than removing keys, so it cannot strip a dismissal the
   * user made separately before pressing it.
   */
  function handleClearAttention() {
    const cleared = dismissibleCount(needsAttention);
    if (cleared === 0) return;
    const previous = schedule.preferences;
    setSchedule((prev) => dismissAllAttention(prev, needsAttention, todayISO()));
    setToast({
      message: `Cleared ${cleared} item${cleared === 1 ? "" : "s"}`,
      actionLabel: "Undo",
      onAction: () => setSchedule((prev) => ({ ...prev, preferences: previous })),
    });
  }

  /** Move every missed task to today, as one change with one Undo. */
  function handleCatchUp() {
    const catchUp = selectCatchUp(schedule, needsAttention.missedTasks, todayISO());
    if (!catchUp) return;
    setSchedule((prev) => moveMissedToToday(prev, needsAttention.missedTasks, todayISO(), new Date()));
    setToast({
      message: catchUpDoneLine(catchUp),
      actionLabel: "Undo",
      onAction: () => { undo(); haptic("light"); },
    });
  }

  /**
   * Save from the quick retime sheet — a per-date exception, same mechanism
   * TaskSheet itself uses for an occurrence-scoped time edit (see the
   * `diffException`/`setTaskException` pair above). Diffed against the raw
   * template, not the already-resolved row, so an edit that happens to match
   * the template writes no exception at all.
   */
  function handleQuickRetime(taskId: string, startTime: string, endTime: string) {
    if (!quickRetimeTarget) return;
    const { day, dateISO } = quickRetimeTarget;
    const raw = (schedule.activities[day] ?? []).find((t) => t.id === taskId);
    if (!raw) return;
    const patch = diffException(raw, {
      startTime: inputToDisplayTime(startTime),
      endTime: inputToDisplayTime(endTime),
    });
    if (Object.keys(patch).length === 0) return;
    setSchedule(setTaskException(taskId, dateISO, patch));
    setToast({
      message: "Time updated",
      actionLabel: "Undo",
      onAction: () => { undo(); haptic("light"); },
    });
  }

  function handleApplyTemplate(template: Template) {
    setSchedule(applyTemplate(template));
    showGoalsList();
    setActiveTab(1); // Goals tab
  }

  function handleDismissAttentionOne(key: string) {
    const previous = schedule.preferences;
    setSchedule((prev) => dismissAttentionKey(prev, key, todayISO()));
    setToast({
      message: "Dismissed",
      actionLabel: "Undo",
      onAction: () => setSchedule((prev) => ({ ...prev, preferences: previous })),
    });
  }

  /** Back to the list of goals, from a goal or a plan. */
  function showGoalsList() {
    setSelectedPlanId(null);
    setSelectedGoalId(null);
  }

  function openGoal(goalId: string) {
    setSelectedPlanId(null);
    setSelectedGoalId(goalId);
    setActiveTab(1);
  }

  /** A goal's routine opens the page of its first task. */
  function openGoalRoutine(routineId: string) {
    const taskId = routineTaskId(schedule, routineId);
    if (taskId) setDetailRitualId(taskId);
  }

  /** A plan with no goal: pick one it can join, or make the first. */
  function addGoalToPlan(planId: string) {
    if ((schedule.goals ?? []).length > 0) setEditingPlanId(planId);
    else setGoalForm({ forPlanId: planId });
  }

  function addPlanTo(goalId: string | null) {
    setGoalForm(null);
    setAddPlanGoalId(goalId);
    setAddingPlan(true);
  }

  function handleDeleteGoal(goalId: string) {
    const goal = schedule.goals?.find((item) => item.id === goalId);
    openConfirm({
      title: "Delete goal?",
      description: goal?.title
        ? `"${goal.title}" will be deleted. Linked plans, trackers and routines are kept, but no longer tied to this goal.`
        : "This goal will be deleted. Linked plans, trackers and routines are kept, but no longer tied to this goal.",
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: () => setSchedule((prev) => deleteGoal(prev, goalId)),
    });
  }

  // Tracking lists a tracker's whole history, so a stray tap there asks first.
  function confirmDeleteEntry(entryId: string) {
    openConfirm({
      title: "Delete entry?",
      description: "The logged value will be permanently removed.",
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: () => handleDeleteEntry(entryId),
    });
  }

  function handleDeleteTracker(trackerId: string) {
    const tracker = schedule.progressTrackers.find((t) => t.id === trackerId);
    if (!tracker) return;
    openConfirm({
      title: "Delete tracker?",
      description: `"${tracker.title}" will be deleted. ${deleteTrackerNote(schedule, trackerId)}`,
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: () => setSchedule((prev) => deleteTrackers(prev, [trackerId])),
    });
  }

  function handleDeleteLinkedTask(task: Task, activeDays: DayKey[]) {
    requestDeleteTask(task.id, activeDays[0] ?? activeDay);
  }

  function handleDeleteTaskSlot(task: Task, day: DayKey, slotIndex: number) {
    setSchedule(removeTaskSlot(task.id, day, slotIndex));
    haptic("medium");
    setToast("Time removed");
  }

  function handleAddMilestone(planId: string, data: MilestoneSaveData) {
    const now = new Date().toISOString();
    const milestone: Milestone = {
      ...data,
      id: data.id ?? uid(),
      planId,
      linkedActivities: data.linkedActivities ?? [],
      linkedTrackers: data.linkedTrackers ?? [],
      createdAt: now,
      updatedAt: now,
    };
    setSchedule((prev) => {
      const plan = prev.plans.find((item) => item.id === planId);
      const other = (prev.milestones ?? []).filter((item) => item.planId !== planId);
      const own = [...(prev.milestones ?? []).filter((item) => item.planId === planId), milestone];
      return { ...prev, milestones: [...other, ...normalizeMilestoneTimeline(own, own.length === 1 ? milestone.startDate : plan?.startDate)] };
    });
  }

  function handleUpdateMilestone(id: string, data: Partial<Milestone>) {
    setSchedule((prev) => ({
      ...prev,
      milestones: (() => {
        const existing = (prev.milestones ?? []).find((item) => item.id === id);
        if (!existing) return prev.milestones ?? [];
        const other = (prev.milestones ?? []).filter((item) => item.planId !== existing.planId);
        const own = (prev.milestones ?? []).filter((item) => item.planId === existing.planId);
        return [...other, ...cascadeMilestoneDates(own, id, { ...data, updatedAt: new Date().toISOString() })];
      })(),
    }));
  }

  function handleDeleteMilestone(id: string) {
    const milestone = (schedule.milestones ?? []).find((item) => item.id === id);
    openConfirm({
      title: "Delete milestone?",
      description: milestone?.title ? `"${milestone.title}" will be removed from the roadmap.` : "This milestone will be removed from the roadmap.",
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: () =>
        setSchedule((prev) => {
          const existing = (prev.milestones ?? []).find((item) => item.id === id);
          if (!existing) return prev;
          const plan = prev.plans.find((item) => item.id === existing.planId);
          const other = (prev.milestones ?? []).filter((item) => item.planId !== existing.planId);
          const own = (prev.milestones ?? []).filter((item) => item.planId === existing.planId && item.id !== id);
          return { ...prev, milestones: [...other, ...normalizeMilestoneTimeline(own, plan?.startDate)] };
        }),
    });
  }

  function handleMoveMilestone(id: string, direction: "up" | "down") {
    setSchedule((prev) => {
      const existing = (prev.milestones ?? []).find((item) => item.id === id);
      if (!existing) return prev;
      const plan = prev.plans.find((item) => item.id === existing.planId);
      const other = (prev.milestones ?? []).filter((item) => item.planId !== existing.planId);
      const own = (prev.milestones ?? []).filter((item) => item.planId === existing.planId);
      return { ...prev, milestones: [...other, ...moveMilestone(own, id, direction, plan?.startDate)] };
    });
  }

  function handleCompleteMilestone(id: string) {
    setSchedule((prev) => {
      const existing = (prev.milestones ?? []).find((item) => item.id === id);
      if (!existing) return prev;
      const plan = prev.plans.find((item) => item.id === existing.planId);
      const other = (prev.milestones ?? []).filter((item) => item.planId !== existing.planId);
      const own = (prev.milestones ?? []).filter((item) => item.planId === existing.planId).map((item) =>
        item.id === id
          ? { ...item, status: "completed" as const, actualCompletedDate: todayISO(), completionStatus: "completed" as const, completedDate: todayISO(), updatedAt: new Date().toISOString() }
          : item
      );
      return { ...prev, milestones: [...other, ...normalizeMilestoneTimeline(own, plan?.startDate)] };
    });
  }

  function handleCreateNote(input: Partial<Pick<Note, "title" | "body" | "tags">> = {}) {
    const now = new Date().toISOString();
    const note: Note = { id: uid(), title: input.title ?? "", body: input.body ?? "", tags: input.tags ?? [], createdAt: now, updatedAt: now };
    setSchedule((prev) => ({ ...prev, notes: [note, ...(prev.notes ?? [])] }));
    return note.id;
  }

  function handleUpdateNote(id: string, patch: Partial<Pick<Note, "title" | "body" | "pinned" | "tags" | "linkedTaskIds">>) {
    setSchedule((prev) => ({ ...prev, notes: (prev.notes ?? []).map((note) => (note.id === id ? { ...note, ...patch, updatedAt: new Date().toISOString() } : note)) }));
  }

  function handleDeleteNote(id: string) {
    setSchedule((prev) => ({ ...prev, notes: (prev.notes ?? []).filter((note) => note.id !== id) }));
  }

  const handleInitialNoteOpened = useCallback(() => setInitialNoteId(null), []);

  function handleCreateTaskFromNote(input: CreateTaskFromNoteInput): string | undefined {
    const current = scheduleRef.current;
    const note = current.notes.find((item) => item.id === input.noteId);
    const plan = planForNoteTask(current, note?.linkedTaskIds ?? [], input.planId);
    // With nothing but converted plans there is none to join, and it stays loose.
    if (!plan && current.plans.length === 0) {
      setToast("Create a plan first");
      return undefined;
    }
    const id = uid();
    setSchedule((prev) => {
      // The plan's icon is the best guess at what kind of work this is; it
      // creates the matching category if the user doesn't have one yet.
      const categoryDraft = [...prev.categories];
      const task: Task = {
        id,
        title: input.title,
        description: "Created from note",
        ...quickTaskTimeRange(),
        categoryId: plan ? ensureCategoryIn(categoryDraft, plan.emoji) : "",
        planId: plan?.id ?? "",
        ...(plan ? constrainTaskToPlanWindow({}, plan) : {}),
        taskType: "task",
      };
      return {
        ...prev,
        categories: categoryDraft,
        activities: {
          ...prev.activities,
          [input.day]: [...(prev.activities[input.day] ?? []), task],
        },
      };
    });
    setToast("Added to Today");
    return id;
  }

  const notesLinkableTasks = useMemo(() => {
    const byId = new Map<string, Task>();
    for (const day of DAYS) for (const task of schedule.activities[day] ?? []) if (!byId.has(task.id)) byId.set(task.id, task);
    return Array.from(byId.values());
  }, [schedule.activities]);

  const renderTaskList = (allTasks: Task[], day: DayKey, dateISO: string, emptyAction?: () => void, editMode = true) => {
    // All-day tasks hold the day: they leave the rows for a list above them.
    const { allDay: allDayItems, timed: tasks } = splitAllDay(allTasks, plansById, categoryMap, dateISO);
    // A task scheduled at several times appears as its own entry at each time —
    // expand multi-slot tasks into per-slot rows and order the whole list
    // chronologically so slots interleave with other tasks by start time.
    const rows = tasks
      .flatMap((task) => {
        const slots = getSlots(task);
        return slots.length > 1
          ? slots.map((_, i) => ({ task, slotIndex: i as number | undefined }))
          : [{ task, slotIndex: undefined as number | undefined }];
      })
      .sort((a, b) => {
        const at = getSlots(a.task)[a.slotIndex ?? 0]?.startTime ?? "";
        const bt = getSlots(b.task)[b.slotIndex ?? 0]?.startTime ?? "";
        const am = parseTimeToMinutes(at);
        const bm = parseTimeToMinutes(bt);
        return toScheduleDayMinutes(am ?? 0) - toScheduleDayMinutes(bm ?? 0);
      });

    // Two tasks sharing a `mergeGroupId` (lib/taskMerge.ts) share one row
    // instead of two separate ones. `rows` already has the `{task, ...}`
    // shape findMergePairs wants; only single rows keep the progress-spine
    // isCurrent/isPast treatment below — a merged row's two tasks make
    // "which one is current" ambiguous, so it's left out (same v1 scope cut
    // as the desktop grid).
    const mergePairs = findMergePairs(rows);
    const partnerOf = new Map<(typeof rows)[number], (typeof rows)[number]>();
    for (const [a, b] of mergePairs.values()) {
      partnerOf.set(a, b);
      partnerOf.set(b, a);
    }
    const consumedRows = new Set<(typeof rows)[number]>();
    const groupedRows: Array<
      | { kind: "single"; row: (typeof rows)[number] }
      | { kind: "merged"; primary: (typeof rows)[number]; partner: (typeof rows)[number] }
    > = [];
    for (const row of rows) {
      if (consumedRows.has(row)) continue;
      const partner = partnerOf.get(row);
      if (partner) {
        consumedRows.add(row);
        consumedRows.add(partner);
        groupedRows.push({ kind: "merged", primary: row, partner });
      } else {
        groupedRows.push({ kind: "single", row });
      }
    }

    // Progress spine, today only: currentKey = the row whose slot window contains
    // "now" (the green pulsing ring); pastKeys = every row whose slot has already
    // elapsed. The connector fills emerald continuously up to now — including
    // held-time rows (Commute, Breakfast) that sit between completed tasks — so
    // the line reads as one connected progress bar instead of scattered green bits.
    const rowKeyOf = (task: Task, slotIndex?: number) =>
      slotIndex != null ? `${task.id}:${slotIndex}` : task.id;
    let currentKey: string | null = null;
    const pastKeys = new Set<string>();
    if (dateISO === todayISO()) {
      const nowSched = toScheduleDayMinutes(nowMinutes);
      for (const { task, slotIndex } of rows) {
        const s = getSlots(task)[slotIndex ?? 0];
        const sm = parseTimeToMinutes(s?.startTime ?? "");
        const em = parseTimeToMinutes(s?.endTime ?? "");
        if (sm == null || em == null) continue;
        const start = toScheduleDayMinutes(sm);
        let end = toScheduleDayMinutes(em);
        if (end <= start) end += 24 * 60; // spans midnight
        const key = rowKeyOf(task, slotIndex);
        if (nowSched >= end) pastKeys.add(key);
        if (currentKey == null && isTrackedTask(task) && nowSched >= start && nowSched < end) {
          const done = slotIndex != null
            ? (task.completedSlotIndices ?? []).includes(slotIndex)
            : !!task.completed;
          // Per-phase, not whole-task: otherwise the whole task's `missed`
          // flag (true once EVERY phase is missed) would still correctly gate
          // this, but reading it here instead of the phase's own flag is the
          // same "every block reads the same state" bug fixed elsewhere for
          // a repeated-same-day task with a mix of resolved/unresolved phases.
          const rowMissed = slotIndex != null
            ? (task.missedSlotIndices ?? []).includes(slotIndex)
            : !!task.missed;
          if (!done && !rowMissed) currentKey = key;
        }
      }
    }

    // Run sessions join the same timeline, slotted in by start time; any-time
    // ones go last. Skipped sessions stay visible (greyed) on their day.
    type Entry =
      | { kind: "task"; entry: (typeof groupedRows)[number]; at: number }
      | { kind: "session"; session: Session; at: number };
    const entryStart = (entry: (typeof groupedRows)[number]) => {
      const row = entry.kind === "merged" ? entry.primary : entry.row;
      const m = parseTimeToMinutes(getSlots(row.task)[row.slotIndex ?? 0]?.startTime ?? "");
      return toScheduleDayMinutes(m ?? 0);
    };
    const entries: Entry[] = [
      ...groupedRows.map((entry) => ({ kind: "task" as const, entry, at: entryStart(entry) })),
      ...sessionsForDate(schedule, dateISO).map((session) => {
        const m = session.startTime ? parseTimeToMinutes(session.startTime) : null;
        return { kind: "session" as const, session, at: m == null ? Number.POSITIVE_INFINITY : toScheduleDayMinutes(m) };
      }),
    ].sort((a, b) => a.at - b.at);

    const showEmpty = entries.length === 0 && allDayItems.length === 0;

    return (
      <div className="flex flex-col">
        <AnytimeList
          items={allDayItems}
          routines={schedule.routines ?? []}
          isToday={dateISO === todayISO()}
          className="pb-4"
          onToggle={(id, ids) => handleToggleTaskComplete(id, ids, day, dateISO)}
          onOpen={(task) => setSubtasksRef({ id: task.id, day, dateISO })}
          onLog={dateISO > todayISO() ? undefined : (task) => setLogTask({ task, dateISO })}
        />
        {showEmpty ? (
          <EmptyState
            icon={IconCalendar}
            title="Nothing scheduled"
            description="Add your first task for this day to start building your schedule."
            action={emptyAction ? { label: "Add task", onClick: emptyAction } : undefined}
          />
        ) : (
          entries.map((item, i) => {
            const isFirst = i === 0;
            const isLast = i === entries.length - 1;
            if (item.kind === "session") {
              const session = item.session;
              return (
                <SessionRow
                  key={`session-${session.id}`}
                  session={session}
                  state={sessionState(session, todayISO())}
                  actual={actualFor(schedule, session.id)}
                  plan={plansById.get(session.planId) ?? null}
                  isFirst={isFirst}
                  isLast={isLast}
                  readOnly={dateISO > todayISO()}
                  onOpen={() => setSessionDetailId(session.id)}
                  onToggleDone={() => handleToggleSession(session.id)}
                />
              );
            }
            const entry = item.entry;
            if (entry.kind === "merged") {
              const toHalf = ({ task, slotIndex }: (typeof rows)[number]) => ({
                task,
                slotIndex,
                linkedPlan: task.planId ? plansById.get(task.planId) ?? null : null,
                category: taskIdentity(task, categoryMap).category,
                routineTitle: task.routineId ? routineTitleById.get(task.routineId) : undefined,
              });
              return (
                <IOSMergedTimelineRow
                  key={`merged-${rowKeyOf(entry.primary.task, entry.primary.slotIndex)}`}
                  primary={toHalf(entry.primary)}
                  partner={toHalf(entry.partner)}
                  isLast={isLast}
                  isFirst={isFirst}
                  readOnly={dateISO !== todayISO()}
                  editMode={editMode}
                  onToggleComplete={(id, ids) => handleToggleTaskComplete(id, ids, day, dateISO)}
                  onToggleSlot={(id, si) => handleToggleSlot(id, si, day, dateISO)}
                  onEdit={(task) => openEditSheet(task, dateISO)}
                />
              );
            }
            const { task, slotIndex } = entry.row;
            const rowKey = rowKeyOf(task, slotIndex);
            return (
              <IOSTimelineRow
                key={rowKey}
                task={task}
                slotIndex={slotIndex}
                isCurrent={rowKey === currentKey}
                isPast={pastKeys.has(rowKey)}
                isLast={isLast}
                isFirst={isFirst}
                linkedPlan={task.planId ? plansById.get(task.planId) ?? null : null}
                category={taskIdentity(task, categoryMap).category}
                routineTitle={task.routineId ? routineTitleById.get(task.routineId) : undefined}
                readOnly={dateISO !== todayISO()}
                editMode={editMode}
                onToggleComplete={(id, ids) => handleToggleTaskComplete(id, ids, day, dateISO)}
                onMissed={(id, ids) => handleMarkTaskMissed(id, ids, day, dateISO)}
                onToggleSlot={(id, si) => handleToggleSlot(id, si, day, dateISO)}
                onEdit={() => openEditSheet(task, dateISO)}
                onOpenSubtasks={() => setSubtasksRef({ id: task.id, day, dateISO })}
                onQuickRetime={() =>
                  setQuickRetimeTarget({
                    taskId: task.id,
                    title: task.title,
                    startTime: task.startTime ?? "",
                    endTime: task.endTime ?? "",
                    day,
                    dateISO,
                  })
                }
                onStartFocus={() => startFocusOn(task, day, dateISO)}
                focusRunning={focus.state?.taskId === task.id && focus.state.dateISO === dateISO}
              />
            );
          })
        )}
      </div>
    );
  };

  const content = (() => {
    if (!ready) {
      return (
        <div className="px-4 pt-6">
          <EmptyState icon={IconCalendar} title="Loading schedule" description="Preparing your local schedule and sync state." />
        </div>
      );
    }

    if (subtasksRef) {
      return (
        <IOSMotionBoundary>
          <ErrorBoundary section name="Task detail">
            <TaskDetailView
              categories={schedule.categories}
              trackers={schedule.progressTrackers}
              task={subtasksTask}
              linkedPlan={subtasksTask?.planId ? plansById.get(subtasksTask.planId) ?? null : null}
              readOnly={subtasksRef.dateISO !== todayISO()}
              onClose={() => setSubtasksRef(null)}
              onToggleSubtask={(taskId, subtaskId) => handleToggleSubtask(taskId, subtaskId, subtasksRef.day, subtasksRef.dateISO)}
              onToggleComplete={(taskId, ids) => handleToggleTaskComplete(taskId, ids, subtasksRef.day, subtasksRef.dateISO)}
              onToggleSlot={(taskId, slotIndex) => handleToggleSlot(taskId, slotIndex, subtasksRef.day, subtasksRef.dateISO)}
              onMissed={(taskId, ids) => handleMarkTaskMissed(taskId, ids, subtasksRef.day, subtasksRef.dateISO)}
              onSnooze={(taskId) => handleSnoozeTaskLater(taskId, subtasksRef.day, subtasksRef.dateISO)}
              onSkip={(taskId) => handleSkipOccurrence(taskId, subtasksRef.dateISO)}
              skipped={!!subtasksTask?.exceptions?.[subtasksRef.dateISO]?.skipped}
              canSkip={subtasksRef.dateISO >= todayISO()}
              dayNote={subtasksTask ? occurrenceNote(subtasksTask, subtasksRef.dateISO) : undefined}
              onSaveDayNote={(taskId, note) => handleSaveDayNote(taskId, note, subtasksRef.dateISO)}
              dayLabel={formatDayNoteLabel(subtasksRef.dateISO)}
              onFinishTask={(taskId) => { handleFinishTask(taskId); setSubtasksRef(null); }}
              onContinue={subtasksTask ? () => {
                setMissedSheet({
                  task: subtasksTask,
                  plan: subtasksTask.planId ? plansById.get(subtasksTask.planId) ?? null : null,
                  dateISO: subtasksRef.dateISO,
                  daysAgo: Math.max(0, daysBetween(subtasksRef.dateISO, todayISO()) ?? 0),
                  stepsLeft: stepsLeft(subtasksTask),
                });
                setSubtasksRef(null);
              } : undefined}
              onEdit={subtasksTask ? (opts) => { openEditSheet(subtasksTask, subtasksRef.dateISO, opts?.initialPage); setSubtasksRef(null); } : undefined}
              presentation="page"
              dateISO={subtasksRef.dateISO}
              setLogs={schedule.setLogs}
              progressionSteps={schedule.progressionSteps}
              onSaveSetLog={(log) => setSchedule((prev) => upsertSetLog(prev, log))}
              suggestions={subtasksTask && subtasksRef.dateISO === todayISO() ? pendingProgressionsForTask(schedule, subtasksTask, todayISO()) : undefined}
              onDecideProgression={(suggestion, decision) => setSchedule((prev) => decideProgression(prev, suggestion, decision))}
              focusSession={focus.state && subtasksTask && subtasksRef && focus.state.taskId === subtasksTask.id && focus.state.dateISO === subtasksRef.dateISO ? focus.state : null}
              onStartFocus={subtasksTask && subtasksRef.dateISO === todayISO() ? () => startFocusOn(subtasksTask, subtasksRef.day, subtasksRef.dateISO) : undefined}
              focusedSeconds={subtasksTask ? focusedSecondsOn(schedule.focusLogs, subtasksTask.id, subtasksRef.dateISO) : 0}
            />
          </ErrorBoundary>
        </IOSMotionBoundary>
      );
    }

    if (activeTab === 4) {
      return (
        <ErrorBoundary section name="Dashboard">
          <IOSOverview
            schedule={schedule}
            setSchedule={setSchedule}
            todayKey={todayKey}
            needsAttention={needsAttention}
            setupDismissed={iosSetupDismissed}
            onDismissSetup={dismissIosSetup}
            onNavigate={setActiveTab}
            onAddTask={() => {
              setActiveDay(todayKey);
              openCreateSheet();
            }}
            onOpenSession={setSessionDetailId}
            onToggleSession={handleToggleSession}
            onRun5k={() => setRunSetupOpen(true)}
            onOpenPlan={(planId) => { setSelectedGoalId(null); setSelectedPlanId(planId); setActiveTab(1); }}
            onOpenGoal={openGoal}
            onMarkDone={(taskId, ids) => handleToggleTaskComplete(taskId, ids, todayKey, todayISO())}
            onToggleSlot={(taskId, slotIndex) => handleToggleSlot(taskId, slotIndex, todayKey, todayISO())}
            onHandleMissed={setMissedSheet}
            onAdaptMilestone={setAdaptingMilestoneId}
            onReviewUnreliableSlot={(row) => openEditSheet(row.task)}
            onClearAttention={handleClearAttention}
            onCatchUp={handleCatchUp}
            onDismissAttentionOne={handleDismissAttentionOne}
            onLogTracker={(tracker) => setEntryTracker(tracker)}
            onMissedTask={(taskId, ids) => handleMarkTaskMissed(taskId, ids, todayKey, todayISO())}
            onMarkRitualDone={(id) => handleMarkRitualDone(id, todayISO(), 100)}
            onUnmarkRitualDone={(id) => handleUnmarkRitualDone(id, todayISO())}
            onToast={setToast}
            onReviewTask={(task) => openEditSheet(task)}
            onReviewDay={(day) => { setActiveDay(day); setActiveTab(0); }}
            onOpenTask={(taskId) => setSubtasksRef({ id: taskId, day: todayKey, dateISO: todayISO() })}
            nowMinutes={nowMinutes}
          />
        </ErrorBoundary>
      );
    }

    if (activeTab === 0) {
      return (
        <ErrorBoundary section name="Today list">
          <div className="space-y-5 px-4 pt-5" data-tour="today-timeline">
            <div className="bg-white py-4 rounded-2xl dark:bg-neutral-950">
              <div className="mb-3 flex items-center justify-between px-4">
                <span className="text-[20px] font-bold text-neutral-900 dark:text-white">{weekLabel}</span>
                <div className="flex items-center">
                  <Button variant="ghost" size="sm" onClick={() => { setWeekOffset(0); setActiveDay(todayKey); }}>
                    Today
                  </Button>
                  <IconButton label="Previous week" variant="ghost" size="md" onClick={() => setWeekOffset((offset) => offset - 1)}>
                    <IconChevronLeft size={18} strokeWidth={2} />
                  </IconButton>
                  <IconButton label="Next week" variant="ghost" size="md" onClick={() => setWeekOffset((offset) => offset + 1)}>
                    <IconChevronRight size={18} strokeWidth={2} />
                  </IconButton>
                </div>
              </div>
              <div className="grid grid-cols-7 px-2">
                {weekDates.map(({ day, date }) => {
                  const isActive = day === activeDay;
                  const isToday = localISODate(date) === todayISO();
                  return (
                    <button key={day} type="button" onClick={() => setActiveDay(day)} className={`flex flex-col items-center gap-2 rounded-[14px] py-3 ${isActive ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950" : ""}`}>
                      <span className={`text-[12px] font-semibold leading-none ${isActive ? "opacity-60" : isToday ? "text-rose-500" : "text-neutral-500 dark:text-neutral-400"}`}>{date.toLocaleDateString("en-US", { weekday: "short" })}</span>
                      <span className={`text-[16px] font-bold leading-none tabular-nums ${!isActive && isToday ? "text-rose-500" : ""}`}>{date.getDate()}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <PageHeading
              title={dayTitle(activeDateISO, todayISO())}
              subtitle={`${dayDone}/${dayTracked.length + daySessions.length} done`}
              actions={[
                ...(todayEditMode
                  ? [{ icon: IconPhoto, label: "Lock screen wallpaper", onClick: () => { haptic("light"); setWallpaperOpen(true); } }]
                  : []),
                {
                  icon: todayEditMode ? IconCheck : IconEdit,
                  label: todayEditMode ? "Done editing" : "Edit day",
                  onClick: () => { haptic("light"); setTodayEditMode((v) => !v); },
                },
                {
                  icon: IconPlus,
                  label: "Add task",
                  tour: "new-item-button",
                  onClick: () => { haptic("light"); openCreateSheet(); },
                },
              ]}
            />
            {activeVacation && (
              <VacationBanner
                vacation={activeVacation}
                isToday={activeDateISO === todayISO()}
                onEndEarly={() => { haptic("light"); setSchedule((prev) => endVacationEarly(prev, activeVacation.id, todayISO())); }}
                className="mb-3"
              />
            )}
            {hasAnyTask && <SignInPrompt />}
            {renderTaskList(dayTasksView, activeDay, activeDateISO, () => openCreateSheet(), todayEditMode)}
          </div>
        </ErrorBoundary>
      );
    }

    if (activeTab === 1) {
      if (selectedPlan) {
        return (
          <IOSMotionBoundary>
            <ErrorBoundary section name="Plans">
              <PlanDetailView
                onOpenGoal={openGoal}
                onOpenSession={setSessionDetailId}
                onDecideAdjustment={(id, decision) => {
                  setSchedule((prev) => decideAdjustment(prev, id, decision, todayISO(), stampNow()));
                  setToast(decision === "accepted" ? "Plan updated" : "Kept as planned");
                }}
                onUpdateRunInputs={(planId, patch) => {
                  setSchedule((prev) => updateRunInputs(prev, planId, patch, todayISO(), stampNow()));
                  setToast("Plan updated");
                }}
                onSetMilestoneLink={handleSetMilestoneLink}
                plan={selectedPlan}
                schedule={schedule}
                milestones={schedule.milestones ?? []}
                // IOSHeader above already shows the title and the edit/delete
                // menu. This shell also serves iPads, where the view's own
                // lg: header would otherwise render a second copy of both.
                hideHeader
                onDeletePlan={handleDeletePlan}
                onEditPlan={(planId) => setEditingPlanId(planId)}
                onTogglePlanPaused={(planId) => setSchedule((prev) => togglePlanPaused(prev, planId))}
                onAdaptMilestone={(milestoneId) => setAdaptingMilestoneId(milestoneId)}
                onAddTask={(planId) => openCreateSheet(planId)}
                onEditTask={(task) => openEditSheet(task)}
                onDeleteLinkedTask={handleDeleteLinkedTask}
                onDeleteTaskSlot={handleDeleteTaskSlot}
                onAddTracker={(planId, title, unit, goalDirection, id, goalValue, startingValue, dailyTarget, cadence) => {
                  setSchedule((prev) => addTracker(prev, { id: id ?? uid(), planId, title, type: "number", unit: unit || undefined, goalDirection, goalValue, startingValue, dailyTarget, cadence }));
                }}
                onUpdateTracker={(trackerId, data) => {
                  setSchedule((prev) => updateTracker(prev, trackerId, data));
                }}
                onDeleteTracker={handleDeleteTracker}
                onOpenAddEntry={(tracker) => setEntryTracker(tracker)}
                onDeleteEntry={handleDeleteEntry}
                onAddMilestone={(data) => handleAddMilestone(selectedPlan.id, data)}
                onUpdateMilestone={handleUpdateMilestone}
                onDeleteMilestone={handleDeleteMilestone}
                onMoveMilestone={handleMoveMilestone}
                onCompleteMilestone={handleCompleteMilestone}
                onLinkTrackerToMilestone={(milestoneId, trackerId) => {
                  setSchedule((prev) => ({
                    ...prev,
                    milestones: setMilestoneLink(prev, milestoneId, "tracker", trackerId, true),
                  }));
                }}
                onUpdateCoachMessages={(planId: string, messages: PlanCoachMessage[]) => {
                  setSchedule((prev) => ({ ...prev, plans: prev.plans.map((plan) => (plan.id === planId ? { ...plan, coachMessages: messages } : plan)) }));
                }}
              />
            </ErrorBoundary>
          </IOSMotionBoundary>
        );
      }
      if (selectedGoal) {
        return (
          <IOSMotionBoundary>
            <ErrorBoundary section name="Goals">
              <GoalDetailView
                goal={selectedGoal}
                schedule={schedule}
                setSchedule={setSchedule}
                hideHeader
                onBack={showGoalsList}
                onEdit={() => setGoalForm({ goalId: selectedGoal.id })}
                onDelete={() => handleDeleteGoal(selectedGoal.id)}
                onOpenPlan={setSelectedPlanId}
                onOpenRoutine={openGoalRoutine}
                onAddTask={() => openCreateSheet(null, "task", null, selectedGoal.id)}
                onAddPlan={() => addPlanTo(selectedGoal.id)}
                onAddRoutine={() => setAddRoutineGoalId(selectedGoal.id)}
              />
            </ErrorBoundary>
          </IOSMotionBoundary>
        );
      }
      const goalCount = (schedule.goals ?? []).length;
      return (
        <ErrorBoundary section name="Goals">
          <div className="space-y-3 px-4 pt-5" data-tour="plans-list">
            <PageHeading
              title="Goals"
              actions={[
                { icon: IconTemplate, label: "Browse templates", onClick: () => { haptic("light"); setTemplatesOpen(true); } },
                { icon: IconPlus, label: "New goal", tour: "new-item-button", onClick: () => { haptic("light"); setGoalForm({}); } },
              ]}
            />
            {visiblePlans.length === 0 && goalCount === 0 ? (
              <EmptyState
                icon={IconTargetArrow}
                title="No goals yet"
                description="Say what you want, then add the plans and routines that get you there."
                action={{ label: "New goal", onClick: () => setGoalForm({}) }}
                secondaryAction={{ label: "Browse templates", onClick: () => setTemplatesOpen(true), icon: IconTemplate }}
              />
            ) : (
              <GoalsList
                    schedule={schedule}
                    onOpenGoal={openGoal}
                    onOpenPlan={setSelectedPlanId}
                    onOpenRoutine={openGoalRoutine}
                    onAddGoalToPlan={addGoalToPlan}
                  />
            )}
          </div>
        </ErrorBoundary>
      );
    }

    if (activeTab === 2) {
      return (
        <IOSMotionBoundary>
          <ErrorBoundary section name="Routine">
            <div data-tour="routine-view">
              <RitualView
                phoneShell
                rituals={routineData.rituals}
                ritualCompletions={routineData.ritualCompletions}
                trackingStart={trackingScope(schedule.preferences)}
                onMarkDone={handleMarkRitualDone}
                onUnmarkDone={handleUnmarkRitualDone}
                onOpenDetail={(ritual) => setDetailRitualId(ritual.id)}
                onAdd={handleAddRitual}
                onUpdate={handleUpdateRitual}
                onDelete={handleDeleteRitual}
                addOpen={ritualAddOpen}
                onAddOpenChange={setRitualAddOpen}
              />
            </div>
          </ErrorBoundary>
        </IOSMotionBoundary>
      );
    }

    if (activeTab === 5) {
      return (
        <IOSMotionBoundary>
          <ErrorBoundary section name="Settings">
            <SettingsView
              schedule={schedule}
              setSchedule={setSchedule}
              onClearData={clearData}
              onRestoreData={restoreData}
              onUpdatePreferences={(patch) => setSchedule((prev) => ({ ...prev, preferences: { ...prev.preferences, ...patch } }))}
              onClose={() => setActiveTab(4)}
              onOpenAI={() => setActiveTab(7)}
            />
          </ErrorBoundary>
        </IOSMotionBoundary>
      );
    }

    if (activeTab === 7) {
      return (
        <IOSMotionBoundary>
          <ErrorBoundary section name="AI">
            <AIView onClose={() => setActiveTab(5)} />
          </ErrorBoundary>
        </IOSMotionBoundary>
      );
    }

    if (activeTab === 6) {
      return (
        <IOSMotionBoundary>
          <ErrorBoundary section name="Notes">
            <div className="h-full">
              <NotesView
                notes={schedule.notes}
                onCreate={handleCreateNote}
                onUpdate={handleUpdateNote}
                onDelete={handleDeleteNote}
                onClose={() => setActiveTab(4)}
                tasks={notesLinkableTasks}
                plans={schedule.plans}
                onCreateTaskFromNote={handleCreateTaskFromNote}
                initialEditingId={initialNoteId}
                onInitialEditingHandled={handleInitialNoteOpened}
                todayDateISO={todayISO()}
                disableMotion
                onOpenTask={(taskId) => {
                  const task = notesLinkableTasks.find((item) => item.id === taskId);
                  if (task) openEditSheet(task);
                }}
              />
            </div>
          </ErrorBoundary>
        </IOSMotionBoundary>
      );
    }

    if (activeTab === 8) {
      return (
        <IOSMotionBoundary>
          <ErrorBoundary section name="Tracking">
            <div data-tour="tracking-view">
              <TrackingView
                phoneShell
                schedule={schedule}
                milestones={schedule.milestones}
                trackers={schedule.progressTrackers}
                goals={schedule.goals}
                metricEntries={schedule.metricEntries}
                plans={schedule.plans}
                trackingStart={schedule.preferences?.startDate}
                milestoneByTrackerId={milestoneByTrackerId}
                onLog={handleLogTrackerAmount}
                onOpenAddEntry={(tracker) => setEntryTracker(tracker)}
                onDeleteEntry={confirmDeleteEntry}
                onSetCadence={handleSetTrackerCadence}
                onUpdateTracker={(trackerId, data) => setSchedule((prev) => updateTracker(prev, trackerId, data))}
                onDeleteTracker={handleDeleteTracker}
                onNavigateToPlans={() => setActiveTab(1)}
                page={openTracking ? trackingPage : null}
                onPage={setTrackingPage}
              />
            </div>
          </ErrorBoundary>
        </IOSMotionBoundary>
      );
    }

    return null;
  })();

  // shrink-0 on <main>: it is a flex child of <body> (via a display:contents
  // wrapper). Without it, when the day's content is taller than one screen the
  // flex column shrinks <main> back to its min-height (100dvh), so its
  // bg-ground only paints the first screenful and the taller content
  // overflows onto the body's lighter bg — a two-tone band mid-list.
  return (
    <main className="min-h-dvh shrink-0 bg-ground text-neutral-900 dark:text-white">
      {!subtasksRef && activeTab !== 6 && (
        <IOSHeader
          title={selectedPlan ? selectedPlan.title : selectedGoal && activeTab === 1 ? selectedGoal.title : openTracking ? openTracking.title : activeTab === 0 ? "Today" : activeTab === 1 ? "Goals" : activeTab === 2 ? "Routine" : activeTab === 8 ? "Tracking" : activeTab === 5 ? "Settings" : activeTab === 6 ? "Notes" : "Overview"}
          brand={isMainTab && !selectedPlan && !(selectedGoal && activeTab === 1)}
          onMenu={() => { haptic("light"); setMenuOpen(true); }}
          onBack={selectedPlan ? () => setSelectedPlanId(null) : selectedGoal && activeTab === 1 ? showGoalsList : openTracking ? closeTrackingPage : !isMainTab ? () => setActiveTab(lastMainTabRef.current) : undefined}
          actions={
            selectedPlan
              ? [
                  {
                    icon: IconTrash,
                    label: "Delete plan",
                    destructive: true,
                    onClick: () => {
                      haptic("light");
                      handleDeletePlan(selectedPlan.id);
                    },
                  },
                  {
                    icon: isPlanRunning(selectedPlan) ? IconPlayerPause : IconPlayerPlay,
                    label: isPlanRunning(selectedPlan) ? "Pause plan" : "Resume plan",
                    onClick: () => {
                      haptic("light");
                      setSchedule((prev) => togglePlanPaused(prev, selectedPlan.id));
                    },
                  },
                  {
                    icon: IconEdit,
                    label: "Edit plan",
                    onClick: () => {
                      haptic("light");
                      setEditingPlanId(selectedPlan.id);
                    },
                  },
                ]
              : selectedGoal && activeTab === 1
              ? [
                  { icon: IconTrash, label: "Delete goal", destructive: true, onClick: () => { haptic("light"); handleDeleteGoal(selectedGoal.id); } },
                  { icon: IconEdit, label: "Edit goal", onClick: () => { haptic("light"); setGoalForm({ goalId: selectedGoal.id }); } },
                ]
              : openTracking && trackingPage?.kind === "tracker" && !trackingPage.editing
              ? [
                  {
                    icon: IconTrash,
                    label: "Delete tracker",
                    destructive: true,
                    onClick: () => {
                      haptic("light");
                      handleDeleteTracker(openTracking.id);
                    },
                  },
                  {
                    icon: IconEdit,
                    label: "Edit tracker",
                    onClick: () => {
                      haptic("light");
                      setTrackingPage({ kind: "tracker", id: openTracking.id, editing: true });
                    },
                  },
                ]
              : activeTab === 2
              ? [
                  {
                    icon: IconPlus,
                    label: "Add routine",
                    tour: "new-item-button",
                    onClick: () => {
                      haptic("medium");
                      setRitualAddOpen(true);
                    },
                  },
                ]
              : undefined
          }
        />
      )}
      <div className={subtasksRef || activeTab === 6 ? "h-dvh bg-white pt-[env(safe-area-inset-top)] dark:bg-neutral-950 [&>*]:mx-auto [&>*]:max-w-[752px]" : "mx-auto max-w-[752px] pb-36 pt-[calc(env(safe-area-inset-top)+76px)]"}>{content}</div>

      <DayActionsSheet
        open={dayActionsOpen}
        sourceDay={activeDay}
        onClose={() => setDayActionsOpen(false)}
        onSwap={(target) => setSchedule(swapDays(activeDay, target))}
        onDuplicate={(targets) => setSchedule(duplicateDay(activeDay, targets))}
        onClear={() => setDayClearRequest(activeDay)}
        taskCount={(schedule.activities[activeDay] ?? []).length}
      />

      {missedSheet && (
        <IOSMotionBoundary>
          <MissedTaskSheet
            missed={missedSheet}
            onClose={() => setMissedSheet(null)}
            onReschedule={(m, dateISO, startMinutes) =>
              setSchedule((prev) => rescheduleMissedTaskOnce(prev, m.task, m.dateISO, dateISO, startMinutes))
            }
            onDismiss={(m) => setSchedule((prev) => acknowledgeMiss(prev, m.task.id, m.dateISO))}
            onMarkDone={(m) => setSchedule((prev) => markMissedDone(prev, m.task, m.dateISO))}
          />
        </IOSMotionBoundary>
      )}

      <QuickRetimeSheet
        target={quickRetimeTarget}
        onClose={() => setQuickRetimeTarget(null)}
        onSave={handleQuickRetime}
      />

      <TemplatesSheet
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onApply={handleApplyTemplate}
        onRun5k={() => { setTemplatesOpen(false); setRunSetupOpen(true); }}
      />
      <RunPlanSetupSheet open={runSetupOpen} onCreate={handleCreateRunPlan} onClose={() => setRunSetupOpen(false)} />
      {(() => {
        const session = sessionDetailId ? schedule.sessions?.find((s) => s.id === sessionDetailId) ?? null : null;
        const logging = logRunId ? schedule.sessions?.find((s) => s.id === logRunId) ?? null : null;
        const loggedActual = logging ? actualFor(schedule, logging.id) : undefined;
        return (
          <>
            <SessionDetailSheet
              open={!!session && !logging}
              session={session}
              state={session ? sessionState(session, todayISO()) : "planned"}
              actual={session ? actualFor(schedule, session.id) : undefined}
              planTitle={session ? schedule.plans.find((p) => p.id === session.planId)?.title : undefined}
              onClose={() => setSessionDetailId(null)}
              onLog={() => session && setLogRunId(session.id)}
              onMarkDone={() => { if (session) { haptic("medium"); setSchedule((prev) => markSessionDone(prev, session.id, stampNow())); } }}
              onUndo={() => session && setSchedule((prev) => undoSessionDone(prev, session.id, stampNow()))}
              onSkip={() => { if (session) { setSchedule((prev) => skipSession(prev, session.id, stampNow())); setSessionDetailId(null); } }}
              onMove={(dateISO, startTime) => {
                if (!session) return;
                setSchedule((prev) => moveSession(prev, session.id, dateISO, startTime, stampNow()));
                setSessionDetailId(null);
                setToast("Run moved");
              }}
            />
            <LogRunSheet
              open={!!logging}
              session={logging}
              initial={loggedActual?.source === "mark" ? undefined : loggedActual}
              onClose={() => setLogRunId(null)}
              onSave={(actual, note) => {
                if (!logging) return;
                haptic("medium");
                setSchedule((prev) => logSessionRun(prev, logging.id, actual, note, stampNow()));
                setLogRunId(null);
                setToast("Run logged");
              }}
            />
          </>
        );
      })()}

      {activeTab !== 6 && !subtasksRef && !taskSheetOpen && (
        <IOSBottomNav
          activeTab={activeTab}
          onTabChange={(tab) => { setActiveTab(tab); showGoalsList(); setTrackingPage(null); }}
        />
      )}
      {/* Not over a task page or the form: the task page's own button says "Resume". */}
      {!taskSheetOpen && !subtasksRef && (
        <FocusResumeDock
          focus={focus}
          taskTitle={runningFocusTitle(schedule, focus.state, plansById)}
          navOffset={activeTab !== 6 ? "calc(max(16px, calc(env(safe-area-inset-bottom) + 4px)) + 76px)" : "max(16px, calc(env(safe-area-inset-bottom) + 4px))"}
        />
      )}

      <IOSMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onNavigate={(to: MenuDestination) => {
          showGoalsList();
          if (to === "wallpaper") setWallpaperOpen(true);
          else setActiveTab(to === "routine" ? 2 : to === "tracking" ? 8 : to === "notes" ? 6 : 5);
        }}
      />

      {/* ── Per-tab guided tour — short, skippable, once per device ─────────
          CoachMarks uses framer-motion's `m.*` primitives, which render
          inert (frozen at their `initial` style — opacity: 0 here) without a
          LazyMotion ancestor. The desktop shell has one wrapping its whole
          tree; this shell only wraps individual sections, so it needs its
          own boundary here. */}
      {activeTourId && (
        <IOSMotionBoundary>
          <CoachMarks open={tour.open} steps={TOUR_STEPS[activeTourId]} onFinish={tour.finish} />
        </IOSMotionBoundary>
      )}

      {wallpaperOpen && (
        <IOSMotionBoundary>
          <DayWallpaperSheet
            open={wallpaperOpen}
            onClose={() => setWallpaperOpen(false)}
            schedule={schedule}
            todayKey={todayKey}
          />
        </IOSMotionBoundary>
      )}

      {(taskSheetOpen || addingPlan || editingPlanId || entryTracker || logTask || !!goalForm || !!addRoutineGoalId || adaptingMilestoneId) && (
        <IOSMotionBoundary>
          <TaskSheet
            mode={taskSheetMode}
            task={taskSheetTask}
            plans={schedule.plans}
          categories={schedule.categories}
          trackers={schedule.progressTrackers}
          onCreateCategory={handleCreateCategory}
          onSetCategorySubtaskFields={handleSetCategorySubtaskFields}
            activeDay={activeDay}
            activeDays={taskSheetActiveDays}
            activities={schedule.activities}
            preferences={schedule.preferences}
            isOpen={taskSheetOpen}
            initialPlanId={taskSheetPlanId}
            initialRoutineId={taskSheetRoutineId}
            initialGoalId={taskSheetGoalId}
            goals={schedule.goals ?? []}
            routines={schedule.routines ?? []}
            initialTaskType={taskSheetInitialType}
            occurrenceDateISO={taskSheetDateISO}
            initialPage={taskSheetMode === "edit" ? taskSheetInitialPage : undefined}
            canEditOccurrence={!!taskSheetDateISO && taskSheetDateISO >= todayISO()}
            presentation={taskSheetMode === "create" ? "sheet" : "page"}
            onClose={closeTaskSheet}
            onSave={handleTaskSheetSave}
            onAddTimes={(taskId, additions) => {
              const name = Object.values(schedule.activities).flat().find((t) => t.id === taskId)?.title ?? "task";
              setSchedule(addTimesToTask(taskId, additions));
              closeTaskSheet();
              setToast({ message: `Added to ${name}`, actionLabel: "Undo", onAction: () => { undo(); setToast(null); } });
            }}
            onOpenTask={(task) => {
              closeTaskSheet();
              setTimeout(() => openEditSheet(task), 350);
            }}
            onDelete={taskSheetTask ? () => { requestDeleteTask(taskSheetTask.id, activeDay); closeTaskSheet(); } : undefined}
            onResetOccurrence={taskSheetTask && taskSheetDateISO ? () => setSchedule(clearTaskException(taskSheetTask.id, taskSheetDateISO)) : undefined}
            onCopySubtaskToTasks={(entry, targetTaskIds) => {
              setSchedule(addSubtaskToTasks(targetTaskIds, entry));
              setToast(`Step copied to ${targetTaskIds.length} task${targetTaskIds.length === 1 ? "" : "s"}`);
            }}
            onMergeTask={(taskId, partnerId) => {
              setSchedule(mergeTasks(taskId, partnerId));
              setToast("Tasks merged");
            }}
            onUnmergeTask={(taskId) => {
              setSchedule(unmergeTask(taskId));
              setToast("Tasks unmerged");
            }}
          />
          <AddPlanSheet key={addPlanGoalId ?? "none"} open={addingPlan} onClose={() => { setAddingPlan(false); setAddPlanGoalId(null); }} initialGoalId={addPlanGoalId} setSchedule={setSchedule} goals={schedule.goals ?? []} />
          {editingPlanId && (
            <EditPlanSheet
              planId={editingPlanId}
              plan={plansById.get(editingPlanId) ?? null}
              setSchedule={setSchedule}
              onClose={() => setEditingPlanId(null)}
              schedule={schedule}
            />
          )}
          {/* ── Adapt a milestone that is off pace ──────────────────────────── */}
          {adaptingMilestone && adaptingMilestonePlan && (
            <AdaptMilestoneSheet
              open
              onClose={() => setAdaptingMilestoneId(null)}
              milestone={adaptingMilestone}
              plan={adaptingMilestonePlan}
              state={calculateMilestoneState({
                milestone: adaptingMilestone,
                plan: adaptingMilestonePlan,
                activities: schedule.activities,
                goals: schedule.goals,
                trackers: schedule.progressTrackers,
                metricEntries: schedule.metricEntries,
                trackingStart: trackingScope(schedule.preferences),
                milestones: schedule.milestones,
                rituals: routineData.rituals,
                ritualCompletions: routineData.ritualCompletions,
              })}
              schedule={schedule}
              onApply={(adaptation) => setSchedule((prev) => applyAdaptation(prev, adaptation))}
            />
          )}

          <GoalFormSheet
        open={!!goalForm}
        onClose={() => setGoalForm(null)}
        schedule={schedule}
        setSchedule={setSchedule}
        goal={(schedule.goals ?? []).find((g) => g.id === goalForm?.goalId) ?? null}
        forPlanId={goalForm?.forPlanId}
        onCreated={openGoal}
        onPlanOnly={() => addPlanTo(null)}
      />
      {addRoutineGoalId && (
        <RitualSheet
          open
          onClose={() => setAddRoutineGoalId(null)}
          onSave={(data) => setSchedule(addRoutineToGoal(data, addRoutineGoalId))}
        />
      )}
          <AddEntryModal
            isOpen={!!logTask}
            onClose={() => setLogTask(null)}
            metric={logTask ? { name: logTask.task.title, unit: logTask.task.amount?.unit ?? "" } : undefined}
            quickAmounts={logTask ? logTask.task.amount?.quickAmounts ?? quickAmountsForUnit(logTask.task.amount?.unit) : undefined}
            todayTotal={logTask ? loggedOn(taskHistory(schedule, logTask.task.id), logTask.dateISO) : undefined}
            onSave={(value, date) => {
              if (!logTask) return;
              handleLogRitualAmount(logTask.task.id, value, date);
              setLogTask(null);
            }}
          />
          <AddEntryModal
            isOpen={!!entryTracker}
            onClose={() => setEntryTracker(null)}
            metric={entryTracker ? { name: entryTracker.title, unit: entryTracker.unit ?? "" } : undefined}
            quickAmounts={entryTracker ? quickAmountsForUnit(entryTracker.unit) : undefined}
            todayTotal={entryTracker?.dailyTarget ? valueForDate(schedule.metricEntries, entryTracker, todayISO()) : undefined}
            last={entryTracker && !entryTracker.dailyTarget ? recentEntries(schedule.metricEntries, entryTracker.id, schedule.preferences?.startDate)[0] : undefined}
            onSave={(value, date) => {
              if (!entryTracker) return;
              const entry: MetricEntry = { id: uid(), planId: entryTracker.planId, trackerId: entryTracker.id, value, date };
              setSchedule((prev) => ({
                ...addTracker(prev, entryTracker),
                metricEntries: [...prev.metricEntries, entry],
              }));
            }}
          />
        </IOSMotionBoundary>
      )}

      <FocusHost
        focus={focus}
        schedule={schedule}
        setSchedule={setSchedule}
        plansById={plansById}
        onToggleSubtask={(taskId, subtaskId, day, dateISO) => handleToggleSubtask(taskId, subtaskId, day, dateISO)}
        onToggleComplete={(taskId, ids, day, dateISO) => handleToggleTaskComplete(taskId, ids, day, dateISO)}
      />

      {detailRitual && (
        <div
          className="fixed inset-0 z-50 bg-ground"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <RoutineDetailView
            ritual={detailRitual}
            ritualCompletions={routineData.ritualCompletions}
            trackingStart={trackingScope(schedule.preferences)}
            onBack={() => setDetailRitualId(null)}
            onMarkDone={(followed) => handleMarkRitualDone(detailRitual.id, todayISO(), followed)}
            onUnmarkDone={() => handleUnmarkRitualDone(detailRitual.id, todayISO())}
            onLogAmount={(amount) => handleLogRitualAmount(detailRitual.id, amount, todayISO())}
            onUndoLastLog={() => handleUndoRitualLog(detailRitual.id, todayISO())}
            onRemoveLog={(entryId) => setSchedule(removeRoutineLog(entryId))}
            onToggleStep={(stepId) => handleToggleRitualStep(detailRitual.id, stepId)}
            onEdit={() => { setEditRitualId(detailRitual.id); setDetailRitualId(null); }}
            onDelete={() => { setDetailRitualId(null); handleDeleteRitual(detailRitual.id); }}
            routineTitle={detailRoutine?.title}
            onAddTask={detailRoutine ? () => { setDetailRitualId(null); openCreateSheet(null, "task", detailRoutine.id); } : undefined}
          />
        </div>
      )}

      <RitualSheet
        open={!!editingRitual}
        onClose={() => setEditRitualId(null)}
        initial={editingRitual ?? undefined}
        onSave={(data) => { if (editingRitual) handleUpdateRitual(editingRitual.id, data); setEditRitualId(null); }}
        onDelete={() => { if (editingRitual) handleDeleteRitual(editingRitual.id); setEditRitualId(null); }}
      />

      {taskDeleteDetails && (
        <ConfirmOverlay
          state={{
            title: "Delete task?",
            description: taskDeleteDetails.activeDays.length > 1
              ? `"${taskDeleteDetails.task.title}" appears on ${taskDeleteDetails.activeDays.length} days. Delete all copies?`
              : `"${taskDeleteDetails.task.title}" will be removed from this day.`,
            confirmLabel: taskDeleteDetails.activeDays.length > 1 ? "Delete all" : "Delete",
            destructive: true,
            onConfirm: () => performTaskDelete(taskDeleteDetails.activeDays.length > 1 ? "all" : "day"),
            options: [
              ...deleteTimeOptions(taskDeleteDetails.task).map((option) => ({
                label: option.label,
                onSelect: () => {
                  setSchedule(removeTaskSlot(taskDeleteDetails.task.id, taskDeleteDetails.sourceDay, option.slotIndex));
                  setTaskDeleteRequest(null);
                  setToast({ message: "Removed that time", actionLabel: "Undo", onAction: () => { undo(); setToast(null); } });
                },
              })),
              ...(taskDeleteDetails.activeDays.length > 1
                ? [{ label: `Delete ${DAY_FULL_LABELS[taskDeleteDetails.sourceDay]}s only`, onSelect: () => performTaskDelete("day") }]
                : []),
            ],
          }}
          onClose={() => setTaskDeleteRequest(null)}
        />
      )}
      {dayClearRequest && (() => {
        const label = DAY_FULL_LABELS[dayClearRequest];
        const summary = summarizeDayClear(schedule, dayClearRequest);
        const resolved = summary.completed + summary.missed;
        // Names the weekday, not the date: this empties every Monday, not the
        // day being looked at. And it names what is actually being lost.
        const description = [
          `This deletes ${summary.total} ${summary.total === 1 ? "task" : "tasks"} from every ${label}, for good.`,
          resolved > 0 ? `${resolved} of them ${resolved === 1 ? "has" : "have"} a completion record that goes too.` : "",
          summary.alsoOnOtherDays > 0 ? `${summary.alsoOnOtherDays} also ${summary.alsoOnOtherDays === 1 ? "runs" : "run"} on other days and will stay there.` : "",
        ].filter(Boolean).join(" ");
        return (
          <ConfirmOverlay
            state={{ title: `Clear every ${label}?`, description, confirmLabel: "Clear day", destructive: true, onConfirm: performDayClear }}
            onClose={() => setDayClearRequest(null)}
          />
        );
      })()}
      {confirmState && <ConfirmOverlay state={confirmState} onClose={() => setConfirmState(null)} />}
      {toastState && (
        <div className="fixed bottom-28 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-4 rounded-full border border-neutral-800 bg-neutral-900 px-5 py-2.5 text-[14px] font-semibold text-white dark:border-white/[0.10] dark:bg-white dark:text-neutral-900">
          <span>{toastState.message}</span>
          {toastState.actionLabel && toastState.onAction && (
            <button
              type="button"
              // Close first, so an action that shows its own message keeps it.
              onClick={() => { const act = toastState.onAction; setToast(null); act?.(); }}
              className="-mr-1 rounded-full bg-white/10 px-2.5 py-1 text-[14px] font-bold text-white transition-colors active:bg-white/20 dark:bg-neutral-900/10 dark:text-neutral-900 dark:active:bg-neutral-900/20"
            >
              {toastState.actionLabel}
            </button>
          )}
        </div>
      )}
    </main>
  );
}
