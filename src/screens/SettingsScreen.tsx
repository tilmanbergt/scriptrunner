/**
 * Settings: what scripts may do (the runner policy, design-runner-policy.md §6), the debug switch
 * "Trace every sn call", the time limit, and writing the bundled examples again
 * (technical-design-examples-and-parsing.md §5.1). The policy is saved in the plugin's
 * private folder, the rest in EXPORT/SuperRunner/settings.json (runner/settingsStore.ts).
 */
import React, {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import PillButton from '../ui/PillButton';
import StatusLine from '../ui/StatusLine';
import {FONT, SPACING, useThemeColors} from '../ui/theme';
import {policyFromPlaces, policyPlaces} from '../domain/policy';
import {describePlaces} from '../domain/rights';
import {BUDGET_MINUTES_MAX, BUDGET_MINUTES_MIN} from '../domain/settings';
import {getSettings, getSettingsProblem, subscribeSettings, updateSettings} from '../runner/settingsStore';
import {getPolicy, getPolicyProblem, savePolicy, subscribePolicy} from '../runner/policyStore';
import {checkEngine} from '../runner/engineCheck';
import {writeExamples} from '../runner/examples';
import {requestEinkRefresh} from '../utils/screenRefresh';
import PolicyEditPane, {PolicySlot, slotPlaces} from './PolicyEditPane';

function Switch({on}: {on: boolean}): React.JSX.Element {
  return (
    <View style={[styles.switch, on && styles.switchOn]}>
      <Text style={[styles.switchText, on && styles.switchTextOn]}>{on ? 'On' : 'Off'}</Text>
    </View>
  );
}

const SLOTS: Array<{slot: PolicySlot; label: string}> = [
  {slot: 'read', label: 'Read'},
  {slot: 'change:elements', label: 'Add content elements'},
  {slot: 'change:keywords', label: 'Change keywords'},
  {slot: 'delete:keywords', label: 'Delete keywords'},
];

export default function SettingsScreen(): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  const [, setTick] = useState(0);
  const [editing, setEditing] = useState<PolicySlot | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [engineMessage, setEngineMessage] = useState<string | null>(null);
  const [examplesMessage, setExamplesMessage] = useState<string | null>(null);
  useEffect(() => {
    const kick = () => {
      setTick(t => t + 1);
      requestEinkRefresh();
    };
    const a = subscribeSettings(kick);
    const b = subscribePolicy(kick);
    return () => {
      a();
      b();
    };
  }, []);

  if (editing) {
    return (
      <PolicyEditPane
        slot={editing}
        onClose={() => {
          setEditing(null);
          requestEinkRefresh();
        }}
      />
    );
  }

  const settings = getSettings();
  const problem = getSettingsProblem();
  const policy = getPolicy();
  const policyProblem = getPolicyProblem();
  const outputAll = policy.output.some(o => o.kind === 'all');

  const toggleOutput = async () => {
    const per = policyPlaces(policy);
    const r = await savePolicy(policyFromPlaces(policy.read, per.change, per.delete, !outputAll));
    setMessage(r.ok ? null : r.message);
  };

  return (
    <View style={styles.root}>
      <Text style={styles.section}>What scripts may do</Text>
      <Text style={styles.caption}>
        A script runs only if everything its header declares fits in here, and it gets only what it declares.
      </Text>
      {SLOTS.map(({slot, label}) => {
        const places = slotPlaces(slot);
        return (
          <View key={slot} style={[styles.row, {borderColor}]}>
            <Text style={styles.rowLabel}>{label}</Text>
            <Text style={[styles.rowValue, places.length === 0 && styles.muted]} numberOfLines={2}>
              {places.length ? describePlaces(places) : 'nowhere'}
            </Text>
            <PillButton label="Edit" onPress={() => setEditing(slot)} textColor={textColor} borderColor={borderColor} />
          </View>
        );
      })}
      <Pressable style={[styles.row, {borderColor}]} onPress={() => {
        toggleOutput().catch(() => undefined);
      }} accessibilityRole="switch" accessibilityState={{checked: outputAll}}>
        <Text style={styles.rowLabel}>Write files</Text>
        <Text style={styles.rowValue} numberOfLines={2}>
          its own folder in EXPORT/SuperRunner/Outputs{outputAll ? ', and any other folder there a script names' : ''}
        </Text>
        <Switch on={outputAll} />
      </Pressable>
      {policyProblem ? <StatusLine text={policyProblem} strong /> : null}
      {message ? <StatusLine text={message} strong /> : null}

      <Text style={styles.section}>Run log</Text>
      <Pressable
        style={[styles.row, {borderColor}]}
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

      <View style={[styles.row, {borderColor}]}>
        <View style={styles.rowText}>
          <Text style={styles.label}>Check the script engine</Text>
          <Text style={styles.caption}>
            {engineMessage ??
              'Tries which JavaScript features scripts can use on this Supernote and saves the result to EXPORT/SuperRunner/Logs. For reporting problems.'}
          </Text>
        </View>
        <PillButton
          label="Check"
          onPress={() => {
            checkEngine()
              .then(r => {
                const found = r.problems ? `${r.problems} problem${r.problems === 1 ? '' : 's'} found` : 'No problems found';
                setEngineMessage(`${found}. ${r.saved ? `Saved to EXPORT/SuperRunner/Logs/${r.saved}.` : "Not saved: writing isn't allowed."}`);
              })
              .catch(e => setEngineMessage(`The check failed: ${String((e as Error)?.message ?? e)}`))
              .finally(() => requestEinkRefresh());
          }}
          textColor={textColor}
          borderColor={borderColor}
        />
      </View>

      <Text style={styles.section}>Time limit</Text>
      <View style={[styles.row, {borderColor}]}>
        <View style={styles.rowText}>
          <Text style={styles.label}>
            Scripts stop after {settings.budgetMinutes} {settings.budgetMinutes === 1 ? 'minute' : 'minutes'} of their own time
          </Text>
          <Text style={styles.caption}>
            Reading notes for a script doesn't count, so long notes are fine; loops and waits do. Cancel stops a script any
            time. {BUDGET_MINUTES_MIN} to {BUDGET_MINUTES_MAX} minutes.
          </Text>
        </View>
        <PillButton
          label="−"
          disabled={settings.budgetMinutes <= BUDGET_MINUTES_MIN}
          onPress={() => {updateSettings({budgetMinutes: settings.budgetMinutes - 1}).catch(() => undefined);}}
          textColor={textColor}
          borderColor={borderColor}
        />
        <View style={styles.gap} />
        <PillButton
          label="+"
          disabled={settings.budgetMinutes >= BUDGET_MINUTES_MAX}
          onPress={() => {updateSettings({budgetMinutes: settings.budgetMinutes + 1}).catch(() => undefined);}}
          textColor={textColor}
          borderColor={borderColor}
        />
      </View>

      <Text style={styles.section}>Examples</Text>
      <View style={[styles.row, {borderColor}]}>
        <View style={styles.rowText}>
          <Text style={styles.label}>Write examples again</Text>
          <Text style={styles.caption}>
            {examplesMessage ??
              'Replaces the example scripts in EXPORT/SuperRunner/Scripts/Examples and their data in Data/Examples with the ones SuperRunner comes with. Your own scripts are not touched.'}
          </Text>
        </View>
        <PillButton
          label="Write"
          onPress={() => {
            writeExamples('settings')
              .then(r => setExamplesMessage(r.message))
              .catch(e => setExamplesMessage(`Examples not written: ${String((e as Error)?.message ?? e)}`))
              .finally(() => requestEinkRefresh());
          }}
          textColor={textColor}
          borderColor={borderColor}
        />
      </View>

      {problem ? <StatusLine text={problem} strong /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, padding: SPACING.xl, maxWidth: 900},
  section: {fontSize: FONT.small, fontWeight: '700', color: '#666666', marginTop: SPACING.lg, marginBottom: SPACING.xs},
  row: {flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingVertical: SPACING.sm, minHeight: 52},
  rowLabel: {width: 190, fontSize: FONT.medium, color: '#000000'},
  rowValue: {flex: 1, fontSize: FONT.small, color: '#000000', marginRight: SPACING.md},
  muted: {color: '#888888'},
  rowText: {flex: 1, marginRight: SPACING.md},
  gap: {width: SPACING.sm},
  label: {fontSize: FONT.medium, color: '#000000'},
  caption: {fontSize: FONT.small, color: '#666666', marginTop: 4, lineHeight: 20},
  switch: {width: 72, height: 36, borderRadius: 18, borderWidth: 2, borderColor: '#000000', alignItems: 'center', justifyContent: 'center'},
  switchOn: {backgroundColor: '#000000'},
  switchText: {fontSize: FONT.small, fontWeight: '700', color: '#000000'},
  switchTextOn: {color: '#ffffff'},
});
