import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { IconArrowUp } from '@tabler/icons-react-native';
import { Icon } from '../ui/Icon';

/**
 * The Assistant's message box. A multiline TextInput on iOS carries its own
 * top inset, which pushed the placeholder off-centre in the pill: the input
 * gets zero vertical padding, an explicit line height and centred text, and
 * the row centres it beside the send button until the text wraps, when the
 * button drops to the bottom like Messages.
 */
const LINE = 20;

export default function ChatInput({
  value,
  onChange,
  onSend,
  placeholder,
  disabled = false,
}: {
  value: string;
  onChange: (text: string) => void;
  /** The text as the field holds it at that moment (state may lag the last keystroke). */
  onSend: (text: string) => void;
  placeholder: string;
  disabled?: boolean;
}) {
  const { colorScheme } = useColorScheme();
  const [lines, setLines] = useState(1);
  const canSend = !!value.trim() && !disabled;
  return (
    <View
      className={`mt-1 min-h-[56px] flex-row gap-2 rounded-[28px] border border-neutral-200 bg-white py-1.5 pl-4 pr-1.5 dark:border-white/[0.10] dark:bg-neutral-900 ${
        lines > 1 ? 'items-end' : 'items-center'
      }`}
    >
      <TextInput
        testID="assistant-input"
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colorScheme === 'dark' ? '#8a8a8a' : '#8f8f8f'}
        multiline
        scrollEnabled={lines > 5}
        editable={!disabled}
        accessibilityLabel={placeholder}
        onSubmitEditing={(e) => onSend(e.nativeEvent.text ?? value)}
        submitBehavior="blurAndSubmit"
        returnKeyType="send"
        onContentSizeChange={(e) => setLines(Math.max(1, Math.round(e.nativeEvent.contentSize.height / LINE)))}
        textAlignVertical="center"
        style={{ paddingTop: 0, paddingBottom: 0, lineHeight: LINE, fontSize: 15, maxHeight: LINE * 5 + 8 }}
        className="flex-1 text-neutral-950 dark:text-white"
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send"
        disabled={!canSend}
        onPress={() => onSend(value)}
        className={`h-11 w-11 items-center justify-center rounded-full ${canSend ? 'bg-neutral-950 dark:bg-white' : 'bg-neutral-200 dark:bg-white/[0.08]'}`}
      >
        <Icon icon={IconArrowUp} size={20} strokeWidth={2.4} className={canSend ? 'text-white dark:text-neutral-950' : 'text-neutral-400'} />
      </Pressable>
    </View>
  );
}
