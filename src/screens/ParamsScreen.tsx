/**
 * Step 2 of Run… (docs/dev/history/design-script-parameters.md §8, canvas "P2"/"P3"): the settings of a
 * script with `// @param` lines, in a panel of its own. Settings on the left, filled in from the
 * script's last run (or its defaults); a picker column on the right for the folder, note or file
 * field that is selected; below, the rights this run would get, each line naming the field it comes
 * from, and Run. Fields whose parameter appears in a rights line carry a READ RIGHTS / CHANGE RIGHTS
 * tag. Nothing here grants anything: gate R checks the same values again (§12.4).
 */
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import ClipboardTextInput from '../ui/ClipboardTextInput';
import FolderPicker, {Allowed} from '../ui/FolderPicker';
import PagedSection from '../ui/PagedSection';
import PillButton from '../ui/PillButton';
import StatusLine from '../ui/StatusLine';
import WrappedTextView from '../ui/WrappedTextView';
import {splitLines, TextLine, textProblem} from '../domain/textRows';
import {readTextFile} from '../supernote/superRunnerFile';
import {errorMessage} from '../utils/errorMessage';
import {FONT, SPACING, useThemeColors} from '../ui/theme';
import {PARAM_FILE_TYPES} from '../domain/limits';
import {
  defaultValues,
  describeParamSources,
  initialValues,
  ParamDef,
  paramRights,
  ParamValues,
  PLACE_TYPES,
  validateValues,
} from '../domain/params';
import {storageRelative} from '../domain/rights';
import {clockTime} from '../domain/runLogFormat';
import {RunInput} from '../runner/gates';
import {getPolicy} from '../runner/policyStore';
import {ScriptEntry} from '../runner/scriptCatalog';
import {lastParamsFor} from '../runner/settingsStore';
import {getCurrentFile, isNotePath} from '../supernote/hostContext';
import {useEinkRefreshOnLoad} from '../utils/screenRefresh';

interface Props {
  script: ScriptEntry;
  onBack: () => void;
  onRun: (input: RunInput) => void;
  onClose: () => void;
  onOpenSettings: () => void;
  running: boolean;
}

const LABEL_H = 30;
const PROBLEM_H = 24;
const FIELD_HEIGHT: Record<ParamDef['type'], number> = {text: LABEL_H + 60, number: LABEL_H + 52, bool: 56, folder: LABEL_H + 72, note: LABEL_H + 72, file: LABEL_H + 72};

function Tag({text}: {text: string}): React.JSX.Element {
  return <Text style={styles.tag}>{text}</Text>;
}

