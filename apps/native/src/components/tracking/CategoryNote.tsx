import { useMemo } from 'react';
import { View } from 'react-native';
import type { CategoryAnalysis } from '@planr/core/lib/categoryAnalysis';
import { CATEGORY_NOTE_PROMPT, buildNoteUserMessage, categoryFacts, templateCategoryNote } from '@planr/core/lib/intelligence/categoryFacts';
import { useReworkedNote } from '../../lib/ai/onDeviceAI';
import OnDeviceLabel from '../intelligence/OnDeviceLabel';
import { Text } from '../ui/Text';

/**
 * Two sentences on what moved in this category, worded by Apple's on-device
 * model from the page's own figures and checked against them. Shown only
 * when the model wrote it: the template version would just repeat the stats
 * grid right below.
 */
export default function CategoryNote({ analysis }: { analysis: CategoryAnalysis }) {
  const facts = useMemo(() => categoryFacts(analysis), [analysis]);
  const note = useReworkedNote({
    cacheKey: `category:${analysis.category.id}:${analysis.weeks}`,
    template: templateCategoryNote(analysis, facts),
    facts,
    instructions: CATEGORY_NOTE_PROMPT,
    prompt: buildNoteUserMessage(facts, 'Write the note:'),
    maxTokens: 140,
  });
  if (!note.onDevice) return null;
  return (
    <View className="px-1">
      <Text className="text-[15px] font-medium leading-relaxed text-neutral-700 dark:text-neutral-300">{note.text}</Text>
      <OnDeviceLabel />
    </View>
  );
}
