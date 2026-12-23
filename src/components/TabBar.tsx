import { router } from 'expo-router';
import type { Href } from 'expo-router';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTasks } from '../lib/useTasks';
import { WIDE_BREAKPOINT, useTheme } from '../lib/theme';
import { Text } from './Text';
import { Icon } from './ui';
import type { IconName } from './ui';

export type TabKey = 'chats' | 'projects' | 'memory' | 'tasks';

const TABS: { key: TabKey; label: string; icon: IconName; href: Href }[] = [
  { key: 'chats', label: 'Chats', icon: 'message-circle', href: '/' },
  { key: 'projects', label: 'Projects', icon: 'layers', href: '/projects' },
  { key: 'memory', label: 'Memory', icon: 'book-open', href: '/memory' },
  { key: 'tasks', label: 'Tasks', icon: 'check-square', href: '/tasks' },
];

/** Height of the bar above the bottom safe area; screens pad their lists by this plus the inset. */
export const TAB_BAR_HEIGHT = 60;

/** Space a phone screen with the tab bar keeps free at the bottom (0 on wide screens, which use the sidebar). */
export function useTabBarSpace(): number {
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  return wide ? 0 : TAB_BAR_HEIGHT + insets.bottom;
}

/**
 * The phone's bottom bar: Chats, Projects, Memory and Tasks. Chats is the root of the stack; the
 * other tabs sit one screen above it and replace each other, so switching tabs never builds a long
 * back stack. Hidden from 900px wide, where the sidebar does this job.
 */
export function TabBar({ active }: { active: TabKey }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useWindowDimensions().width >= WIDE_BREAKPOINT;
  const running = useTasks().filter((t) => t.status === 'running').length;
  if (wide) return null;

  const go = (tab: (typeof TABS)[number]) => {
    if (tab.key === active) return;
    if (tab.key === 'chats') router.dismissTo('/');
    else if (active === 'chats') router.push(tab.href);
    else router.replace(tab.href);
  };

  return (
    <View
      accessibilityRole="tablist"
      style={[styles.bar, { paddingBottom: insets.bottom, backgroundColor: theme.surface, borderTopColor: theme.border }]}
    >
      {TABS.map((tab) => {
        const selected = tab.key === active;
        const color = selected ? theme.accent : theme.inkMuted;
        const badge = tab.key === 'tasks' && running > 0 ? running : 0;
        return (
          <Pressable
            key={tab.key}
            onPress={() => go(tab)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={badge ? `${tab.label}, ${badge} running` : tab.label}
            style={({ pressed }) => [styles.tab, pressed && !selected && { backgroundColor: theme.fill }]}
          >
            <View>
              <Icon name={tab.icon} size={20} color={color} />
              {badge > 0 && <View style={[styles.dot, { backgroundColor: theme.accent, borderColor: theme.surface }]} />}
            </View>
            <Text style={[styles.label, { color, fontWeight: selected ? '600' : '500' }]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    paddingHorizontal: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  tab: { flex: 1, height: TAB_BAR_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: 12 },
  label: { fontSize: 12, lineHeight: 16 },
  dot: { position: 'absolute', top: -2, right: -6, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
});
