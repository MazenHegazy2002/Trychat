import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { RADIUS, TYPE, useTheme } from '../lib/theme';
import { Text } from './Text';
import { Icon } from './ui';

/**
 * A reasoning model's thinking, folded above its reply. Open while the model is still thinking with no
 * answer yet, so the wait shows progress; closed once the answer starts (tap to read it).
 */
export function ThinkingFold({ text, live }: { text: string; live: boolean }) {
  const theme = useTheme();
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? live;
  const words = text.split(/\s+/).filter(Boolean).length;
  const title = live ? 'Thinking…' : `Thought for ${words} word${words === 1 ? '' : 's'}`;
  return (
    <View style={[styles.box, { borderColor: theme.border }]}>
      <Pressable
        onPress={() => setOpen(!shown)}
        accessibilityRole="button"
        accessibilityState={{ expanded: shown }}
        accessibilityLabel={title}
        accessibilityHint={shown ? 'Hides the model’s thinking' : 'Shows the model’s thinking'}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
          styles.head,
          { backgroundColor: pressed || hovered ? theme.fill : 'transparent' },
        ]}
      >
        <Icon name="cpu" size={14} color={theme.inkMuted} />
        <Text style={[TYPE.caption, { color: theme.inkMuted, flex: 1 }]}>{title}</Text>
        <Icon name={shown ? 'chevron-up' : 'chevron-down'} size={14} color={theme.inkFaint} />
      </Pressable>
      {shown && (
        <Text selectable style={[TYPE.caption, styles.body, { color: theme.inkMuted }]}>
          {live ? text.slice(-4000) : text}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'stretch', borderWidth: 1, borderRadius: RADIUS.sm, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, paddingHorizontal: 10 },
  body: { paddingHorizontal: 10, paddingBottom: 10 },
});