export default function ParamsScreen({script, onBack, onRun, onClose, onOpenSettings, running}: Props): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  const defs = script.params;
  const declared = script.rights!;
  const [boundNote, setBoundNote] = useState<string | null | undefined>(undefined);
  const [values, setValues] = useState<ParamValues>({});
  const [from, setFrom] = useState<'last' | 'defaults'>('defaults');
  /** Number fields as typed (a half-typed "1." is not a number yet). */
  const [numberText, setNumberText] = useState<Record<string, string>>({});
  const placeDefs = defs.filter(d => PLACE_TYPES.has(d.type));
  const [selected, setSelected] = useState<string | null>(placeDefs[0]?.name ?? null);
  useEinkRefreshOnLoad(boundNote === undefined);

  const fill = useCallback((next: ParamValues, origin: 'last' | 'defaults') => {
    setValues(next);
    setFrom(origin);
    setNumberText(Object.fromEntries(defs.filter(d => d.type === 'number').map(d => [d.name, Number.isFinite(next[d.name]) ? String(next[d.name]) : ''])));
  }, [defs]);

  useEffect(() => {
    let alive = true;
    getCurrentFile()
      .catch(() => ({path: null, page: 0}))
      .then(current => {
        if (!alive) {return;}
        const note = isNotePath(current.path) ? storageRelative(current.path) : null;
        setBoundNote(note);
        const start = initialValues(defs, lastParamsFor(script.file)?.values, note ?? undefined);
        fill(start.values, start.from);
      });
    return () => {
      alive = false;
    };
  }, [defs, script.file, fill]);

  const policy = getPolicy();
  const check = useMemo(() => validateValues(defs, values, declared, policy, boundNote ?? undefined), [defs, values, declared, policy, boundNote]);
  const tags = useMemo(() => paramRights(declared, defs), [declared, defs]);
  const box = useMemo(() => describeParamSources(declared, defs, values), [declared, defs, values]);
  const hasProblem = Object.keys(check.fields).length > 0 || check.general.length > 0;
  const last = lastParamsFor(script.file);
  const set = (name: string, v: ParamValues[string]) => setValues(prev => ({...prev, [name]: v}));

  const selectedDef = placeDefs.find(d => d.name === selected) ?? null;
  const selectedValue = selectedDef ? String(values[selectedDef.name] ?? '') : '';
  /** The picked file shown as text in the picker column (View), instead of the picker. */
  const [viewing, setViewing] = useState(false);
  const [viewed, setViewed] = useState<{ok: true; lines: TextLine[]} | {ok: false; message: string} | null>(null);
  useEffect(() => setViewing(false), [selected]);
  useEffect(() => {
    if (!viewing || !selectedValue) {return;}
    let alive = true;
    setViewed(null);
    readTextFile(selectedValue)
      .then(text => {
        if (!alive) {return;}
        const problem = textProblem(text);
        setViewed(problem === 'binary' ? {ok: false, message: "This file isn't text and can't be shown here."} : {ok: true, lines: problem === 'empty' ? [] : splitLines(text).map(t => ({text: t}))});
      })
      .catch(e => {
        if (alive) {setViewed({ok: false, message: `Couldn't read it: ${errorMessage(e)}`});}
      });
    return () => {
      alive = false;
    };
  }, [viewing, selectedValue]);
  const isAllowed = useCallback(
    (path: string): Allowed => {
      if (!selectedDef) {return {ok: true};}
      const problem = validateValues(defs, {...values, [selectedDef.name]: path}, declared, policy, boundNote ?? undefined).fields[selectedDef.name];
      return problem ? {ok: false, reason: problem} : {ok: true};
    },
    [selectedDef, defs, values, declared, policy, boundNote],
  );

  const fieldHeight = (d: ParamDef) => FIELD_HEIGHT[d.type] + (check.fields[d.name] ? PROBLEM_H : 0) + SPACING.md;

  const renderField = (d: ParamDef) => {
    const problem = check.fields[d.name];
    const label = (
      <View style={styles.labelRow}>
        <Text style={styles.label}>
          {d.label}
          {d.type === 'text' && d.optional ? <Text style={styles.muted}> (optional)</Text> : null}
        </Text>
        {tags[d.name]?.read ? <Tag text="READ RIGHTS" /> : null}
        {tags[d.name]?.change ? <Tag text="CHANGE RIGHTS" /> : null}
      </View>
    );
    let control: React.ReactNode;
    switch (d.type) {
      case 'bool': {
        const on = values[d.name] === true;
        control = (
          <Pressable onPress={() => set(d.name, !on)} style={styles.checkRow} accessibilityRole="checkbox" accessibilityState={{checked: on}}>
            <View style={[styles.box, on && styles.boxOn]}>
              <Text style={styles.boxMark}>{on ? '✓' : ''}</Text>
            </View>
            <Text style={styles.label}>{d.label}</Text>
          </Pressable>
        );
        break;
      }
      case 'text':
        control = (
          <View style={styles.fieldRow}>
            <ClipboardTextInput value={String(values[d.name] ?? '')} onChangeText={t => set(d.name, t)} placeholderColor="#767676" textColor={textColor} borderColor={borderColor} />
          </View>
        );
        break;
      case 'number': {
        const step = d.step ?? 1;
        const n = Number(values[d.name]);
        const bump = (delta: number) => {
          const next = Number.isFinite(n) ? n + delta : d.min ?? 0;
          const clamped = Math.min(d.max ?? Infinity, Math.max(d.min ?? -Infinity, next));
          set(d.name, clamped);
          setNumberText(prev => ({...prev, [d.name]: String(clamped)}));
        };
        control = (
          <View style={styles.fieldRow}>
            <PillButton label="−" onPress={() => bump(-step)} textColor={textColor} borderColor={borderColor} />
            <View style={styles.numberField}>
              <ClipboardTextInput
                value={numberText[d.name] ?? ''}
                onChangeText={t => {
                  setNumberText(prev => ({...prev, [d.name]: t}));
                  set(d.name, /^-?\d+(\.\d+)?$/.test(t.trim()) ? Number(t.trim()) : Number.NaN);
                }}
                placeholderColor="#767676"
                textColor={textColor}
                borderColor={borderColor}
              />
            </View>
            <PillButton label="+" onPress={() => bump(step)} textColor={textColor} borderColor={borderColor} />
          </View>
        );
        break;
      }
      default: {
        const on = selected === d.name;
        const value = String(values[d.name] ?? '');
        const hint = d.defaultCurrent && value && value === defaultValues([d], boundNote ?? undefined)[d.name]
          ? d.type === 'folder' ? 'folder of the open note' : 'the open note'
          : d.inRoot ?? '';
        control = (
          <Pressable onPress={() => setSelected(d.name)} style={[styles.pick, on && styles.pickOn]} accessibilityState={{selected: on}}>
            <View style={styles.pickText}>
              <Text style={[styles.pickValue, on && styles.onText]} numberOfLines={1}>
                {value ? (d.type === 'folder' ? value : value.slice(value.lastIndexOf('/') + 1)) : 'Nothing picked yet'}
              </Text>
              {hint ? <Text style={[styles.muted, on && styles.onTextMuted]} numberOfLines={1}>{hint}</Text> : null}
            </View>
            <Text style={[styles.pickMarker, on && styles.onText]}>{on ? 'Choosing →' : 'Change'}</Text>
          </Pressable>
        );
      }
    }
    return (
      <View style={[styles.field, {height: fieldHeight(d) - SPACING.md}]}>
        {d.type === 'bool' ? (
          <View style={styles.labelRow}>
            {control}
            {tags[d.name]?.read ? <Tag text="READ RIGHTS" /> : null}
          </View>
        ) : (
          <>
            {label}
            {control}
          </>
        )}
        {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.bar}>
        <Pressable onPress={onBack} hitSlop={8} accessibilityLabel="Back to the script">
          <Text style={styles.barText}>‹ Back</Text>
        </Pressable>
        <Text style={[styles.barText, styles.barTitle]} numberOfLines={1}>Run {script.name}</Text>
        <View style={styles.spacer} />
        <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close SuperRunner">
          <Text style={styles.barText}>✕</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
        <View style={styles.columns}>
          <View style={styles.settings}>
            <View style={[styles.fromRow, {borderColor}]}>
              <Text style={styles.muted}>
                {boundNote === undefined ? 'Loading…' : from === 'last' && last ? `From your last run · ${clockTime(last.at)}` : 'Defaults'}
              </Text>
              <PillButton label="Reset to defaults" onPress={() => fill(defaultValues(defs, boundNote ?? undefined), 'defaults')} textColor={textColor} borderColor={borderColor} />
            </View>
            <PagedSection<ParamDef>
              header="Settings"
              rows={defs}
              rowHeight={fieldHeight}
              heightKey={`params:${script.file}`}
              resetKey={script.file}
              renderRow={renderField}
              textColor={textColor}
              borderColor={borderColor}
            />
          </View>
          {selectedDef && viewing && selectedValue ? (
            <View style={[styles.picker, {borderColor}]}>
              <View style={styles.viewBar}>
                <Text style={styles.label} numberOfLines={1}>{selectedValue.slice(selectedValue.lastIndexOf('/') + 1)}</Text>
                <PillButton label="‹ Back to picker" onPress={() => setViewing(false)} textColor={textColor} borderColor={borderColor} />
              </View>
              {viewed === null ? (
                <Text style={styles.muted}>Loading…</Text>
              ) : viewed.ok ? (
                <WrappedTextView
                  header={`${viewed.lines.length} line${viewed.lines.length === 1 ? '' : 's'}`}
                  lines={viewed.lines}
                  resetKey={selectedValue}
                  heightKey="params:view"
                  emptyHint="Empty file."
                  textColor={textColor}
                  borderColor={borderColor}
                />
              ) : (
                <StatusLine text={viewed.message} strong />
              )}
            </View>
          ) : selectedDef ? (
            <View style={[styles.picker, {borderColor}]}>
              {selectedDef.type === 'file' && selectedValue ? (
                <View style={styles.viewBar}>
                  <Text style={styles.muted} numberOfLines={1}>Picked: {selectedValue.slice(selectedValue.lastIndexOf('/') + 1)}</Text>
                  <PillButton label="View" onPress={() => setViewing(true)} textColor={textColor} borderColor={borderColor} />
                </View>
              ) : null}
              <FolderPicker
                key={selectedDef.name}
                mode={selectedDef.type as 'folder' | 'note' | 'file'}
                exts={selectedDef.type === 'note' ? ['note'] : selectedDef.accept ?? PARAM_FILE_TYPES}
                root={selectedDef.inRoot ?? null}
                start={String(values[selectedDef.name] ?? '') || null}
                title={`${selectedDef.label} · pick a ${selectedDef.type}`}
                caption={selectedDef.type === 'file' ? 'Files in EXPORT/SuperRunner/Data are always readable; elsewhere your Settings decide.' : 'Greyed: outside what your Settings allow.'}
                isAllowed={isAllowed}
                onPick={path => set(selectedDef.name, path)}
                heightKey="params:picker"
              />
            </View>
          ) : null}
        </View>

        <View style={[styles.rights, {borderColor}]}>
          <Text style={styles.rightsTitle}>Rights for this run <Text style={styles.muted}>from the tagged fields</Text></Text>
          {box.map((l, i) => (
            <View key={i} style={styles.rightsLine}>
              <Text style={styles.rightsLabel}>{l.label}</Text>
              <Text style={styles.rightsWhat}>
                <Text style={styles.bold}>{l.what}</Text>
                <Text style={styles.muted}>
                  {l.from.length ? ` · from "${l.from.join('", "')}"` : ' · from the script'}
                  {l.data ? ' · Data is always readable' : ''}
                  {l.label === 'May propose' ? ' · reviewed before Apply' : ''}
                </Text>
              </Text>
            </View>
          ))}
          {check.general.length ? (
            <StatusLine text={`Not allowed: ${check.general.join(' ')}`} strong action={{label: 'Settings', onPress: onOpenSettings}} />
          ) : (
            <Text style={styles.fits}>{hasProblem ? 'Fix the marked fields to run.' : "✓ Within what SuperRunner's Settings allow"}</Text>
          )}
        </View>
        {boundNote === null ? <StatusLine text="Open a note first: scripts run on the note SuperRunner was opened from." strong /> : null}

        <View style={styles.actions}>
          <PillButton label="Back to script" onPress={onBack} size="large" textColor={textColor} borderColor={borderColor} />
          <PillButton
            label={running ? 'Running…' : 'Run'}
            onPress={() => onRun({values, sha256: script.sha256 ?? undefined})}
            disabled={running || hasProblem || !boundNote}
            primary
            size="large"
            textColor={textColor}
            borderColor={borderColor}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  bar: {backgroundColor: '#000000', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, minHeight: 40},
  barText: {color: '#ffffff', fontSize: FONT.medium, marginRight: 20},
  barTitle: {fontWeight: '700', flexShrink: 1},
  spacer: {flex: 1},
  body: {flex: 1, padding: SPACING.base},
  columns: {flex: 1, flexDirection: 'row'},
  settings: {flex: 1, marginRight: SPACING.base},
  picker: {width: 520, borderWidth: 2, borderRadius: 6, padding: SPACING.md},
  fromRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, paddingBottom: SPACING.sm, marginBottom: SPACING.sm},
  field: {marginBottom: SPACING.md},
  labelRow: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', minHeight: LABEL_H},
  label: {fontSize: FONT.medium, fontWeight: '500', color: '#000000', marginRight: SPACING.sm},
  tag: {fontSize: 12, fontWeight: '700', color: '#000000', borderWidth: 1.5, borderColor: '#000000', borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1, marginRight: SPACING.xs},
  muted: {fontSize: FONT.small, color: '#666666', fontWeight: '400'},
  fieldRow: {flexDirection: 'row', alignItems: 'center', minHeight: 44},
  numberField: {width: 140, flexDirection: 'row', marginHorizontal: SPACING.sm},
  checkRow: {flexDirection: 'row', alignItems: 'center', minHeight: 48},
  box: {width: 30, height: 30, borderWidth: 2, borderColor: '#000000', alignItems: 'center', justifyContent: 'center', marginRight: SPACING.md},
  boxOn: {backgroundColor: '#000000'},
  boxMark: {color: '#ffffff', fontWeight: '700'},
  pick: {minHeight: 60, borderWidth: 2, borderColor: '#000000', borderRadius: 8, flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md},
  pickOn: {backgroundColor: '#000000', borderWidth: 3},
  pickText: {flex: 1, marginRight: SPACING.sm},
  pickValue: {fontSize: FONT.medium, color: '#000000'},
  pickMarker: {fontSize: FONT.small, fontWeight: '700', color: '#000000'},
  onText: {color: '#ffffff'},
  onTextMuted: {color: '#dddddd'},
  problem: {fontSize: FONT.small, color: '#000000', fontWeight: '700', minHeight: PROBLEM_H, paddingTop: 2},
  rights: {borderWidth: 2, borderRadius: 6, padding: SPACING.md, marginTop: SPACING.base},
  rightsTitle: {fontSize: FONT.medium, fontWeight: '700', marginBottom: SPACING.xs},
  rightsLine: {flexDirection: 'row', paddingVertical: 3},
  rightsLabel: {width: 120, fontSize: FONT.small, color: '#000000'},
  rightsWhat: {flex: 1, fontSize: FONT.small, color: '#000000'},
  bold: {fontWeight: '700'},
  fits: {fontSize: FONT.small, color: '#000000', borderTopWidth: 1, borderColor: '#dddddd', marginTop: SPACING.xs, paddingTop: SPACING.xs},
  viewBar: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.sm},
  actions: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: SPACING.base},
});
