/**
 * Settings: for now the debug switch "Trace every sn call" and the fixed time limit, explained.
 * Saved to EXPORT/SuperRunner/settings.json (runner/settingsStore.ts).
 */
import React, {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import StatusLine from '../ui/StatusLine';
import {FONT, SPACING} from '../ui/theme';
import {formatDuration, SCRIPT_BUDGET_MS} from '../runner/scriptClock';
import {getSettings, getSettingsProblem, subscribeSettings, updateSettings} from '../runner/settingsStore';
import {requestEinkRefresh} from '../utils/screenRefresh';

function Switch({on}: {on: boolean}): React.JSX.Element {
  return (
    <View style={[styles.switch, on && styles.switchOn]}>
      <Text style={[styles.switchText, on && styles.switchTextOn]}>{on ? 'On' : 'Off'}</Text>
    </View>
  );
}

export default function SettingsScreen(): React.JSX.Element {
  const [, setTick] = useState(0);
  useEffect(
    () =>
      subscribeSettings(() => {
        setTick(t => t + 1);
        requestEinkRefresh();
      }),
    [],
  );
  const settings = getSettings();
  const problem = getSettingsProblem();

  return (
    <View style={styles.root}>
      <Text style={styles.section}>Run log</Text>
      <Pressable
        style={styles.row}
        accessibilityRole="switch"
        accessibilityState={{checked: settings.traceSnCalls}}
        onPress={() => {
          updateSettings({traceSnCalls: !settings.traceSnCalls}).catch(() => undefined);
        }}>
        <View style={styles.rowText}>
          <Text style={styles.label}>Trace every sn call in the run log</Text>
          <Text style={styles.caption}>
            For finding out what a script does: each call with its script line, arguments, a short result or the error, and
            how long it took. Logs get much longer; leave it off for normal use.
          </Text>
        </View>
        <Switch on={settings.traceSnCalls} />
      </Pressable>

      <Text style={styles.section}>Time limit</Text>
      <View style={styles.row}>
        <View style={styles.rowText}>
          <Text style={styles.label}>Scripts stop after {formatDuration(SCRIPT_BUDGET_MS).replace(/:00$/, '')} minutes of their own time</Text>
          <Text style={styles.caption}>
            Reading the note for a script doesn't count, so a long note is fine; loops and waits do. Cancel stops a script any
            time. Not adjustable yet.
          </Text>
        </View>
      </View>

      <Text style={styles.footnote}>Saved in EXPORT/SuperRunner/settings.json.</Text>
      {problem ? <StatusLine text={problem} strong /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, padding: SPACING.xl, maxWidth: 820},
  section: {fontSize: FONT.small, fontWeight: '700', color: '#666666', marginTop: SPACING.lg, marginBottom: SPACING.xs},
  row: {flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: '#000000', paddingVertical: SPACING.md},
  rowText: {flex: 1, marginRight: SPACING.md},
  label: {fontSize: FONT.medium, color: '#000000'},
  caption: {fontSize: FONT.small, color: '#666666', marginTop: 4, lineHeight: 20},
  switch: {width: 72, height: 36, borderRadius: 18, borderWidth: 2, borderColor: '#000000', alignItems: 'center', justifyContent: 'center'},
  switchOn: {backgroundColor: '#000000'},
  switchText: {fontSize: FONT.small, fontWeight: '700', color: '#000000'},
  switchTextOn: {color: '#ffffff'},
  footnote: {fontSize: FONT.small, color: '#666666', marginTop: SPACING.lg},
});
