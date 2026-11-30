/**
 * The top bar, in Kept GTD's look (black bar, white labels, active tab bold and underlined, "●"
 * badge, "?" and ✕ on the right; docs/dev/history/technical-design-mvp.md R6). Switching tabs is
 * the only navigation; there is no back stack.
 */
import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {FONT} from './theme';

export type AppTab = 'scripts' | 'data' | 'outputs' | 'lastRun' | 'settings';

const TABS: Array<{key: AppTab; label: string}> = [
  {key: 'scripts', label: 'Scripts'},
  {key: 'data', label: 'Data'},
  {key: 'outputs', label: 'Outputs'},
  {key: 'lastRun', label: 'Last run'},
  {key: 'settings', label: 'Settings'},
];

interface Props {
  active: AppTab | 'help';
  onSelect: (tab: AppTab) => void;
  onHelp: () => void;
  onClose: () => void;
  /** "●" on Last run: a plan waits for review, or a run is going on. */
  lastRunBadge?: boolean;
}

export default function TabBar({active, onSelect, onHelp, onClose, lastRunBadge}: Props): React.JSX.Element {
  return (
    <View style={styles.bar}>
      {TABS.map(t => (
        <Pressable key={t.key} onPress={() => onSelect(t.key)} hitSlop={8} accessibilityRole="tab">
          <Text style={[styles.tab, active === t.key && styles.active]}>
            {t.label}
            {t.key === 'lastRun' && lastRunBadge ? ' ●' : ''}
          </Text>
        </Pressable>
      ))}
      <View style={styles.spacer} />
      <Pressable onPress={onHelp} hitSlop={8} accessibilityLabel="Help">
        <Text style={[styles.tab, active === 'help' && styles.active]}>?</Text>
      </Pressable>
      <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close SuperRunner">
        <Text style={[styles.tab, styles.close]}>✕</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: '#000000',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    minHeight: 40,
  },
  tab: {
    color: '#ffffff',
    fontSize: FONT.medium,
    marginRight: 20,
    paddingVertical: 8,
  },
  active: {
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  spacer: {flex: 1},
  close: {marginRight: 0, fontSize: FONT.large},
});
