/**
 * Small tabs with counts ("Changes 8 · Log 2"), in Kept GTD's look: the active one bold with a
 * black underline bar, the others grey.
 */
import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {COLORS, FONT, SPACING} from './theme';

export interface CountTab<K extends string> {
  key: K;
  label: string;
  count?: number;
}

interface Props<K extends string> {
  tabs: CountTab<K>[];
  active: K;
  onSelect: (key: K) => void;
  borderColor: string;
}

export default function CountTabs<K extends string>({tabs, active, onSelect, borderColor}: Props<K>): React.JSX.Element {
  return (
    <View style={[styles.row, {borderColor}]}>
      {tabs.map(t => {
        const on = t.key === active;
        return (
          <Pressable key={t.key} onPress={() => onSelect(t.key)} hitSlop={8} style={[styles.tab, on && styles.tabOn]} accessibilityRole="tab">
            <Text style={[styles.label, on ? styles.labelOn : styles.labelOff]}>
              {t.label}
              {t.count !== undefined ? ` ${t.count}` : ''}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', borderBottomWidth: 1, marginBottom: SPACING.sm},
  tab: {marginRight: SPACING.xl, paddingBottom: 6, borderBottomWidth: 3, borderColor: 'transparent'},
  tabOn: {borderColor: COLORS.accent},
  label: {fontSize: FONT.medium},
  labelOn: {fontWeight: '700', color: '#000000'},
  labelOff: {color: '#666666'},
});
