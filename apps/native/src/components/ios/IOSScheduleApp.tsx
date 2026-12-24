import LaunchOverlay from '../ui/LaunchOverlay';
import { splitAllDay } from '@planr/core/lib/allDayItems';
import { dayTitle } from '@planr/core/lib/leadSentence';
import { endVacationEarly, trackingScope, vacationOn } from '@planr/core/lib/vacation';
import VacationBanner from '../vacation/VacationBanner';
import TodaySuggestionCard from '../TodaySuggestionCard';
import WeekDraftSheet from '../WeekDraftSheet';
import EmptyState from '../ui/EmptyState';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AppState, BackHandler, Linking, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import { useColorScheme } from 'nativewind';
import {
  IconAlertCircle,
  IconCalendar,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconEdit,
  IconMenu2,
  IconPhoto,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconTargetArrow,
  IconTemplate,
  IconTrash,
} from '@tabler/icons-react-native';
import type { DayKey, MetricEntry, Milestone, Note, ProgressTracker, Ritual, RunPlanInputs, Schedule, Session, Task, TaskTypeValue, TrackerCadence } from '@planr/core/lib/scheduleTypes';
import { DAYS, DAY_FULL_LABELS, DAY_LABELS, dayKeyOfISO } from '@planr/core/lib/scheduleConstants';
import { resetStaleCompletions } from '@planr/core/lib/scheduleNormalize';
import { ensureCategoryIn } from '@planr/core/lib/taskCategories';
import { categoriesById, taskIdentity } from '@planr/core/lib/taskIdentity';
import { constrainTaskToPlanWindow } from '@planr/core/lib/planTaskWindow';
import { daysBetween, formatDayNoteLabel, localISODate, todayISO } from '@planr/core/lib/dateUtils';
import { quickAmountsForUnit } from '@planr/core/lib/quickAmounts';
import { valueForDate } from '@planr/core/lib/metricEntries';
import { upsertSetLog } from '@planr/core/lib/setLogs';
import { useFocusSession } from '../../lib/useFocusSession';
import { useFocusActivity } from '../../lib/useFocusActivity';
import { focusedSecondsOn } from '@planr/core/lib/focusLogs';
import { decideProgression, pendingProgressionsForTask } from '@planr/core/lib/subtaskProgression';
import FocusHost, { focusItems, runningFocusTitle } from '../focus/FocusHost';
import FocusResumeBar from '../focus/FocusResumeBar';
import { currentStepId, stepTarget, type FocusState } from '@planr/core/lib/focusSession';
import { currentTargets } from '@planr/core/lib/subtaskTargets';
import {
  addSubtaskToTasks,
  applyTaskDelete,
  clearDay,
  clearTaskException,
  addTimesToTask,
  deleteTimeOptions,
  createTaskDeleteSnapshot,
  duplicateDay,
  getSlots,
  removeTaskSlot,
  setTaskException,
  summarizeDayClear,
  swapDays,
  uid,
  type TaskRemovalScope,
} from '@planr/core/lib/taskMutations';
import { findMergePairs, mergeTasks, unmergeTask } from '@planr/core/lib/taskMerge';
import {
  completionForDate,
  getTaskSubtaskSummary,
  isTaskCompleted,
  isTrackedTask,
  snoozeTaskLater,
} from '@planr/core/lib/taskCompletion';
import { diffException, occurrenceNote, resolveOccurrence } from '@planr/core/lib/taskOccurrence';
import { validateDatedTasks } from '@planr/core/lib/scheduleRules';
import { applyTemplate, type Template } from '@planr/core/lib/templates';
import { cascadeMilestoneDates, moveMilestone, normalizeMilestoneTimeline } from '@planr/core/lib/roadmapDates';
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
} from '@planr/core/lib/routines';
import { deleteGoal } from '@planr/core/lib/goalMutations';
import { addTracker, deleteTrackerNote, deleteTrackers, updateTracker } from '@planr/core/lib/trackerMutations';
import { isPlanRunning, togglePlanPaused } from '@planr/core/lib/planLifecycle';
import { deletePlan, keptRoutineDeletionCopy } from '@planr/core/lib/planDeletion';
import { planForNoteTask } from '@planr/core/lib/planTasks';
import { selectDayTasks } from '@planr/core/lib/dayTasks';
import { listedPlans } from '@planr/core/lib/goalTarget';
import { catchUpDoneLine, moveMissedToToday, selectCatchUp } from '@planr/core/lib/catchUp';
import { dismissAllAttention, dismissAttentionKey, dismissibleCount } from '@planr/core/lib/attentionDismissal';
import { applyAdaptation } from '@planr/core/lib/milestoneAdaptation';
import { calculateMilestoneState, type MilestoneState } from '@planr/core/lib/milestoneHealth';
import type { MilestoneLinkKind } from '@planr/core/lib/milestoneLinks';
import { formatDisplayTime, inputToDisplayTime, minutesToInputTime, parseTimeToMinutes, toScheduleDayMinutes } from '@planr/core/lib/timeUtils';
import { completedRitualIdsOn } from '@planr/core/lib/consistency/ritualDayStatus';
import { selectNeedsAttention, type MissedTask } from '@planr/core/lib/needsAttention';
import { toggleTaskOn, toggleSubtaskOn, toggleSlotOn, markMissedOn, finishTaskAfter } from '@planr/core/lib/taskActions';
import { doneSubtaskIds, stepsLeft } from '@planr/core/lib/subtaskMode';
import { rescheduleMissedTaskOnce, markMissedDone, acknowledgeMiss } from '@planr/core/lib/missedRecovery';
import { TOUR_STEPS, type CoachMarkStep, type TourId } from '@planr/core/lib/onboarding/tours';
import { useScheduleDB } from '../../lib/useScheduleDB';
import UpdateRequiredBanner from '../UpdateRequiredBanner';
import { useReminders } from '../../lib/useReminders';
import { useFinanceLogging } from '../../lib/useFinanceLogging';
import { useCombineDuplicates } from '../../lib/useCombineDuplicates';
import { useWidgetSnapshot } from '../../lib/useWidgetSnapshot';
import { useNowMinutes } from '../../lib/timeline/useNowMinutes';
import { useCoachTour } from '../../lib/onboarding/useCoachTour';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { useModalTurn } from '../../lib/modalTurn';
import { haptic } from '../../lib/haptics';
import { storage } from '../../storage/mmkv';
import { ErrorBoundary } from '../ErrorBoundary';
import { Glass, isLiquidGlassSupported } from '../ui/Glass';
import { Icon, type TablerIcon } from '../ui/Icon';
import Button from '../ui/Button';
import IconButton, { ICON_BUTTON_TONE } from '../ui/IconButton';
import { Text } from '../ui/Text';
import { useMilestoneAutoComplete } from '../../lib/useMilestoneAutoComplete';
import IOSBottomNav from './IOSBottomNav';
import IOSMenu, { type MenuDestination } from './IOSMenu';
import PlanrWordmark from './PlanrWordmark';
import IOSAnytimeList from './IOSAnytimeList';
import IOSTimelineRow from './IOSTimelineRow';
import IOSMergedTimelineRow from './IOSMergedTimelineRow';
import SignInPrompt from '../auth/SignInPrompt';
import DayActionsSheet from '../DayActionsSheet';
import IOSOverview from './IOSOverview';
import MissedTaskSheet from '../MissedTaskSheet';
import QuickRetimeSheet, { type QuickRetimeTarget } from '../QuickRetimeSheet';
import { TaskSheet, type TaskFill } from '../task/TaskSheet';
import { placeForNewTask, saveTask, type TaskSave } from '@planr/core/lib/taskPlace';
import type { MilestoneSaveData } from '../plan/MilestoneSheet';
import type { CategoryDraft } from '../category/CategorySheet';
import { setCategorySubtaskFields } from '@planr/core/lib/subtaskLine';
import type { SubtaskFieldKey } from '@planr/core/lib/scheduleTypes';
import AddPlanSheet from '../plan/AddPlanSheet';
import EditPlanSheet from '../plan/EditPlanSheet';
import PlanDetailView from '../plan/PlanDetailView';
import AdaptMilestoneSheet from '../plan/AdaptMilestoneSheet';
import GoalsList from '../goal/GoalsList';
import GoalDetailView from '../goal/GoalDetailView';
import GoalFormSheet from '../goal/GoalFormSheet';
import { addRoutineToGoal, routineTaskId } from '@planr/core/lib/goalGroups';
import RitualView from '../activity/RitualView';
import { RitualSheet } from '../activity/RitualSheet';
import RoutineDetailView from '../activity/RoutineDetailView';
import TaskDetailView from '../activity/TaskDetailView';
import TrackingView from '../tracking/TrackingView';
import { recentEntries, type TrackingPage } from '@planr/core/lib/trackerDisplay';
import { SettingsView } from '../SettingsView';
import DayWallpaperSheet from '../DayWallpaperSheet';
import { TemplatesSheet } from '../TemplatesSheet';
import NotesView, { type CreateTaskFromNoteInput } from '../notes/NotesView';
import AddEntryModal from '../AddEntryModal';
import CoachMarks from '../onboarding/CoachMarks';
import TourTarget from '../onboarding/TourTarget';
import { setMilestoneLink } from '@planr/core/lib/milestoneAutoLinks';
import {
  actualFor,
  logSessionRun,
  markSessionDone,
  moveSession,
  sessionState,
  sessionsForDate,
  skipSession,
  undoSessionDone,
} from '@planr/core/lib/sessions';
import { createRunPlan, updateRunInputs } from '@planr/core/lib/runPlan';
import { decideAdjustment, evaluateFinishedWeeks } from '@planr/core/lib/runAdjustments';
import { applyHealthRuns } from '@planr/core/lib/healthMatch';
import { isHealthConnected, onHealthConnectionChange, readRunsSince } from '../../lib/health';
import SessionRow from '../session/SessionRow';
import SessionDetailSheet from '../session/SessionDetailSheet';
import LogRunSheet from '../session/LogRunSheet';
import RunPlanSetupSheet from '../session/RunPlanSetupSheet';
import AssistantView from '../assistant/AssistantView';
import AssistantFab from '../assistant/AssistantFab';

/**
 * Native port of components/ios/IOSScheduleApp.tsx — the phone shell: one
 * state-driven tree (tabs, the plan / task / routine detail pages, every
 * sheet), the same handlers as the web shell (each a straight copy, so a
 * change to one is a deliberate change to the other), the same @planr/core
 * mutations, the same toast-with-Undo.
 *
 * Out of scope on native, as decided for the port: the on-device AI tab
 * (Settings simply has no AI entry here, exactly as on the web with AI
 * locked off) and the PWA's ?action= shortcuts and iOS boot diagnostics.
 *
 * What's native-only, and why:
 * - Android's back button walks back out of the detail pages (and Settings /
 *   Notes) the way the web's in-page back buttons do; sheets handle back
 *   themselves through their Modal.
 * - iOS can present only one root-level modal at a time, so sheets and
 *   dialogs take turns (lib/modalTurn): one that opens as another closes
 *   waits for it. Deleting a goal closes the Goals sheet before its confirm,
 *   which on the web sits on top of the sheet.
 * - While the full-screen task editor is open, the toast renders inside it.
 * - The day rollover also re-checks the date when the app returns to the
 *   foreground, since iOS suspends the midnight timer in the background.
 */

