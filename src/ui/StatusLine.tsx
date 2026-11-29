/**
 * One line of state for the screen - a refused permission, a missing folder, "Log not saved" -
 * with an optional pill to act on it (docs/dev/history/technical-design-mvp.md §3.4.4).
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import PillButton from './PillButton';
import {FONT, SPACING} from './theme';

interface Props {
  text: string;
  action?: {label: string; onPress: () => void};
  strong?: boolean;
}

export default function StatusLine({text, action, strong}: Props): React.JSX.Element {
  return (
    <View style={styles.row}>
      <Text style={[styles.text, strong && styles.strong]}>{text}</Text>
      {action ? <PillButton label={action.label} onPress={action.onPress} textColor="#000000" borderColor="#000000" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingVertical: SPACING.xs},
  text: {fontSize: FONT.small, color: '#666666', marginRight: SPACING.sm, flexShrink: 1},
  strong: {color: '#000000', fontWeight: '700'},
});
