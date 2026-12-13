import type { SchemaNode } from '@planr/core/lib/ai/assistantSchemas';

/**
 * Sample model answers, used only on the simulator (which can't run Apple's
 * model) so every step of the Assistant can be seen and checked there. They
 * go through the same checks as real answers. Never used on a device.
 */
export function fixtureFor(schema: SchemaNode | undefined, prompt: string): unknown {
  if (!schema) {
    if (/what's on today/i.test(prompt)) return 'You have a few things planned today. Next up is the first one on your list.';
    return 'You finished most of what you planned last week. Keep the next session small and get it done.';
  }
  const name = schema.type === 'object' ? schema.name : undefined;
  switch (name) {
    case 'Intent': {
      const said = prompt.split('They said:').pop() ?? '';
      const kind = /behind|missed|catch/i.test(said)
        ? 'catchUp'
        : /lighter|heavier|change|move/i.test(said)
          ? 'adjustPlan'
          : /today/i.test(said)
            ? 'today'
            : /how am i|progress/i.test(said)
              ? 'progress'
              : /\b(run|read|learn|save|build|write|lose|ship|by)\b/i.test(said)
                ? 'newPlan'
                : 'unclear';
      return { kind };
    }
    case 'Intake':
      return {
        reply: 'A half marathon is a good stretch. Two quick things first, so the build-up starts where you are.',
        questions: [
          { question: 'Longest run in the last month?', kind: 'number', unit: 'km' },
          { question: 'Any injuries or limits?', kind: 'choice', choices: ['None', 'Knees', 'Back', 'Other'] },
        ],
      };
    case 'GoalPlan':
      return {
        reply: "Sixteen weeks takes you from 8 km to 21.1 km without big jumps. I kept it to three days, since that's what you've kept up lately.",
        goalTitle: 'Run a half marathon by April',
        planTitle: 'Half marathon build',
        summary: 'Build from easy runs to a 21 km long run, three days a week.',
        weeks: 16,
        icon: 'run',
        measure: { label: 'Longest run', unit: 'km', start: 8, goal: 21.1 },
      };
    case 'Roadmap':
      return {
        reply: 'Each checkpoint adds about 4 km to your long run, with the last few weeks to settle before race day.',
        milestones: [
          { title: 'Run 10 km comfortably', week: 4, target: 10 },
          { title: 'Long run of 14 km', week: 8, target: 14 },
          { title: 'Long run of 18 km', week: 12, target: 18 },
          { title: 'Race day: 21.1 km', week: 16, target: 21.1 },
        ],
      };
    case 'Phases':
      return {
        reply: 'Easy runs stay short while the long run grows. Your mornings are mostly free, so they all fit there.',
        phases: [
          { sessions: [{ title: 'Easy run', sessionsPerWeek: 2, minutes: 30 }, { title: 'Long run', sessionsPerWeek: 1, minutes: 60 }] },
          { sessions: [{ title: 'Easy run', sessionsPerWeek: 2, minutes: 35 }, { title: 'Long run', sessionsPerWeek: 1, minutes: 80 }] },
          { sessions: [{ title: 'Easy run', sessionsPerWeek: 2, minutes: 40 }, { title: 'Long run', sessionsPerWeek: 1, minutes: 100 }] },
          { sessions: [{ title: 'Easy run', sessionsPerWeek: 2, minutes: 40 }, { title: 'Long run', sessionsPerWeek: 1, minutes: 120 }] },
        ],
      };
    case 'PlanChanges': {
      const ids = (() => {
        const changes = schema.type === 'object' ? schema.properties.find((p) => p.name === 'changes')?.schema : undefined;
        const item = changes?.type === 'array' ? changes.items : undefined;
        const idNode = item?.type === 'object' ? item.properties.find((p) => p.name === 'taskId')?.schema : undefined;
        return idNode?.type === 'string' ? idNode.anyOf ?? [] : [];
      })();
      return { reply: 'Shorter sessions you finish beat longer ones you skip, so I trimmed them to 20 minutes.', changes: ids.slice(0, 2).map((taskId) => ({ taskId, minutes: 20, ...(/evening/i.test(prompt) ? { partOfDay: 'evening' } : {}) })) };
    }
  }
  return undefined;
}

/** The lookups a real turn would make, played on the simulator so the thinking view can be seen. */
export function fixtureSteps(schema: SchemaNode | undefined): [string, string][] {
  const name = schema?.type === 'object' ? schema.name : undefined;
  switch (name) {
    case 'GoalPlan':
      return [['currentPlans', ''], ['trackRecord', 'Running']];
    case 'Phases':
      return [['freeTime', 'morning'], ['trackRecord', 'Running']];
    case 'PlanChanges':
      return [['freeTime', 'evening']];
    case 'Intake':
      return [['currentPlans', 'run']];
    default:
      return [];
  }
}