const JS_DAYS: DayKey[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const SETUP_DISMISSED_KEY = 'planr-getting-started-dismissed';

/** The shared tours, minus the AI plan draft the native app doesn't offer. */
const NATIVE_TOUR_STEPS: Record<TourId, CoachMarkStep[]> = {
  ...TOUR_STEPS,
  plans: TOUR_STEPS.plans.map((step) =>
    step.target === 'new-item-button' ? { ...step, body: 'Build one from scratch, or start from an example template.' } : step,
  ),
};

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

type ToastState = { message: string; actionLabel?: string; onAction?: () => void };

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

type HeaderAction = {
  icon: TablerIcon;
  label: string;
  onClick: () => void;
  destructive?: boolean;
  /** Coach-mark target id, when a tour step points at this action. */
  tour?: string;
};

/**
 * A page's own title row inside the scrolling content: the title, a count
 * under it, and the page's actions on one glass capsule (edit, add). The main
 * tabs put their actions here; the header only carries the wordmark and menu.
 */
function PageHeading({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: HeaderAction[] }) {
  const glass = isLiquidGlassSupported;
  const iconClass = glass ? 'text-neutral-800 dark:text-neutral-100' : ICON_BUTTON_TONE.ghost;
  const buttons = actions?.map((action) => {
    const button = (
      <IconButton key={action.label} label={action.label} variant="ghost" size="lg" onPress={action.onClick}>
        <Icon icon={action.icon} size={22} strokeWidth={2} className={iconClass} />
      </IconButton>
    );
    return action.tour ? (
      <TourTarget key={action.label} id={action.tour}>
        {button}
      </TourTarget>
    ) : (
      button
    );
  });
  return (
    <View className="flex-row items-center justify-between gap-3">
      <View className="min-w-0 flex-1">
        <Text accessibilityRole="header" numberOfLines={1} className="text-[24px] font-bold leading-[32px] tracking-[-0.5px] text-neutral-950 dark:text-white">
          {title}
        </Text>
        {subtitle ? <Text className="mt-0.5 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">{subtitle}</Text> : null}
      </View>
      {buttons?.length ? <Glass className="shrink-0 flex-row items-center rounded-full px-1">{buttons}</Glass> : null}
    </View>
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
  actions?: HeaderAction[];
  /** The three main tabs: the planr. wordmark and the menu button, no title. */
  brand?: boolean;
  onMenu?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  // iOS 26+: no bar. Content scrolls up under a fade of the page color, and
  // the controls float on liquid glass, the way the system's own navigation
  // bars do. Older systems keep the solid bar.
  const glass = isLiquidGlassSupported;
  const titleClass = 'truncate text-[16px] font-semibold leading-none text-neutral-950 dark:text-white';
  // On glass the icons sit on a moving backdrop, so they take full ink.
  const iconClass = glass ? 'text-neutral-800 dark:text-neutral-100' : ICON_BUTTON_TONE.ghost;
  const page = colorScheme === 'dark' ? '#060807' : '#F0F3F2';
  // The bar's own height, so the backdrop stays solid behind the whole bar
  // and only fades out below it.
  const [barHeight, setBarHeight] = useState(0);
  const FADE = 24;

  const actionButtons = actions?.length ? (
    actions.map((action) => {
      const button = (
        <IconButton key={action.label} label={action.label} variant={action.destructive ? 'destructive' : 'ghost'} size="lg" onPress={action.onClick}>
          <Icon icon={action.icon} size={21} strokeWidth={2} className={action.destructive ? ICON_BUTTON_TONE.destructive : iconClass} />
        </IconButton>
      );
      return action.tour ? (
        <TourTarget key={action.label} id={action.tour}>
          {button}
        </TourTarget>
      ) : (
        button
      );
    })
  ) : null;
  const hasActions = Boolean(actions?.length);

  return (
    <View
      className={`absolute inset-x-0 top-0 z-30 px-4 pb-2 ${
        glass ? '' : 'border-b border-neutral-200/80 bg-[#F0F3F2]/95 dark:border-white/[0.08] dark:bg-[#060807]/95'
      }`}
      style={{ paddingTop: insets.top + 10 }}
      onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
    >
      {glass && (
        // Solid under the status bar and the whole bar, then a short fade:
        // scrolled content never shows through the title or logo, while the
        // page still reads as one continuous surface.
        <LinearGradient
          pointerEvents="none"
          colors={[page, page, `${page}00`]}
          locations={[0, barHeight > 0 ? barHeight / (barHeight + FADE) : 0.8, 1]}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: -FADE }}
        />
      )}
      {brand ? (
        <View className="h-14 flex-row items-center justify-between gap-3">
          <Text accessibilityRole="header" className="absolute opacity-0">
            {title}
          </Text>
          <PlanrWordmark />
          {onMenu && (
            <Pressable accessibilityRole="button" accessibilityLabel="Menu" onPress={onMenu} className="active:scale-[0.94]">
              <Glass interactive className="h-14 w-14 items-center justify-center rounded-full">
                <Icon icon={IconMenu2} size={24} strokeWidth={1.9} className={iconClass} />
              </Glass>
            </Pressable>
          )}
        </View>
      ) : (
      <View className="h-12 flex-row items-center justify-between gap-3">
        <View className="min-w-0 shrink">
          {onBack ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Back from ${title}`} onPress={onBack} className={`min-h-[44px] flex-row items-center ${glass ? 'gap-2.5' : '-ml-1.5 gap-1'}`}>
              {glass ? (
                <Glass className="h-11 w-11 items-center justify-center rounded-full">
                  <Icon icon={IconChevronLeft} size={22} strokeWidth={2} className="text-neutral-900 dark:text-white" />
                </Glass>
              ) : (
                <Icon icon={IconChevronLeft} size={24} strokeWidth={1.5} className="shrink-0 text-neutral-950 dark:text-white" />
              )}
              <Text accessibilityRole="header" className={`shrink ${titleClass}`}>
                {title}
              </Text>
            </Pressable>
          ) : (
            <Text accessibilityRole="header" className={titleClass}>
              {title}
            </Text>
          )}
        </View>
        {glass ? (
          // One capsule for the whole group, like a system toolbar — and one
          // glass layer rather than one per button.
          hasActions && <Glass className="shrink-0 flex-row items-center rounded-full">{actionButtons}</Glass>
        ) : (
          <View className="shrink-0 flex-row items-center gap-1">{actionButtons}</View>
        )}
      </View>
      )}
    </View>
  );
}

function ConfirmOverlay({ state, onClose }: { state: ConfirmState; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const turn = useModalTurn(true, reducedMotion ? 60 : 350);
  return (
    <Modal visible={turn} transparent animationType={reducedMotion ? 'none' : 'fade'} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View className="flex-1 justify-end bg-black/30 px-3" style={{ paddingBottom: Math.max(12, insets.bottom) }}>
        <View accessibilityViewIsModal className="w-full rounded-2xl border border-neutral-200 bg-white p-5 dark:border-white/[0.10] dark:bg-neutral-900">
          <View className="mb-4 flex-row items-start gap-3">
            <View
              className={`mt-0.5 h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                state.destructive ? 'bg-rose-100 dark:bg-rose-500/15' : 'bg-neutral-100 dark:bg-white/[0.07]'
              }`}
            >
              <Icon
                icon={IconAlertCircle}
                size={18}
                strokeWidth={2.2}
                className={state.destructive ? 'text-rose-600 dark:text-rose-300' : 'text-neutral-500 dark:text-neutral-300'}
              />
            </View>
            <View className="min-w-0 flex-1">
              <Text accessibilityRole="header" className="text-[16px] font-black text-neutral-950 dark:text-white">
                {state.title}
              </Text>
              <Text className="mt-1 text-[14px] font-medium leading-snug text-neutral-500 dark:text-neutral-400">{state.description}</Text>
            </View>
          </View>
          {state.options?.length ? (
            <View className="mb-2 gap-2">
              {state.options.map((option) => (
                <Button
                  key={option.label}
                  variant="destructiveSecondary"
                  size="md"
                  fullWidth
                  onPress={() => {
                    option.onSelect();
                    onClose();
                  }}
                >
                  {option.label}
                </Button>
              ))}
            </View>
          ) : null}
          <View className="flex-row gap-2">
            <Button variant="secondary" size="md" onPress={onClose} className="flex-1">
              Cancel
            </Button>
            <Button
              variant={state.destructive ? 'destructive' : 'primary'}
              size="md"
              onPress={() => {
                state.onConfirm();
                onClose();
              }}
              className="flex-1"
            >
              {state.confirmLabel ?? 'Confirm'}
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function readSetupDismissed(): boolean {
  try {
    return storage.getString(SETUP_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export default function IOSScheduleApp() {
  const insets = useSafeAreaInsets();
  const { schedule, setSchedule, ready, synced, clearData, restoreData, undo, outdated } = useScheduleDB();
  // The back-up prompt waits for the first task: before it there's nothing
  // to back up, and it sat between a new user and their first step.
  const hasAnyTask = DAYS.some((day) => (schedule.activities[day] ?? []).length > 0);
  useReminders(schedule, ready);
  useWidgetSnapshot(schedule, ready, setSchedule);
  // Completing a Finance task logs its amount to the chosen tracker.
  useFinanceLogging(schedule, setSchedule, ready);
  // The calendar date drives the rollover (not just the weekday, so a week
  // spent backgrounded still rolls over); todayKey is derived from it.
  const [todayDate, setTodayDate] = useState(() => todayISO());
  const todayKey: DayKey = JS_DAYS[new Date(`${todayDate}T00:00:00`).getDay()];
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
  const [weekDraftOpen, setWeekDraftOpen] = useState(false);
  // Drives the timeline "in progress" ring on today's list.
  const nowMinutes = useNowMinutes();
  const [activeTab, setActiveTab] = useState(4);
  // The tracker or category open inside Tracking; leaving the tab closes it.
  const [trackingPage, setTrackingPage] = useState<TrackingPage>(null);
  useEffect(() => {
    if (activeTab !== 8) setTrackingPage(null);
  }, [activeTab]);
  // The three main tabs sit on the tab bar; everything else opens from the
  // header menu, and its back button returns to the main tab it came from.
  const isMainTab = activeTab === 4 || activeTab === 0 || activeTab === 1;
  // The Assistant opens in its own window over whatever tab is showing.
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const lastMainTabRef = useRef(4);
  // The page scroller, so the Assistant can follow its conversation down.
  const pageScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (isMainTab) lastMainTabRef.current = activeTab;
  }, [activeTab, isMainTab]);

  // A short, skippable coach-mark tour per tab. Overview (4) and Settings (5)
  // intentionally have no entry in TOUR_STEPS — see lib/onboarding/tours.ts.

  const [iosSetupDismissed, setIosSetupDismissed] = useState(readSetupDismissed);
  const dismissIosSetup = useCallback(() => {
    setIosSetupDismissed(true);
    try {
      storage.set(SETUP_DISMISSED_KEY, '1');
    } catch {
      // storage unavailable — dismissal just won't persist
    }
  }, []);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [taskSheetOpen, setTaskSheetOpen] = useState(false);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const [taskSheetMode, setTaskSheetMode] = useState<'create' | 'edit'>('create');
  const [taskSheetTask, setTaskSheetTask] = useState<Task | null>(null);
  const [taskSheetPlanId, setTaskSheetPlanId] = useState<string | null>(null);
  const [taskSheetRoutineId, setTaskSheetRoutineId] = useState<string | null>(null);
  const [taskSheetGoalId, setTaskSheetGoalId] = useState<string | null>(null);
  const [taskSheetDateISO, setTaskSheetDateISO] = useState('');
  const [taskSheetInitialPage, setTaskSheetInitialPage] = useState<'details' | undefined>(undefined);
  const [taskSheetFill, setTaskSheetFill] = useState<TaskFill | null>(null);
  const [taskSheetInitialType, setTaskSheetInitialType] = useState<TaskTypeValue>('task');
  const [addingPlan, setAddingPlan] = useState(false);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  const [goalFormOpen, setGoalFormOpen] = useState(false);
  /** The goal form's subject: a goal to edit, or a new one (for a plan that has none, when it names one). */
  const [goalForm, setGoalForm] = useState<{ goalId?: string; forPlanId?: string }>({});
  /** The goal a new plan or routine is being added to. */
  const [addPlanGoalId, setAddPlanGoalId] = useState<string | null>(null);
  const [addRoutineGoalId, setAddRoutineGoalId] = useState<string | null>(null);
  const [adaptingMilestoneId, setAdaptingMilestoneId] = useState<string | null>(null);
  // Resolved from the live schedule rather than captured at open time, so the
  // sheet reflects any edit made underneath it.
  const adaptingMilestone = adaptingMilestoneId ? (schedule.milestones ?? []).find((m) => m.id === adaptingMilestoneId) ?? null : null;
  const adaptingMilestonePlan = adaptingMilestone ? schedule.plans.find((p) => p.id === adaptingMilestone.planId) ?? null : null;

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
  /** The session's current step: its name, and its planned length when it's timed. */
  const focusStep = (state: FocusState): { name: string; targetMs: number | null } => {
    const task = schedule.activities[state.day as DayKey]?.find((t) => t.id === state.taskId);
    const stepId = currentStepId(state);
    const item = task && stepId ? focusItems(task, plansById).find((i) => i.id === stepId) : undefined;
    const minutes = task && !task.allDay && item ? stepTarget(item, currentTargets(item, task.id, schedule.progressionSteps)) : null;
    return { name: item?.task ?? '', targetMs: minutes != null ? minutes * 60_000 : null };
  };
  // Focus mode: device-local, restored on launch if a session from today is open.
  const focus = useFocusSession(
    (state) => {
      const task = schedule.activities[state.day as DayKey]?.find((t) => t.id === state.taskId);
      return task ? `Back to ${task.title}` : 'Back to it';
    },
    (state) => focusStep(state).targetMs,
  );
  const focusShowing = focus.open && !!focus.state;
  // The Lock Screen timer, and the screen staying on while focus is open.
  useFocusActivity(focus.state, focus.open, ready, (state) => {
    const task = schedule.activities[state.day as DayKey]?.find((t) => t.id === state.taskId);
    if (!task) return null;
    const step = focusStep(state);
    return { title: task.title, step: step.name, stepTargetMs: step.targetMs };
  });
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

  const reopenFocus = focus.reopen;
  // Taps on the home-screen / Lock Screen widget: planr://task/<id>?date=…
  // opens that task's detail (or the run's: its row carries the session id), planr://today opens Today. The focus timer's is
  // planr://focus, which shows the running session again.
  useEffect(() => {
    if (!ready) return undefined;
    const open = (url: string | null | undefined) => {
      if (url && /^planr:\/\/focus\b/.test(url)) {
        reopenFocus();
        return;
      }
      const match = url ? /^planr:\/\/(task|today)(?:\/([^?#]+))?(?:\?date=(\d{4}-\d{2}-\d{2}))?/.exec(url) : null;
      if (!match) return;
      setActiveTab(0);
      showGoalsList();
      const [, kind, id, dateISO] = match;
      if (kind !== 'task' || !id || !dateISO) return;
      const day = JS_DAYS[new Date(`${dateISO}T00:00:00`).getDay()];
      const taskId = decodeURIComponent(id);
      setActiveDay(day);
      if (scheduleRef.current.sessions?.some((session) => session.id === taskId)) {
        setSessionDetailId(taskId);
        return;
      }
      // The widget may predate a delete: a task that's gone just lands on Today.
      if (!scheduleRef.current.activities[day]?.some((task) => task.id === taskId)) return;
      setSubtasksRef({ id: taskId, day, dateISO });
    };
    void Linking.getInitialURL().then(open);
    const sub = Linking.addEventListener('url', ({ url }) => open(url));
    return () => sub.remove();
  }, [ready, reopenFocus]);
  const [entryTracker, setEntryTracker] = useState<ProgressTracker | null>(null);
  // The log sheet outlives entryTracker by its dismissal, so it keeps the last
  // tracker's labels while it slides away rather than flashing "Value".
  const lastEntryTracker = useRef<ProgressTracker | null>(null);
  if (entryTracker) lastEntryTracker.current = entryTracker;
  const entrySheetTracker = entryTracker ?? lastEntryTracker.current;
  const openTracking =
    activeTab !== 8 || !trackingPage
      ? undefined
      : trackingPage.kind === 'tracker'
        ? schedule.progressTrackers.find((t) => t.id === trackingPage.id)
        : schedule.categories.find((c) => c.id === trackingPage.id);
  /** Edit goes back to the tracker, the tracker to the list. */
  const closeTrackingPage = () => setTrackingPage((p) => (p?.kind === 'tracker' && p.editing ? { kind: 'tracker', id: p.id } : null));
  // Quick log for a counted task tapped in the Any time list. Same
  // keep-the-last-labels trick as the tracker sheet above.
  const [logTask, setLogTask] = useState<{ task: Task; dateISO: string } | null>(null);
  const lastLogTask = useRef<{ task: Task; dateISO: string } | null>(null);
  if (logTask) lastLogTask.current = logTask;
  const logSheet = logTask ?? lastLogTask.current;
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [taskDeleteRequest, setTaskDeleteRequest] = useState<TaskDeleteRequest | null>(null);
  const [toastState, setToastState] = useState<ToastState | null>(null);
  const toast = toastState?.message ?? null;
  /**
   * Accepts a bare string, or a shape with an action so a destructive change
   * can offer "Undo".
   */
  const setToast = useCallback((next: string | ToastState | null) => {
    setToastState(next === null ? null : typeof next === 'string' ? { message: next } : next);
  }, []);
  // A milestone whose targets are all met completes itself, with Undo.
  useMilestoneAutoComplete(schedule, setSchedule, ready, setToast);
  // One block, one task: duplicates of the same block are combined, with Undo.
  const notifyCombined = useCallback((message: string, onUndo: () => void) => {
    setToast({ message, actionLabel: 'Undo', onAction: () => { onUndo(); setToast(null); } });
  }, [setToast]);
  useCombineDuplicates(schedule, setSchedule, ready && synced, notifyCombined);
  const [initialNoteId, setInitialNoteId] = useState<string | null>(null);

  const activeTourId: TourId | null =
    activeTab === 0 ? 'today' : activeTab === 1 ? 'plans' : activeTab === 2 ? 'routine' : activeTab === 8 ? 'tracking' : null;
  // A tour points at the tab's page, so it waits while a sheet, dialog or
  // detail page covers it — e.g. "Add plan" from the create menu opens the
  // Goals tab and its sheet together. (The web shell starts it on the tab alone.)
  const pageCovered =
    focusShowing ||
    !!selectedPlanId ||
    !!selectedGoalId ||
    !!subtasksRef ||
    !!detailRitualId ||
    taskSheetOpen ||
    addingPlan ||
    !!editingPlanId ||
    !!entryTracker ||
    goalFormOpen ||
    !!addRoutineGoalId ||
    !!adaptingMilestoneId ||
    ritualAddOpen ||
    !!editRitualId ||
    templatesOpen ||
    wallpaperOpen ||
    !!missedSheet ||
    !!quickRetimeTarget ||
    dayActionsOpen ||
    !!confirmState ||
    !!taskDeleteRequest ||
    !!dayClearRequest;
  // A tab's tour explains what's on it, so it waits until there is something
  // there: on an empty tab the empty state's own button is the guidance, and
  // the tour's full-screen layer only swallowed the first tap on it.
  const tourTabHasContent =
    activeTab === 0
      ? DAYS.some((day) => (schedule.activities[day] ?? []).length > 0)
      : activeTab === 1
        ? listedPlans(schedule.plans).length > 0
        : activeTab === 2
          ? (schedule.routines ?? []).length > 0
          : activeTab === 8
            ? schedule.progressTrackers.length > 0
            : false;
  const tour = useCoachTour(activeTourId ?? 'none', { enabled: activeTourId !== null && tourTabHasContent && !pageCovered, delayMs: 1200 });
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;

  useEffect(() => {
    if (!ready) return;
    // stamp: false — this is deterministic housekeeping both devices compute
    // identically from the date. Recording it as an edit would let a device
    // that was merely left open outrank one that actually did work.
    setSchedule((prev) => resetStaleCompletions(prev, todayDate), { stamp: false });
  }, [todayDate, ready, setSchedule]);

  // A finished plan week may bring one suggestion for the next (lib/runAdjustments).
  // Returns the same schedule when there's nothing to ask, so this is free most days.
  useEffect(() => {
    if (!ready) return;
    setSchedule((prev) => evaluateFinishedWeeks(prev, todayDate, new Date().toISOString()));
  }, [todayDate, ready, setSchedule]);

  // Apple Health: once connected, runs recorded since the earliest run plan
  // started fill in their sessions, on launch, on every return to the app and
  // right after connecting. applyHealthRuns skips workouts already logged.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const sync = async () => {
      if (!(await isHealthConnected())) return;
      const starts = scheduleRef.current.plans.map((p) => p.generator?.inputs.startISO).filter((d): d is string => !!d).sort();
      if (starts.length === 0) return;
      const runs = await readRunsSince(new Date(`${starts[0]}T00:00:00`).getTime());
      if (cancelled || runs.length === 0) return;
      setSchedule((prev) => applyHealthRuns(prev, runs, new Date().toISOString()).schedule);
    };
    sync();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    const off = onHealthConnectionChange((connected) => {
      if (connected) sync();
    });
    return () => {
      cancelled = true;
      sub.remove();
      off();
    };
  }, [ready, setSchedule]);

  useEffect(() => {
    const current = todayISO();
    if (todayDate !== current) {
      setTodayDate(current);
      return;
    }
    const now = new Date();
    const msUntilMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
    const id = setTimeout(() => setTodayDate(todayISO()), msUntilMidnight);
    return () => clearTimeout(id);
  }, [todayDate]);

  // iOS suspends JS timers in the background, so the midnight timer above
  // can't be relied on across a night away — re-check on every foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setTodayDate(todayISO());
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!toast) return;
    // A toast with an action (Undo) stays long enough to read and reach for it.
    const id = setTimeout(() => setToast(null), toastState?.actionLabel ? 5000 : 2200);
    return () => clearTimeout(id);
  }, [toastState, toast, setToast]);

  const plansById = useMemo(() => new Map(schedule.plans.map((plan) => [plan.id, plan])), [schedule.plans]);

  // Every milestone's success-metric tracker, keyed by tracker id, with its
  // live health/pace already computed — the Tracking tab's view of the same
  // relationship PlanDetailView shows. The still-relevant, earliest-in-roadmap
  // milestone wins when a tracker gates several.
  const milestoneByTrackerId = useMemo(() => {
    const map = new Map<string, { milestone: Milestone; state: MilestoneState }>();
    for (const m of schedule.milestones ?? []) {
      const trackerId = m.linkedTrackers?.[0];
      if (!trackerId) continue;
      const existing = map.get(trackerId);
      if (existing) {
        const existingDone = existing.milestone.status === 'completed';
        const candidateDone = m.status === 'completed';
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
    haptic('medium');
    // One undo entry, because clearDay is a single updater — so "Undo"
    // restores the whole day rather than the last task of it.
    setToast({
      message: `Cleared ${total} ${total === 1 ? 'task' : 'tasks'} from ${label}`,
      actionLabel: 'Undo',
      onAction: () => {
        undo();
        setToast(null);
        haptic('light');
      },
    });
  }

  /** One-tap increment from the Tracking page — just another entry on today's date. */
  const handleLogTrackerAmount = useCallback(
    (trackerId: string, planId: string, value: number) => {
      setSchedule((prev) => ({
        ...prev,
        metricEntries: [...prev.metricEntries, { id: uid(), planId, trackerId, value, date: todayISO() }],
      }));
    },
    [setSchedule],
  );

  const handleDeleteEntry = useCallback(
    (entryId: string) => {
      setSchedule((prev) => ({
        ...prev,
        metricEntries: prev.metricEntries.filter((entry) => entry.id !== entryId),
      }));
    },
    [setSchedule],
  );

  /** Persist a category created from inside the task sheet; returns its id. */
  const handleCreateCategory = useCallback(
    (draft: CategoryDraft) => {
      const id = `cat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      setSchedule((prev) => ({ ...prev, categories: [...prev.categories, { id, ...draft }] }));
      return id;
    },
    [setSchedule],
  );

  const handleSetCategorySubtaskFields = useCallback((id: string, fields: SubtaskFieldKey[] | undefined) => {
    setSchedule((prev) => ({ ...prev, categories: setCategorySubtaskFields(prev.categories, id, fields) }));
  }, [setSchedule]);

  const categoryMap = useMemo(() => categoriesById(schedule.categories), [schedule.categories]);

  const taskEffectiveItemCount = useCallback(
    (task: Task) => {
      const linkedPlan = task.planId ? plansById.get(task.planId) ?? null : null;
      return getTaskSubtaskSummary(task, linkedPlan).totalCount;
    },
    [plansById],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const weekDates = useMemo(() => getWeekDates(weekOffset), [weekOffset, todayDate]);
  const weekLabel = weekDates[2].date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const activeDateISO = useMemo(() => {
    const found = weekDates.find((item) => item.day === activeDay);
    return found ? localISODate(found.date) : todayISO();
  }, [activeDay, weekDates]);
  const activeVacation = vacationOn(schedule.preferences?.vacations, activeDateISO);

  const dayTasksView = useMemo(
    () => selectDayTasks(schedule, activeDateISO, activeDay, todayISO()),
    [schedule, activeDateISO, activeDay, todayKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const visiblePlans = listedPlans(schedule.plans);
  // A plan converted to a routine has no page, so it can't be the open one.
  const selectedPlan = visiblePlans.find((p) => p.id === selectedPlanId) ?? null;
  const selectedGoal = activeTab === 1 ? ((schedule.goals ?? []).find((g) => g.id === selectedGoalId) ?? null) : null;
  const taskSheetActiveDays = useMemo(() => {
    if (taskSheetMode !== 'edit' || !taskSheetTask) return [activeDay];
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

  // Counts cover tracked work only. dayTasksView keeps commitments — it drives
  // the rendered day list, which does show them.
  const dayTracked = useMemo(() => dayTasksView.filter(isTrackedTask), [dayTasksView]);
  // Runs count like tasks; a skipped one is off the day's list.
  const daySessions = sessionsForDate(schedule, activeDateISO).filter((s) => s.status !== 'skipped');
  const dayDone =
    dayTracked.filter((task) => isTaskCompleted(task, taskEffectiveItemCount(task))).length +
    daySessions.filter((s) => s.status === 'done').length;
  const needsAttention = useMemo(() => {
    // trackingType-aware — a half-logged quantity routine must still count as
    // unfinished here, or its at-risk warning is silently suppressed.
    const doneRitualIds = completedRitualIdsOn(routineData.rituals, routineData.ritualCompletions, todayISO());
    return selectNeedsAttention(schedule, todayISO(), todayKey, doneRitualIds);
  }, [schedule, todayKey, routineData]);
  const openConfirm = useCallback((state: ConfirmState) => setConfirmState(state), []);

  function openCreateSheet(initialPlanId?: string | null, initialType: TaskTypeValue = 'task', initialRoutineId?: string | null, initialGoalId?: string | null) {
    // Opened from nowhere in particular: the only goal there is, while nothing is scheduled yet.
    const start = initialPlanId || initialRoutineId || initialGoalId ? {} : placeForNewTask(scheduleRef.current);
    setTaskSheetPlanId(initialPlanId ?? start.planId ?? null);
    setTaskSheetGoalId(initialGoalId ?? start.goalId ?? null);
    // From Today, a task starts on the day in view; anywhere else, today.
    setTaskSheetDateISO(activeTab === 0 && activeDateISO > todayISO() ? activeDateISO : todayISO());
    setTaskSheetRoutineId(initialRoutineId ?? null);
    setTaskSheetFill(null);
    setTaskSheetTask(null);
    setTaskSheetMode('create');
    setTaskSheetInitialType(initialType);
    setTaskSheetOpen(true);
  }

  const openEditSheet = useCallback(
    (task: Task, dateISO?: string, initialPage?: 'details') => {
      const template = DAYS.flatMap((day) => scheduleRef.current.activities[day] ?? []).find((item) => item.id === task.id) ?? task;
      setTaskSheetTask(template);
      setTaskSheetPlanId(template.planId);
      setTaskSheetDateISO(dateISO ?? activeDateISO);
      setTaskSheetInitialPage(initialPage);
      setTaskSheetInitialType(template.taskType ?? 'task');
      setTaskSheetMode('edit');
      setTaskSheetFill(null);
      setTaskSheetOpen(true);
    },
    [activeDateISO],
  );

  function closeTaskSheet() {
    setTaskSheetOpen(false);
    setTaskSheetTask(null);
    setTaskSheetFill(null);
    setTaskSheetPlanId(null);
    setTaskSheetRoutineId(null);
    setTaskSheetGoalId(null);
    setTaskSheetDateISO('');
    setTaskSheetInitialPage(undefined);
  }

  function handleTaskSheetSave(data: TaskSave) {
    if (data.taskId && data.scope === 'occurrence' && taskSheetDateISO && taskSheetTask) {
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
    if (dateISO) setTodayDate(todayISO());
    setSchedule(toggleTaskOn(day, taskId, allSubtaskIds));
  }

  function handleToggleSubtask(taskId: string, subtaskId: string, day: DayKey = activeDay, dateISO?: string) {
    if (dateISO && dateISO !== todayISO()) return;
    // Today's bucket comes from the date, not the todayKey state: that state
    // only rolls over when the app reports it is active again, so a tap made
    // right after reopening on a new day would land on yesterday's copy.
    if (dateISO) day = dayKeyOfISO(dateISO);
    // …and the screen rolls over with the tap (a no-op on the same day).
    if (dateISO) setTodayDate(todayISO());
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
    if (dateISO) setTodayDate(todayISO());
    setSchedule(toggleSlotOn(day, taskId, slotIndex));
  }

  function handleMarkTaskMissed(taskId: string, allSubtaskIds: string[], day: DayKey = activeDay, dateISO?: string) {
    if (dateISO && dateISO !== todayISO()) return;
    // Today's bucket comes from the date, not the todayKey state: that state
    // only rolls over when the app reports it is active again, so a tap made
    // right after reopening on a new day would land on yesterday's copy.
    if (dateISO) day = dayKeyOfISO(dateISO);
    // …and the screen rolls over with the tap (a no-op on the same day).
    if (dateISO) setTodayDate(todayISO());
    setSchedule(markMissedOn(day, taskId, allSubtaskIds));
  }

  /** Every step is done and the user asked to end the task: today is its last day. */
  function handleFinishTask(taskId: string) {
    haptic('medium');
    setSchedule(finishTaskAfter(taskId, todayISO()));
    setToast('Task finished');
  }

  /** Push a task to the next free slot later today. */
  function handleSnoozeTaskLater(taskId: string, day: DayKey = activeDay, dateISO?: string) {
    // Only today is editable — deferring a past/future occurrence is meaningless.
    if (dateISO && dateISO !== todayISO()) return;
    // Today's bucket comes from the date, not the todayKey state: that state
    // only rolls over when the app reports it is active again, so a tap made
    // right after reopening on a new day would land on yesterday's copy.
    if (dateISO) day = dayKeyOfISO(dateISO);
    // …and the screen rolls over with the tap (a no-op on the same day).
    if (dateISO) setTodayDate(todayISO());
    const task = (schedule.activities[day] ?? []).find((t) => t.id === taskId);
    if (!task) return;
    const patch = snoozeTaskLater(task);
    // No room left later today — say so rather than silently doing nothing.
    if (!patch.startTime) {
      haptic('light');
      setToast('No room left today — try tomorrow');
      return;
    }
    haptic('medium');
    setSchedule((prev) => ({
      ...prev,
      activities: {
        ...prev.activities,
        [day]: (prev.activities[day] ?? []).map((t) => (t.id === taskId ? { ...t, ...patch } : t)),
      },
    }));
    setToast(`Moved to ${formatDisplayTime(patch.startTime)}`);
  }

  /** Mark this date's occurrence skipped (or restore it). */
  function handleSkipOccurrence(taskId: string, dateISO?: string) {
    const date = dateISO ?? todayISO();
    const isSkipped = DAYS.some((day) => (schedule.activities[day] ?? []).some((t) => t.id === taskId && t.exceptions?.[date]?.skipped));
    haptic('medium');
    // `{ skipped: false }` un-skips while preserving any other per-date edits.
    setSchedule(setTaskException(taskId, date, { skipped: !isSkipped }));
    setToast(isSkipped ? 'Restored this day' : 'Skipped this day');
  }

  /** Writes `note` rather than the per-date `description` override (same as the web). */
  function handleSaveDayNote(taskId: string, note: string, dateISO?: string) {
    haptic('light');
    setSchedule(setTaskException(taskId, dateISO ?? todayISO(), { note }));
  }

  function requestDeleteTask(taskId: string, sourceDay: DayKey = activeDay) {
    setTaskDeleteRequest({ taskId, sourceDay });
  }

  /**
   * Removal scopes only — the confirm overlay is a single-choice dialog, and
   * the dated skip lives on the task detail page ("Skip this day").
   */
  function performTaskDelete(scope: TaskRemovalScope) {
    if (!taskDeleteDetails) return;
    const snapshot = createTaskDeleteSnapshot(schedule, taskDeleteDetails.task.id, taskDeleteDetails.sourceDay, scope);
    setSchedule(applyTaskDelete(snapshot));
    setTaskDeleteRequest(null);
    setToast(`Deleted "${taskDeleteDetails.task.title}"`);
  }

  function handleAddRitual(data: Omit<Ritual, 'id'>) {
    setSchedule(addRoutine(data));
  }

  function handleUpdateRitual(id: string, data: Omit<Ritual, 'id'>) {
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
      title: 'Delete routine?',
      description: ritual?.title ? `"${ritual.title}" will be removed from your daily practice.` : 'This routine will be removed from your daily practice.',
      confirmLabel: 'Delete',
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
      return session.status === 'done' ? undoSessionDone(prev, sessionId, stampNow()) : markSessionDone(prev, sessionId, stampNow());
    });
  }

  function handleCreateRunPlan(inputs: RunPlanInputs, createGoal: boolean) {
    const { schedule: next, planId } = createRunPlan(schedule, inputs, { createGoal }, stampNow());
    setSchedule(() => next);
    setRunSetupOpen(false);
    showPlan(planId);
    setToast('Plan created');
  }

  function handleDeletePlan(planId: string) {
    const plan = schedule.plans.find((item) => item.id === planId);
    openConfirm({
      title: 'Delete plan?',
      description: keptRoutineDeletionCopy(schedule, planId) ?? (plan?.title ? `"${plan.title}" and its linked tasks, trackers, and entries will be deleted.` : 'This plan and linked data will be deleted.'),
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => {
        setSchedule((current) => deletePlan(current, planId, todayISO()));
        setSelectedPlanId((current) => (current === planId ? null : current));
      },
    });
  }

  /**
   * Clear every row on "Needs attention" — dismissal only, so analytics stay
   * honest. The undo restores `preferences` wholesale.
   */
  function handleClearAttention() {
    const cleared = dismissibleCount(needsAttention);
    if (cleared === 0) return;
    const previous = schedule.preferences;
    setSchedule((prev) => dismissAllAttention(prev, needsAttention, todayISO()));
    setToast({
      message: `Cleared ${cleared} item${cleared === 1 ? '' : 's'}`,
      actionLabel: 'Undo',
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
      actionLabel: 'Undo',
      onAction: () => {
        undo();
        haptic('light');
      },
    });
  }

  /**
   * Save from the quick retime sheet — a per-date exception, diffed against
   * the raw template so an edit that matches it writes no exception at all.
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
      message: 'Time updated',
      actionLabel: 'Undo',
      onAction: () => {
        undo();
        haptic('light');
      },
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
      message: 'Dismissed',
      actionLabel: 'Undo',
      onAction: () => setSchedule((prev) => ({ ...prev, preferences: previous })),
    });
  }

  /** Back to the list of goals, from a goal or a plan. */
  function showGoalsList() {
    setSelectedPlanId(null);
    setSelectedGoalId(null);
  }

  function showPlan(planId: string) {
    setSelectedGoalId(null);
    setSelectedPlanId(planId);
    setActiveTab(1);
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

  function openGoalForm(subject: { goalId?: string; forPlanId?: string }) {
    setGoalForm(subject);
    setGoalFormOpen(true);
  }

  /** A plan with no goal: pick one it can join, or make the first. */
  function addGoalToPlan(planId: string) {
    if ((schedule.goals ?? []).length > 0) setEditingPlanId(planId);
    else openGoalForm({ forPlanId: planId });
  }

  function addPlanTo(goalId: string | null) {
    setAddPlanGoalId(goalId);
    setAddingPlan(true);
  }

  function handleDeleteGoal(goalId: string) {
    const goal = schedule.goals?.find((item) => item.id === goalId);
    openConfirm({
      title: 'Delete goal?',
      description: goal?.title
        ? `"${goal.title}" will be deleted. Linked plans, trackers and routines are kept, but no longer tied to this goal.`
        : 'This goal will be deleted. Linked plans, trackers and routines are kept, but no longer tied to this goal.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => setSchedule((prev) => deleteGoal(prev, goalId)),
    });
  }

  // Tracking lists a tracker's whole history, so a stray tap there asks first.
  function confirmDeleteEntry(entryId: string) {
    openConfirm({
      title: 'Delete entry?',
      description: 'The logged value will be permanently removed.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => handleDeleteEntry(entryId),
    });
  }

  function handleDeleteTracker(trackerId: string) {
    const tracker = schedule.progressTrackers.find((t) => t.id === trackerId);
    if (!tracker) return;
    openConfirm({
      title: 'Delete tracker?',
      description: `"${tracker.title}" will be deleted. ${deleteTrackerNote(schedule, trackerId)}`,
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => setSchedule((prev) => deleteTrackers(prev, [trackerId])),
    });
  }

  function handleDeleteLinkedTask(task: Task, activeDays: DayKey[]) {
    requestDeleteTask(task.id, activeDays[0] ?? activeDay);
  }

  function handleDeleteTaskSlot(task: Task, day: DayKey, slotIndex: number) {
    setSchedule(removeTaskSlot(task.id, day, slotIndex));
    haptic('medium');
    setToast('Time removed');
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
      title: 'Delete milestone?',
      description: milestone?.title ? `"${milestone.title}" will be removed from the roadmap.` : 'This milestone will be removed from the roadmap.',
      confirmLabel: 'Delete',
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

  function handleMoveMilestone(id: string, direction: 'up' | 'down') {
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
      const own = (prev.milestones ?? [])
        .filter((item) => item.planId === existing.planId)
        .map((item) =>
          item.id === id
            ? {
                ...item,
                status: 'completed' as const,
                actualCompletedDate: todayISO(),
                completionStatus: 'completed' as const,
                completedDate: todayISO(),
                updatedAt: new Date().toISOString(),
              }
            : item,
        );
      return { ...prev, milestones: [...other, ...normalizeMilestoneTimeline(own, plan?.startDate)] };
    });
  }

  function handleCreateNote(input: Partial<Pick<Note, 'title' | 'body' | 'tags'>> = {}) {
    const now = new Date().toISOString();
    const note: Note = { id: uid(), title: input.title ?? '', body: input.body ?? '', tags: input.tags ?? [], createdAt: now, updatedAt: now };
    setSchedule((prev) => ({ ...prev, notes: [note, ...(prev.notes ?? [])] }));
    return note.id;
  }

  function handleUpdateNote(id: string, patch: Partial<Pick<Note, 'title' | 'body' | 'pinned' | 'tags' | 'linkedTaskIds' | 'linkedPlanIds'>>) {
    setSchedule((prev) => ({ ...prev, notes: (prev.notes ?? []).map((note) => (note.id === id ? { ...note, ...patch, updatedAt: new Date().toISOString() } : note)) }));
  }

  function handleDeleteNote(id: string) {
    setSchedule((prev) => ({ ...prev, notes: (prev.notes ?? []).filter((note) => note.id !== id) }));
  }

  const handleInitialNoteOpened = useCallback(() => setInitialNoteId(null), []);

  const notesLinkableTasks = useMemo(() => {
    const byId = new Map<string, Task>();
    for (const day of DAYS) for (const task of schedule.activities[day] ?? []) if (!byId.has(task.id)) byId.set(task.id, task);
    return Array.from(byId.values());
  }, [schedule.activities]);

  function handleCreateTaskFromNote(input: CreateTaskFromNoteInput): string | undefined {
    const current = scheduleRef.current;
    const note = current.notes.find((item) => item.id === input.noteId);
    const plan = planForNoteTask(current, note?.linkedTaskIds ?? [], input.planId);
    // With nothing but converted plans there is none to join, and it stays loose.
    if (!plan && current.plans.length === 0) {
      setToast('Create a plan first');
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
        description: 'Created from note',
        ...quickTaskTimeRange(),
        categoryId: plan ? ensureCategoryIn(categoryDraft, plan.emoji) : '',
        planId: plan?.id ?? '',
        ...(plan ? constrainTaskToPlanWindow({}, plan) : {}),
        taskType: 'task',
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
    setToast('Added to Today');
    return id;
  }

  // Android back walks out of the in-page detail views the way their own back
  // buttons do. Sheets and full-screen modals handle back themselves.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // Back leaves focus but keeps the session, like its own close button.
      if (focusShowing) {
        focus.hide();
        return true;
      }
      if (detailRitualId) {
        setDetailRitualId(null);
        return true;
      }
      if (subtasksRef) {
        setSubtasksRef(null);
        return true;
      }
      if (selectedPlanId) {
        setSelectedPlanId(null);
        return true;
      }
      if (selectedGoalId) {
        setSelectedGoalId(null);
        return true;
      }
      if (openTracking) {
        closeTrackingPage();
        return true;
      }
      if (activeTab === 5 || activeTab === 6) {
        setActiveTab(4);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [detailRitualId, subtasksRef, selectedPlanId, selectedGoalId, activeTab, openTracking, focusShowing, focus]);

  const renderTaskList = (allTasks: Task[], day: DayKey, dateISO: string, emptyAction?: () => void, editMode = true) => {
    // All-day tasks hold the day: they leave the rows for a strip above them.
    const { allDay: allDayItems, timed: tasks } = splitAllDay(allTasks, plansById, categoryMap, dateISO);
    // A task scheduled at several times appears as its own entry at each time —
    // expand multi-slot tasks into per-slot rows, ordered chronologically.
    const rows = tasks
      .flatMap((task) => {
        const slots = getSlots(task);
        return slots.length > 1 ? slots.map((_, i) => ({ task, slotIndex: i as number | undefined })) : [{ task, slotIndex: undefined as number | undefined }];
      })
      .sort((a, b) => {
        const at = getSlots(a.task)[a.slotIndex ?? 0]?.startTime ?? '';
        const bt = getSlots(b.task)[b.slotIndex ?? 0]?.startTime ?? '';
        const am = parseTimeToMinutes(at);
        const bm = parseTimeToMinutes(bt);
        return toScheduleDayMinutes(am ?? 0) - toScheduleDayMinutes(bm ?? 0);
      });

    // Two tasks sharing a `mergeGroupId` share one row. Only single rows keep
    // the progress-spine isCurrent/isPast treatment below.
    const mergePairs = findMergePairs(rows);
    const partnerOf = new Map<(typeof rows)[number], (typeof rows)[number]>();
    for (const [a, b] of mergePairs.values()) {
      partnerOf.set(a, b);
      partnerOf.set(b, a);
    }
    const consumedRows = new Set<(typeof rows)[number]>();
    const groupedRows: Array<{ kind: 'single'; row: (typeof rows)[number] } | { kind: 'merged'; primary: (typeof rows)[number]; partner: (typeof rows)[number] }> = [];
    for (const row of rows) {
      if (consumedRows.has(row)) continue;
      const partner = partnerOf.get(row);
      if (partner) {
        consumedRows.add(row);
        consumedRows.add(partner);
        groupedRows.push({ kind: 'merged', primary: row, partner });
      } else {
        groupedRows.push({ kind: 'single', row });
      }
    }

    // Progress spine, today only: currentKey = the row whose slot window
    // contains "now"; pastKeys = every row whose slot has already elapsed.
    const rowKeyOf = (task: Task, slotIndex?: number) => (slotIndex != null ? `${task.id}:${slotIndex}` : task.id);
    let currentKey: string | null = null;
    const pastKeys = new Set<string>();
    if (dateISO === todayISO()) {
      const nowSched = toScheduleDayMinutes(nowMinutes);
      for (const { task, slotIndex } of rows) {
        const s = getSlots(task)[slotIndex ?? 0];
        const sm = parseTimeToMinutes(s?.startTime ?? '');
        const em = parseTimeToMinutes(s?.endTime ?? '');
        if (sm == null || em == null) continue;
        const start = toScheduleDayMinutes(sm);
        let end = toScheduleDayMinutes(em);
        if (end <= start) end += 24 * 60; // spans midnight
        const key = rowKeyOf(task, slotIndex);
        if (nowSched >= end) pastKeys.add(key);
        if (currentKey == null && isTrackedTask(task) && nowSched >= start && nowSched < end) {
          const done = slotIndex != null ? (task.completedSlotIndices ?? []).includes(slotIndex) : !!task.completed;
          // Per-phase, not whole-task.
          const rowMissed = slotIndex != null ? (task.missedSlotIndices ?? []).includes(slotIndex) : !!task.missed;
          if (!done && !rowMissed) currentKey = key;
        }
      }
    }

    // Run sessions join the same timeline, slotted in by start time; any-time ones go last.
    type Entry = { kind: 'task'; entry: (typeof groupedRows)[number]; at: number } | { kind: 'session'; session: Session; at: number };
    const entryStart = (entry: (typeof groupedRows)[number]) => {
      const row = entry.kind === 'merged' ? entry.primary : entry.row;
      const m = parseTimeToMinutes(getSlots(row.task)[row.slotIndex ?? 0]?.startTime ?? '');
      return toScheduleDayMinutes(m ?? 0);
    };
    const entries: Entry[] = [
      ...groupedRows.map((entry) => ({ kind: 'task' as const, entry, at: entryStart(entry) })),
      ...sessionsForDate(schedule, dateISO).map((session) => {
        const m = session.startTime ? parseTimeToMinutes(session.startTime) : null;
        return { kind: 'session' as const, session, at: m == null ? Number.POSITIVE_INFINITY : toScheduleDayMinutes(m) };
      }),
    ].sort((a, b) => a.at - b.at);

    const showEmpty = entries.length === 0 && allDayItems.length === 0;

    return (
      <View>
        <IOSAnytimeList
          items={allDayItems}
          routines={schedule.routines ?? []}
          isToday={dateISO === todayISO()}
          onToggle={(id, ids) => handleToggleTaskComplete(id, ids, day, dateISO)}
          onOpen={(task) => setSubtasksRef({ id: task.id, day, dateISO })}
          onLog={dateISO > todayISO() ? undefined : (task) => setLogTask({ task, dateISO })}
        />
        {showEmpty ? (
          <EmptyState
            icon={IconCalendar}
            title="Nothing scheduled"
            description="Add your first task for this day to start building your schedule."
            action={emptyAction ? { label: 'Add task', onClick: emptyAction } : undefined}
          />
        ) : (
          entries.map((item, i) => {
            const isFirst = i === 0;
            const isLast = i === entries.length - 1;
            if (item.kind === 'session') {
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
            if (entry.kind === 'merged') {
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
                    startTime: task.startTime ?? '',
                    endTime: task.endTime ?? '',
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
      </View>
    );
  };

  const content = (() => {
    if (!ready) {
      return (
        <View className="px-4 pt-6">
          <EmptyState icon={IconCalendar} title="Loading schedule" description="Preparing your local schedule and sync state." />
        </View>
      );
    }

    if (subtasksRef) {
      return (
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
            onEdit={
              subtasksTask
                ? (opts) => {
                    openEditSheet(subtasksTask, subtasksRef.dateISO, opts?.initialPage);
                    setSubtasksRef(null);
                  }
                : undefined
            }
            onFinishTask={(taskId) => {
              handleFinishTask(taskId);
              setSubtasksRef(null);
            }}
            onContinue={
              subtasksTask
                ? () => {
                    setMissedSheet({
                      task: subtasksTask,
                      plan: subtasksTask.planId ? plansById.get(subtasksTask.planId) ?? null : null,
                      dateISO: subtasksRef.dateISO,
                      daysAgo: Math.max(0, daysBetween(subtasksRef.dateISO, todayISO()) ?? 0),
                      stepsLeft: stepsLeft(subtasksTask),
                    });
                    setSubtasksRef(null);
                  }
                : undefined
            }
            presentation="page"
            dateISO={subtasksRef.dateISO}
            setLogs={schedule.setLogs}
            progressionSteps={schedule.progressionSteps}
            onSaveSetLog={(log) => setSchedule((prev) => upsertSetLog(prev, log))}
            suggestions={subtasksTask && subtasksRef.dateISO === todayISO() ? pendingProgressionsForTask(schedule, subtasksTask, todayISO()) : undefined}
            onDecideProgression={(suggestion, decision) => setSchedule((prev) => decideProgression(prev, suggestion, decision))}
            focusSession={
              focus.state && subtasksTask && focus.state.taskId === subtasksTask.id && focus.state.dateISO === subtasksRef.dateISO ? focus.state : null
            }
            onStartFocus={
              subtasksTask && subtasksRef.dateISO === todayISO() ? () => startFocusOn(subtasksTask, subtasksRef.day, subtasksRef.dateISO) : undefined
            }
            focusedSeconds={subtasksTask ? focusedSecondsOn(schedule.focusLogs, subtasksTask.id, subtasksRef.dateISO) : 0}
          />
        </ErrorBoundary>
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
            onOpenPlan={showPlan}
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
            onMarkRitualDone={(id) => handleMarkRitualDone(id, todayISO(), 100)}
            onUnmarkRitualDone={(id) => handleUnmarkRitualDone(id, todayISO())}
            onToast={setToast}
            onOpenWeekDraft={() => setWeekDraftOpen(true)}
            onReviewTask={(task) => openEditSheet(task)}
            onReviewDay={(day) => {
              setActiveDay(day);
              setActiveTab(0);
            }}
            onOpenTask={(taskId) => setSubtasksRef({ id: taskId, day: todayKey, dateISO: todayISO() })}
            nowMinutes={nowMinutes}
          />
        </ErrorBoundary>
      );
    }

    if (activeTab === 0) {
      return (
        <ErrorBoundary section name="Today list">
          <TourTarget id="today-timeline" className="gap-5 px-4 pt-5">
            <View className="rounded-2xl bg-white py-4 dark:bg-neutral-950">
              <View className="mb-3 flex-row items-center justify-between px-4">
                {/* Shrinks rather than pushing the week arrows off the card. */}
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} className="mr-2 min-w-0 flex-1 text-[20px] font-bold text-neutral-900 dark:text-white">
                  {weekLabel}
                </Text>
                <View className="shrink-0 flex-row items-center">
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => {
                      setWeekOffset(0);
                      setActiveDay(todayKey);
                    }}
                  >
                    Today
                  </Button>
                  <IconButton label="Previous week" variant="ghost" size="md" onPress={() => setWeekOffset((offset) => offset - 1)}>
                    <Icon icon={IconChevronLeft} size={18} strokeWidth={2} className={ICON_BUTTON_TONE.ghost} />
                  </IconButton>
                  <IconButton label="Next week" variant="ghost" size="md" onPress={() => setWeekOffset((offset) => offset + 1)}>
                    <Icon icon={IconChevronRight} size={18} strokeWidth={2} className={ICON_BUTTON_TONE.ghost} />
                  </IconButton>
                </View>
              </View>
              <View className="flex-row px-2">
                {weekDates.map(({ day, date }) => {
                  const isActive = day === activeDay;
                  const isToday = localISODate(date) === todayISO();
                  return (
                    <Pressable
                      key={day}
                      accessibilityRole="button"
                      accessibilityLabel={date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
                      accessibilityState={{ selected: isActive }}
                      onPress={() => setActiveDay(day)}
                      // gap/py tightened by the line-height added to the labels
                      // below, so the cell stays the same height at default size.
                      className={`flex-1 items-center gap-1 rounded-[14px] py-2.5 ${isActive ? 'bg-neutral-950 dark:bg-white' : ''}`}
                    >
                      <Text
                        className={`text-[12px] font-semibold leading-4 ${
                          isActive ? 'text-white opacity-60 dark:text-neutral-950' : isToday ? 'text-rose-500' : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {date.toLocaleDateString('en-US', { weekday: 'short' })}
                      </Text>
                      <Text
                        className={`text-[16px] font-bold leading-[24px] tabular-nums ${
                          isActive ? 'text-white dark:text-neutral-950' : isToday ? 'text-rose-500' : 'text-neutral-900 dark:text-white'
                        }`}
                      >
                        {date.getDate()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <PageHeading
              title={dayTitle(activeDateISO, todayISO())}
              subtitle={`${dayDone}/${dayTracked.length + daySessions.length} done`}
              actions={[
                ...(todayEditMode
                  ? [{ icon: IconPhoto, label: 'Lock screen wallpaper', onClick: () => { haptic('light'); setWallpaperOpen(true); } }]
                  : []),
                {
                  icon: todayEditMode ? IconCheck : IconEdit,
                  label: todayEditMode ? 'Done editing' : 'Edit day',
                  onClick: () => {
                    haptic('light');
                    setTodayEditMode((v) => !v);
                  },
                },
                {
                  icon: IconPlus,
                  label: 'Add task',
                  tour: 'new-item-button',
                  onClick: () => {
                    haptic('light');
                    openCreateSheet();
                  },
                },
              ]}
            />
            {activeVacation && (
              <VacationBanner
                vacation={activeVacation}
                isToday={activeDateISO === todayISO()}
                onEndEarly={() => { haptic('light'); setSchedule((prev) => endVacationEarly(prev, activeVacation.id, todayISO())); }}
                className="mb-3"
              />
            )}
            {activeDateISO === todayISO() && (
              <TodaySuggestionCard
                key={activeDateISO}
                schedule={schedule}
                setSchedule={setSchedule}
                hidden={todayEditMode}
                onToast={setToast}
                onEdit={(target) => {
                  if (target.kind === 'missed') setMissedSheet(target.missed);
                  else if (target.kind === 'task') openEditSheet(target.task);
                  else {
                    showPlan(target.planId);
                  }
                }}
              />
            )}
            {hasAnyTask && <SignInPrompt />}
            {renderTaskList(dayTasksView, activeDay, activeDateISO, () => openCreateSheet(), todayEditMode)}
          </TourTarget>
        </ErrorBoundary>
      );
    }

    if (activeTab === 1) {
      if (selectedPlan) {
        return (
          <ErrorBoundary section name="Plans">
            <PlanDetailView
              onOpenGoal={openGoal}
              onOpenSession={setSessionDetailId}
              onDecideAdjustment={(id, decision) => {
                setSchedule((prev) => decideAdjustment(prev, id, decision, todayISO(), stampNow()));
                setToast(decision === 'accepted' ? 'Plan updated' : 'Kept as planned');
              }}
              onUpdateRunInputs={(planId, patch) => {
                setSchedule((prev) => updateRunInputs(prev, planId, patch, todayISO(), stampNow()));
                setToast('Plan updated');
              }}
              onSetMilestoneLink={handleSetMilestoneLink}
              plan={selectedPlan}
              schedule={schedule}
              milestones={schedule.milestones ?? []}
              // The header above already shows the title and the edit/delete actions.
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
                setSchedule((prev) => addTracker(prev, { id: id ?? uid(), planId, title, type: 'number', unit: unit || undefined, goalDirection, goalValue, startingValue, dailyTarget, cadence }));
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
                  milestones: setMilestoneLink(prev, milestoneId, 'tracker', trackerId, true),
                }));
              }}
            />
          </ErrorBoundary>
        );
      }
      if (selectedGoal) {
        return (
          <ErrorBoundary section name="Goals">
            <GoalDetailView
              goal={selectedGoal}
              schedule={schedule}
              setSchedule={setSchedule}
              onEdit={() => openGoalForm({ goalId: selectedGoal.id })}
              onOpenPlan={setSelectedPlanId}
              onOpenRoutine={openGoalRoutine}
              onAddTask={() => openCreateSheet(null, 'task', null, selectedGoal.id)}
              onAddPlan={() => addPlanTo(selectedGoal.id)}
              onAddRoutine={() => setAddRoutineGoalId(selectedGoal.id)}
            />
          </ErrorBoundary>
        );
      }
      return (
        <ErrorBoundary section name="Goals">
          <TourTarget id="plans-list" className="gap-3 px-4 pt-5">
            <PageHeading
              title="Goals"
              actions={[
                { icon: IconTemplate, label: 'Browse templates', onClick: () => { haptic('light'); setTemplatesOpen(true); } },
                { icon: IconPlus, label: 'New goal', tour: 'new-item-button', onClick: () => { haptic('light'); openGoalForm({}); } },
              ]}
            />
            {visiblePlans.length === 0 && (schedule.goals ?? []).length === 0 ? (
              <EmptyState
                icon={IconTargetArrow}
                title="No goals yet"
                description="Say what you want, then add the plans and routines that get you there."
                action={{ label: 'New goal', onClick: () => openGoalForm({}) }}
                secondaryAction={{ label: 'Browse templates', onClick: () => setTemplatesOpen(true), icon: IconTemplate }}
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
          </TourTarget>
        </ErrorBoundary>
      );
    }

    if (activeTab === 2) {
      return (
        <ErrorBoundary section name="Routine">
          <TourTarget id="routine-view">
            <RitualView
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
          </TourTarget>
        </ErrorBoundary>
      );
    }

    if (activeTab === 5) {
      return (
        <ErrorBoundary section name="Settings">
          <SettingsView
            schedule={schedule}
            setSchedule={setSchedule}
            onClearData={clearData}
            onRestoreData={restoreData}
            onUpdatePreferences={(patch) => setSchedule((prev) => ({ ...prev, preferences: { ...prev.preferences, ...patch } }))}
            onClose={() => setActiveTab(4)}
          />
        </ErrorBoundary>
      );
    }

    if (activeTab === 6) {
      return (
        <ErrorBoundary section name="Notes">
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
            onOpenTask={(taskId) => {
              const task = notesLinkableTasks.find((item) => item.id === taskId);
              if (task) openEditSheet(task);
            }}
          />
        </ErrorBoundary>
      );
    }

    if (activeTab === 8) {
      return (
        <ErrorBoundary section name="Tracking">
          <TourTarget id="tracking-view">
            <TrackingView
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
              page={openTracking ? trackingPage : null}
              onPage={setTrackingPage}
              onNavigateToPlans={() => setActiveTab(1)}
            />
          </TourTarget>
        </ErrorBoundary>
      );
    }

    return null;
  })();

  // Task detail and Notes are full pages that own their scrolling and header.
  const fullPage = !!subtasksRef || activeTab === 6;
  const showBottomNav = activeTab !== 6 && !subtasksRef && !taskSheetOpen && !detailRitual && !focusShowing;

  const toastElement = toastState ? (
    <View
      pointerEvents="box-none"
      className="absolute inset-x-0 z-50 items-center px-4"
      style={{ bottom: Math.max(112, insets.bottom + 8 + 68 + 16), elevation: 12 }}
    >
      <View
        accessibilityLiveRegion="polite"
        className="flex-row items-center gap-4 rounded-full border border-neutral-800 bg-neutral-900 px-5 py-2.5 dark:border-white/[0.10] dark:bg-white"
      >
        <Text className="shrink text-[14px] font-semibold text-white dark:text-neutral-900">{toastState.message}</Text>
        {!!toastState.actionLabel && !!toastState.onAction && (
          <Pressable
            accessibilityRole="button"
            // Close first, so an action that shows its own message keeps it.
            onPress={() => { const act = toastState.onAction; setToast(null); act?.(); }}
            hitSlop={10}
            className="-mr-1 rounded-full bg-white/10 px-2.5 py-1 active:bg-white/20 dark:bg-neutral-900/10 dark:active:bg-neutral-900/20"
          >
            <Text className="text-[14px] font-bold text-white dark:text-neutral-900">{toastState.actionLabel}</Text>
          </Pressable>
        )}
      </View>
    </View>
  ) : null;

  return (
    <View className="flex-1 bg-[#F0F3F2] dark:bg-[#060807]">
      {fullPage ? (
        <View className="flex-1 bg-white dark:bg-neutral-950" style={{ paddingTop: insets.top }}>
          {outdated && <UpdateRequiredBanner className="mx-4 mt-2" />}
          {content}
        </View>
      ) : (
        <ScrollView
          ref={pageScrollRef}
          // A fresh scroll position per page, like navigating on the web.
          key={`${activeTab}:${selectedGoalId ?? ''}:${selectedPlanId ?? ''}:${openTracking ? `${openTracking.id}${trackingPage?.kind === 'tracker' && trackingPage.editing ? ':edit' : ''}` : ''}`}
          className="flex-1"
          contentContainerStyle={{ paddingTop: insets.top + 76, paddingBottom: 144 }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
        >
          {outdated && <UpdateRequiredBanner className="mx-4 mb-1" />}
          {content}
        </ScrollView>
      )}

      {!fullPage && (
        <IOSHeader
          title={
            selectedPlan
              ? selectedPlan.title
              : selectedGoal
                ? selectedGoal.title
              : openTracking
                ? openTracking.title
              : activeTab === 0
                ? 'Today'
                : activeTab === 1
                  ? 'Goals'
                  : activeTab === 2
                    ? 'Routine'
                    : activeTab === 8
                      ? 'Tracking'
                      : activeTab === 5
                        ? 'Settings'
                        : 'Overview'
          }
          brand={isMainTab && !selectedPlan && !selectedGoal}
          onMenu={() => {
            haptic('light');
            setMenuOpen(true);
          }}
          onBack={selectedPlan ? () => setSelectedPlanId(null) : selectedGoal ? showGoalsList : openTracking ? closeTrackingPage : !isMainTab ? () => setActiveTab(lastMainTabRef.current) : undefined}
          actions={
            selectedPlan
              ? [
                  {
                    icon: IconTrash,
                    label: 'Delete plan',
                    destructive: true,
                    onClick: () => {
                      haptic('light');
                      handleDeletePlan(selectedPlan.id);
                    },
                  },
                  {
                    icon: isPlanRunning(selectedPlan) ? IconPlayerPause : IconPlayerPlay,
                    label: isPlanRunning(selectedPlan) ? 'Pause plan' : 'Resume plan',
                    onClick: () => {
                      haptic('light');
                      setSchedule((prev) => togglePlanPaused(prev, selectedPlan.id));
                    },
                  },
                  {
                    icon: IconEdit,
                    label: 'Edit plan',
                    onClick: () => {
                      haptic('light');
                      setEditingPlanId(selectedPlan.id);
                    },
                  },
                ]
              : selectedGoal
                ? [
                    {
                      icon: IconTrash,
                      label: 'Delete goal',
                      destructive: true,
                      onClick: () => {
                        haptic('light');
                        handleDeleteGoal(selectedGoal.id);
                      },
                    },
                    {
                      icon: IconEdit,
                      label: 'Edit goal',
                      onClick: () => {
                        haptic('light');
                        openGoalForm({ goalId: selectedGoal.id });
                      },
                    },
                  ]
              : openTracking && trackingPage?.kind === 'tracker' && !trackingPage.editing
                ? [
                    {
                      icon: IconTrash,
                      label: 'Delete tracker',
                      destructive: true,
                      onClick: () => {
                        haptic('light');
                        handleDeleteTracker(openTracking.id);
                      },
                    },
                    {
                      icon: IconEdit,
                      label: 'Edit tracker',
                      onClick: () => {
                        haptic('light');
                        setTrackingPage({ kind: 'tracker', id: openTracking.id, editing: true });
                      },
                    },
                  ]
              : activeTab === 2
                ? [
                    {
                      icon: IconPlus,
                      label: 'Add routine',
                      tour: 'new-item-button',
                      onClick: () => {
                        haptic('medium');
                        setRitualAddOpen(true);
                      },
                    },
                  ]
                : undefined
          }
        />
      )}

      <IOSMenu
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onNavigate={(to: MenuDestination) => {
          showGoalsList();
          if (to === 'wallpaper') setWallpaperOpen(true);
          else setActiveTab(to === 'routine' ? 2 : to === 'tracking' ? 8 : to === 'notes' ? 6 : 5);
        }}
      />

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
        <MissedTaskSheet
          missed={missedSheet}
          onClose={() => setMissedSheet(null)}
          onReschedule={(m, dateISO, startMinutes) => setSchedule((prev) => rescheduleMissedTaskOnce(prev, m.task, m.dateISO, dateISO, startMinutes))}
          onDismiss={(m) => setSchedule((prev) => acknowledgeMiss(prev, m.task.id, m.dateISO))}
          onMarkDone={(m) => setSchedule((prev) => markMissedDone(prev, m.task, m.dateISO))}
        />
      )}

      <WeekDraftSheet open={weekDraftOpen} onClose={() => setWeekDraftOpen(false)} schedule={schedule} setSchedule={setSchedule} onToast={setToast} />

      <QuickRetimeSheet target={quickRetimeTarget} onClose={() => setQuickRetimeTarget(null)} onSave={handleQuickRetime} />


      <TemplatesSheet
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onApply={handleApplyTemplate}
        onRun5k={() => {
          setTemplatesOpen(false);
          setRunSetupOpen(true);
        }}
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
              state={session ? sessionState(session, todayISO()) : 'planned'}
              actual={session ? actualFor(schedule, session.id) : undefined}
              planTitle={session ? schedule.plans.find((p) => p.id === session.planId)?.title : undefined}
              onClose={() => setSessionDetailId(null)}
              onLog={() => session && setLogRunId(session.id)}
              onMarkDone={() => {
                if (!session) return;
                haptic('medium');
                setSchedule((prev) => markSessionDone(prev, session.id, stampNow()));
              }}
              onUndo={() => session && setSchedule((prev) => undoSessionDone(prev, session.id, stampNow()))}
              onSkip={() => {
                if (!session) return;
                setSchedule((prev) => skipSession(prev, session.id, stampNow()));
                setSessionDetailId(null);
              }}
              onMove={(dateISO, startTime) => {
                if (!session) return;
                setSchedule((prev) => moveSession(prev, session.id, dateISO, startTime, stampNow()));
                setSessionDetailId(null);
                setToast('Run moved');
              }}
            />
            <LogRunSheet
              open={!!logging}
              session={logging}
              initial={loggedActual?.source === 'mark' ? undefined : loggedActual}
              onClose={() => setLogRunId(null)}
              onSave={(actual, note) => {
                if (!logging) return;
                haptic('medium');
                setSchedule((prev) => logSessionRun(prev, logging.id, actual, note, stampNow()));
                setLogRunId(null);
                setToast('Run logged');
              }}
            />
          </>
        );
      })()}

      {showBottomNav && (
        <IOSBottomNav
          activeTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            showGoalsList();
            setTrackingPage(null);
          }}
          trailing={<AssistantFab onPress={() => setAssistantOpen(true)} />}
        />
      )}
      {/* Not over a task page or the form: the task page's own button says "Resume". */}
      {!subtasksRef && !taskSheetOpen && !detailRitual ? (
        <FocusResumeBar focus={focus} taskTitle={runningFocusTitle(schedule, focus.state, plansById)} aboveNav={showBottomNav} />
      ) : null}

      {/* Per-tab guided tour — short, skippable, once per device. */}
      {activeTourId && <CoachMarks key={activeTourId} open={tour.open} steps={NATIVE_TOUR_STEPS[activeTourId]} onFinish={tour.finish} />}

      {wallpaperOpen && <DayWallpaperSheet open={wallpaperOpen} onClose={() => setWallpaperOpen(false)} schedule={schedule} todayKey={todayKey} />}

      {/* Always mounted: adding is a native iOS sheet, which stays frozen on
          screen if its component unmounts while presented (BottomSheet). */}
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
        fill={taskSheetFill}
        occurrenceDateISO={taskSheetDateISO}
        initialPage={taskSheetMode === 'edit' ? taskSheetInitialPage : undefined}
        canEditOccurrence={!!taskSheetDateISO && taskSheetDateISO >= todayISO()}
        onClose={closeTaskSheet}
        onSave={handleTaskSheetSave}
        onAddTimes={(taskId, additions) => {
          const name = Object.values(schedule.activities).flat().find((t) => t.id === taskId)?.title ?? 'task';
          setSchedule(addTimesToTask(taskId, additions));
          closeTaskSheet();
          haptic('medium');
          setToast({ message: `Added to ${name}`, actionLabel: 'Undo', onAction: () => { undo(); setToast(null); } });
        }}
        onOpenTask={(task) => {
          closeTaskSheet();
          setTimeout(() => openEditSheet(task), 350);
        }}
        onDelete={
          taskSheetTask
            ? () => {
                requestDeleteTask(taskSheetTask.id, activeDay);
                closeTaskSheet();
              }
            : undefined
        }
        onResetOccurrence={taskSheetTask && taskSheetDateISO ? () => setSchedule(clearTaskException(taskSheetTask.id, taskSheetDateISO)) : undefined}
        onCopySubtaskToTasks={(entry, targetTaskIds) => {
          setSchedule(addSubtaskToTasks(targetTaskIds, entry));
          setToast(`Step copied to ${targetTaskIds.length} task${targetTaskIds.length === 1 ? '' : 's'}`);
        }}
        onMergeTask={(taskId, partnerId) => {
          setSchedule(mergeTasks(taskId, partnerId));
          setToast('Tasks merged');
        }}
        onUnmergeTask={(taskId) => {
          setSchedule(unmergeTask(taskId));
          setToast('Tasks unmerged');
        }}
      />

      {(addingPlan || editingPlanId || entryTracker || adaptingMilestoneId) && (
        <>
          <AddPlanSheet
            key={addPlanGoalId ?? 'none'}
            open={addingPlan}
            onClose={() => setAddingPlan(false)}
            setSchedule={setSchedule}
            goals={schedule.goals ?? []}
            initialGoalId={addPlanGoalId}
          />
          {editingPlanId && (
            <EditPlanSheet planId={editingPlanId} plan={plansById.get(editingPlanId) ?? null} setSchedule={setSchedule} onClose={() => setEditingPlanId(null)} schedule={schedule} />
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
        </>
      )}

      {/* Always mounted, like the sheets below: each is a native iOS sheet. */}
      <GoalFormSheet
        open={goalFormOpen}
        onClose={() => setGoalFormOpen(false)}
        schedule={schedule}
        setSchedule={setSchedule}
        goal={(schedule.goals ?? []).find((g) => g.id === goalForm.goalId) ?? null}
        forPlanId={goalForm.forPlanId}
        onCreated={openGoal}
        // One native sheet has to be gone before the next one comes up.
        onPlanOnly={() => {
          setGoalFormOpen(false);
          setTimeout(() => addPlanTo(null), 350);
        }}
      />
      <RitualSheet
        open={!!addRoutineGoalId}
        onClose={() => setAddRoutineGoalId(null)}
        onSave={(data) => setSchedule(addRoutineToGoal(data, addRoutineGoalId))}
      />

      {/* Always mounted, outside the block above: closing it clears
          entryTracker, and a native iOS sheet unmounted mid-presentation is
          never dismissed — it froze on screen after every Save. */}
      <AddEntryModal
        isOpen={!!logTask}
        onClose={() => setLogTask(null)}
        metric={logSheet ? { name: logSheet.task.title, unit: logSheet.task.amount?.unit ?? '' } : undefined}
        quickAmounts={logSheet ? logSheet.task.amount?.quickAmounts ?? quickAmountsForUnit(logSheet.task.amount?.unit) : undefined}
        todayTotal={logSheet ? loggedOn(taskHistory(schedule, logSheet.task.id), logSheet.dateISO) : undefined}
        onSave={(value, date) => {
          if (!logTask) return;
          handleLogRitualAmount(logTask.task.id, value, date);
          setLogTask(null);
        }}
      />
      <AddEntryModal
        isOpen={!!entryTracker}
        onClose={() => setEntryTracker(null)}
        metric={entrySheetTracker ? { name: entrySheetTracker.title, unit: entrySheetTracker.unit ?? '' } : undefined}
        quickAmounts={entrySheetTracker ? quickAmountsForUnit(entrySheetTracker.unit) : undefined}
        todayTotal={entrySheetTracker?.dailyTarget ? valueForDate(schedule.metricEntries, entrySheetTracker, todayISO()) : undefined}
        last={entrySheetTracker && !entrySheetTracker.dailyTarget ? recentEntries(schedule.metricEntries, entrySheetTracker.id, schedule.preferences?.startDate)[0] : undefined}
        onSave={(value, date) => {
          if (!entryTracker) return;
          const entry: MetricEntry = { id: uid(), planId: entryTracker.planId, trackerId: entryTracker.id, value, date };
          setSchedule((prev) => ({
            ...addTracker(prev, entryTracker),
            metricEntries: [...prev.metricEntries, entry],
          }));
        }}
      />

      <FocusHost
        focus={focus}
        schedule={schedule}
        setSchedule={setSchedule}
        plansById={plansById}
        onToggleSubtask={(taskId, subtaskId, day, dateISO) => handleToggleSubtask(taskId, subtaskId, day, dateISO)}
        onToggleComplete={(taskId, ids, day, dateISO) => handleToggleTaskComplete(taskId, ids, day, dateISO)}
      />

      {detailRitual && (
        <View className="absolute inset-0 z-50 bg-[#F0F3F2] dark:bg-[#060807]" style={{ paddingTop: insets.top }}>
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
            onEdit={() => {
              setEditRitualId(detailRitual.id);
              setDetailRitualId(null);
            }}
            onDelete={() => {
              setDetailRitualId(null);
              handleDeleteRitual(detailRitual.id);
            }}
            routineTitle={detailRoutine?.title}
            onAddTask={
              detailRoutine
                ? () => {
                    setDetailRitualId(null);
                    openCreateSheet(null, 'task', detailRoutine.id);
                  }
                : undefined
            }
          />
        </View>
      )}

      <RitualSheet
        open={!!editingRitual}
        onClose={() => setEditRitualId(null)}
        initial={editingRitual ?? undefined}
        onSave={(data) => {
          if (editingRitual) handleUpdateRitual(editingRitual.id, data);
          setEditRitualId(null);
        }}
        onDelete={() => {
          if (editingRitual) handleDeleteRitual(editingRitual.id);
          setEditRitualId(null);
        }}
      />

      {taskDeleteDetails && (
        <ConfirmOverlay
          state={{
            title: 'Delete task?',
            description:
              taskDeleteDetails.activeDays.length > 1
                ? `"${taskDeleteDetails.task.title}" appears on ${taskDeleteDetails.activeDays.length} days. Delete all copies?`
                : `"${taskDeleteDetails.task.title}" will be removed from this day.`,
            confirmLabel: taskDeleteDetails.activeDays.length > 1 ? 'Delete all' : 'Delete',
            destructive: true,
            onConfirm: () => performTaskDelete(taskDeleteDetails.activeDays.length > 1 ? 'all' : 'day'),
            options: [
              ...deleteTimeOptions(taskDeleteDetails.task).map((option) => ({
                label: option.label,
                onSelect: () => {
                  setSchedule(removeTaskSlot(taskDeleteDetails.task.id, taskDeleteDetails.sourceDay, option.slotIndex));
                  setTaskDeleteRequest(null);
                  setToast({ message: 'Removed that time', actionLabel: 'Undo', onAction: () => { undo(); setToast(null); } });
                },
              })),
              ...(taskDeleteDetails.activeDays.length > 1
                ? [{ label: `Delete ${DAY_FULL_LABELS[taskDeleteDetails.sourceDay]}s only`, onSelect: () => performTaskDelete('day') }]
                : []),
            ],
          }}
          onClose={() => setTaskDeleteRequest(null)}
        />
      )}
      {dayClearRequest &&
        (() => {
          const label = DAY_FULL_LABELS[dayClearRequest];
          const summary = summarizeDayClear(schedule, dayClearRequest);
          const resolved = summary.completed + summary.missed;
          // Names the weekday, not the date: this empties every Monday, not the
          // day being looked at. And it names what is actually being lost.
          const description = [
            `This deletes ${summary.total} ${summary.total === 1 ? 'task' : 'tasks'} from every ${label}, for good.`,
            resolved > 0 ? `${resolved} of them ${resolved === 1 ? 'has' : 'have'} a completion record that goes too.` : '',
            summary.alsoOnOtherDays > 0 ? `${summary.alsoOnOtherDays} also ${summary.alsoOnOtherDays === 1 ? 'runs' : 'run'} on other days and will stay there.` : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <ConfirmOverlay
              state={{ title: `Clear every ${label}?`, description, confirmLabel: 'Clear day', destructive: true, onConfirm: performDayClear }}
              onClose={() => setDayClearRequest(null)}
            />
          );
        })()}
      {confirmState && <ConfirmOverlay state={confirmState} onClose={() => setConfirmState(null)} />}
      {/* Always mounted, so a conversation (and a reply being written) survives closing the window. */}
      <ErrorBoundary section name="Assistant">
        <AssistantView
          open={assistantOpen}
          onClose={() => setAssistantOpen(false)}
          schedule={schedule}
          setSchedule={setSchedule}
          onOpenPlan={(planId) => {
            setAssistantOpen(false);
            showPlan(planId);
          }}
          onEditTask={(taskId, dateISO, move) => {
            const task = DAYS.flatMap((day) => scheduleRef.current.activities[day] ?? []).find((t) => t.id === taskId);
            if (!task) return;
            setAssistantOpen(false);
            // One native sheet has to be gone before the next one comes up.
            setTimeout(() => {
              openEditSheet(task, dateISO);
              if (move) setTaskSheetFill(move);
            }, 350);
          }}
          onEditNew={(action) => {
            setAssistantOpen(false);
            setTimeout(() => {
              openCreateSheet();
              setTaskSheetFill(action);
            }, 350);
          }}
          onPlanWeek={() => {
            setAssistantOpen(false);
            setTimeout(() => setWeekDraftOpen(true), 350);
          }}
          onNavigate={(tab) => {
            setAssistantOpen(false);
            setActiveTab(tab);
          }}
          onToast={setToast}
          toast={assistantOpen ? toastElement : null}
        />
      </ErrorBoundary>
      {!taskSheetOpen && !assistantOpen && toastElement}
      {/* Holds the launch screen until the schedule has loaded. */}
      <LaunchOverlay ready={ready} />
    </View>
  );
}
