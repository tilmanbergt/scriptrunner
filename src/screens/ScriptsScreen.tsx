/**
 * Scripts (docs/dev/history/technical-design-mvp.md §3.9, canvas "1 · Scripts"): the scripts in
 * EXPORT/SuperRunner/Scripts on the left, the selected one on the right with what it declares, its
 * source and Run. Each script is checked against the runner policy (design-runner-policy.md §5.1):
 * one that needs more than allowed says what, and Run is disabled. Lists page, they never scroll.
 * The source is fully readable: long lines wrap. A script with `// @param` lines shows Run… instead
 * of Run, which opens its settings (design-script-parameters.md §8, step 1). Two tabs split the person's
 * scripts from the bundled examples in Scripts/Examples (technical-design-examples-and-parsing.md §7).
 */
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import CountTabs from '../ui/CountTabs';
import PagedSection from '../ui/PagedSection';
import PillButton from '../ui/PillButton';
import StatusLine from '../ui/StatusLine';
import {FONT, SPACING, useThemeColors} from '../ui/theme';
import {describeExcess, Fit, fitsPolicy} from '../domain/policy';
import {describeDeclared} from '../domain/params';
import {Rights, storageRelative} from '../domain/rights';
import {clockTime} from '../domain/runLogFormat';
import {displayPath, fileName, SCRIPTS_FOLDER} from '../supernote/devicePaths';
import {EXAMPLES_FOLDER} from '../domain/limits';
import {getCurrentFile, isNotePath} from '../supernote/hostContext';
import {ensureFileReadPermission} from '../supernote/pluginPermissions';
import {cachedCatalog, loadCatalog, ScriptEntry} from '../runner/scriptCatalog';
import {isBundledExample, subscribeExamples} from '../runner/examples';
import {getPolicy, subscribePolicy} from '../runner/policyStore';
import {hasRunBefore, subscribeSettings} from '../runner/settingsStore';
import {useEinkRefreshOnLoad} from '../utils/screenRefresh';

interface Props {
  onRun: (file: string) => void;
  /** Opens the settings of a script with parameters (Run…). */
  onFill: (script: ScriptEntry) => void;
  /** file → time of its last run in this session. */
  lastRuns: Record<string, number>;
  running: boolean;
  onOpenSettings: () => void;
}

function fitOf(rights: Rights | null, note: string | null): Fit | null {
  return rights ? fitsPolicy(rights, getPolicy(), note ? storageRelative(note) : undefined) : null;
}

/** The list row's second line: the problem, the fit, or the description. */
function rowCaption(s: ScriptEntry, fit: Fit | null): string {
  if (s.problem) {return s.problem;}
  if (fit?.kind === 'exceeds') {return `needs more than allowed: ${fit.excess.map(e => describeExcess(e).split(',')[0]).join('; ')}`;}
  if (fit?.kind === 'depends' && fit.folders.length) {return `only on notes in ${fit.folders.join(', ')}`;}
  if (s.params.length) {return `${s.params.length} setting${s.params.length === 1 ? '' : 's'} to fill in`;}
  return s.desc ?? s.file;
}

/**
 * A script that has never run on this device in this version (isolation design §1.4). A bundled example
 * exactly as SuperRunner wrote it isn't flagged; one edited on a computer is.
 */
function isNew(s: ScriptEntry): boolean {
  if (s.example && isBundledExample(s.file, s.sha256)) {return false;}
  return s.sha256 !== null && !hasRunBefore(s.file, s.sha256);
}

type Group = 'mine' | 'examples';

/** The tab last shown, kept while SuperRunner runs (the screen is rebuilt on every return to it); null: not chosen yet. */
let shownGroup: Group | null = null;

/** Test helper. */
export function resetShownGroupForTests(): void {
  shownGroup = null;
}

/** The person's own scripts first; the examples only while there are none of those. */
function defaultGroup(all: ScriptEntry[]): Group {
  return !all.some(s => !s.example) && all.some(s => s.example) ? 'examples' : 'mine';
}

/** Warnings listed in the detail panel; the rest are in the run log (design-script-isolation.md §13). */
const WARNINGS_SHOWN = 2;

const ROW_HEIGHT = 64;
/** Source rows wrap: one line of code is this high, and about this many characters fit on it. */
const SOURCE_LINE_HEIGHT = 20;
const SOURCE_CHARS_PER_LINE = 60;

/** The height a source line takes once wrapped; over-predicting leaves a small gap, never a cut line. */
function sourceRowHeight(r: {text: string}): number {
  const chars = r.text.replace(/\t/g, '  ').length;
  return Math.max(1, Math.ceil(chars / SOURCE_CHARS_PER_LINE)) * SOURCE_LINE_HEIGHT + 2;
}

export default function ScriptsScreen({onRun, onFill, lastRuns, running, onOpenSettings}: Props): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  // The list as last loaded shows at once; loading again only checks new or changed files (scriptCatalog).
  const [loading, setLoading] = useState(() => cachedCatalog() === null);
  const [scripts, setScripts] = useState<ScriptEntry[]>(() => cachedCatalog() ?? []);
  const [status, setStatus] = useState<{text: string; needsRead?: boolean} | null>(null);
  const [group, setGroupState] = useState<Group>(() => shownGroup ?? defaultGroup(cachedCatalog() ?? []));
  const [selected, setSelected] = useState<string | null>(
    () => (cachedCatalog() ?? []).find(s => s.example === (group === 'examples'))?.file ?? null,
  );
  const [note, setNote] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  /** The Reload link checks every file again, not only new or changed ones. */
  const reloadAll = useRef(false);
  useEinkRefreshOnLoad(loading);
  const [, setPolicyTick] = useState(0);
  useEffect(() => subscribePolicy(() => setPolicyTick(t => t + 1)), []);
  useEffect(() => subscribeSettings(() => setPolicyTick(t => t + 1)), []);
  useEffect(() => subscribeExamples(() => setReloadKey(k => k + 1)), []);

  const load = useCallback(async () => {
    if (cachedCatalog() === null || reloadAll.current) {setLoading(true);}
    const options = {fresh: reloadAll.current};
    reloadAll.current = false;
    const [catalog, current] = await Promise.all([loadCatalog(options), getCurrentFile().catch(() => ({path: null, page: 0}))]);
    setNote(isNotePath(current.path) ? current.path : null);
    if (catalog.ok) {
      const g = shownGroup ?? defaultGroup(catalog.scripts);
      const inGroup = catalog.scripts.filter(s => s.example === (g === 'examples'));
      setScripts(catalog.scripts);
      setGroupState(g);
      setStatus(catalog.foldersReady ? null : {text: "EXPORT/SuperRunner couldn't be created: writing isn't allowed."});
      setSelected(prev => (prev && inGroup.some(s => s.file === prev) ? prev : inGroup[0]?.file ?? null));
    } else {
      setScripts([]);
      setStatus({text: catalog.message, needsRead: catalog.reason === 'read'});
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const mine = useMemo(() => scripts.filter(s => !s.example), [scripts]);
  const examples = useMemo(() => scripts.filter(s => s.example), [scripts]);
  const shown = group === 'examples' ? examples : mine;
  const setGroup = (g: Group) => {
    shownGroup = g;
    setGroupState(g);
    setSelected((g === 'examples' ? examples : mine)[0]?.file ?? null);
  };

  const current = scripts.find(s => s.file === selected) ?? null;
  const sourceLines = useMemo(() => (current?.source ?? '').replace(/\r\n/g, '\n').split('\n'), [current]);
  const currentFit = current ? fitOf(current.rights, note) : null;
  const blocked = currentFit?.kind === 'exceeds';

  return (
    <View style={styles.root}>
      <View style={styles.left}>
        <CountTabs<Group>
          tabs={[
            {key: 'mine', label: 'My scripts', count: mine.length},
            {key: 'examples', label: 'Examples', count: examples.length},
          ]}
          active={group}
          onSelect={setGroup}
          borderColor={borderColor}
        />
        <PagedSection<ScriptEntry>
          header={`${displayPath(group === 'examples' ? `${SCRIPTS_FOLDER}/${EXAMPLES_FOLDER}` : SCRIPTS_FOLDER)} · ${shown.length} script${shown.length === 1 ? '' : 's'}`}
          headerAccessory={
            <Pressable
              onPress={() => {
                reloadAll.current = true;
                setReloadKey(k => k + 1);
              }}
              hitSlop={8}>
              <Text style={styles.link}>Reload</Text>
            </Pressable>
          }
          rows={shown}
          rowHeight={() => ROW_HEIGHT}
          heightKey="scripts:list"
          resetKey={group}
          emptyHint={loading ? 'Loading…' : emptyHint(group, examples.length)}
          renderRow={s => {
            const on = s.file === selected;
            const last = lastRuns[s.file];
            const fit = fitOf(s.rights, note);
            const fresh = !s.problem && fit?.kind !== 'exceeds' && isNew(s);
            const flagged = !!s.problem || fit?.kind === 'exceeds' || fresh;
            return (
              <Pressable onPress={() => setSelected(s.file)} style={[styles.row, {borderColor}, on && styles.rowOn]}>
                <View style={styles.rowText}>
                  <Text style={[styles.rowName, on && styles.onText]} numberOfLines={1}>{s.name}</Text>
                  <Text style={[styles.rowDesc, on && styles.onText]} numberOfLines={1}>
                    {rowCaption(s, fit)}
                  </Text>
                </View>
                <Text style={[styles.rowMeta, on && styles.onText, flagged ? styles.bold : null]}>
                  {s.problem ? '● error' : fit?.kind === 'exceeds' ? '● too much' : fresh ? 'new' : last ? clockTime(last) : 'never'}
                </Text>
              </Pressable>
            );
          }}
          textColor={textColor}
          borderColor={borderColor}
        />
        {status ? (
          <StatusLine
            text={status.text}
            strong
            action={status.needsRead ? {label: 'Allow', onPress: async () => {
              if (await ensureFileReadPermission()) {setReloadKey(k => k + 1);}
            }} : undefined}
          />
        ) : null}
        <Text style={styles.hint}>
          Scripts work on the note that is open. They never change it on their own: changes are listed first, and only
          Apply writes them. Every run's log is saved to EXPORT/SuperRunner/Logs.
        </Text>
      </View>

      <View style={styles.panel}>
        {current ? (
          <>
            <Text style={styles.title} numberOfLines={2}>{current.name}</Text>
            <Text style={styles.caption}>
              {current.file} · {sourceLines.length} lines
              {current.params.length ? ` · ${current.params.length} setting${current.params.length === 1 ? '' : 's'} to fill in` : ''}
            </Text>
            {current.example ? <StatusLine text={exampleHint(current)} /> : null}
            {current.desc ? <Text style={styles.desc}>{current.desc}</Text> : null}
            <View style={[styles.facts, {borderColor}]}>
              <Fact label="Runs on" value={note ? fileName(note) : 'no note open'} strong />
              {current.rights ? (
                <Text style={styles.rights}>This script {describeDeclared(current.rights, current.params).join('; ')}.</Text>
              ) : null}
            </View>
            {current.problem ? <StatusLine text={`Won't run: ${current.problem}`} strong /> : null}
            {currentFit?.kind === 'exceeds' ? (
              <StatusLine
                text={`Won't run: it needs more than SuperRunner allows. ${currentFit.excess.map(describeExcess).join(' ')}`}
                strong
                action={{label: 'Settings', onPress: onOpenSettings}}
              />
            ) : null}
            {currentFit?.kind === 'depends' && currentFit.folders.length ? <StatusLine text={`Runs only on notes in ${currentFit.folders.join(', ')}.`} /> : null}
            {!current.problem && !blocked && isNew(current) ? (
              <StatusLine text="New script: it hasn't run here in this version. Check what it declares above; it can only propose changes, and you see each one before Apply." strong />
            ) : null}
            {!current.problem && current.warnings.length ? (
              <>
                <StatusLine
                  text={`${current.warnings.length} ${current.warnings.length === 1 ? 'warning' : 'warnings'}: on the Supernote, let and const act like var, so this script may not do what it reads. It still runs.`}
                  strong
                />
                {current.warnings.slice(0, WARNINGS_SHOWN).map(w => <StatusLine key={w.message} text={w.message} />)}
                {current.warnings.length > WARNINGS_SHOWN ? (
                  <StatusLine text={`+ ${current.warnings.length - WARNINGS_SHOWN} more, listed at the start of the run log.`} />
                ) : null}
              </>
            ) : null}
            <View style={styles.source}>
              <PagedSection<{n: number; text: string}>
                header="Script"
                rows={sourceLines.map((text, i) => ({n: i + 1, text}))}
                rowHeight={sourceRowHeight}
                resetKey={current.file}
                heightKey="scripts:source"
                renderRow={r => (
                  <View style={[styles.codeRow, {height: sourceRowHeight(r)}]}>
                    <Text style={styles.lineNo}>{r.n}</Text>
                    <Text style={styles.code}>{r.text}</Text>
                  </View>
                )}
                textColor={textColor}
                borderColor={borderColor}
              />
            </View>
            <View style={styles.actions}>
              <Text style={styles.caption}>
                {current.params.length ? `Next: fill in ${current.params.length} setting${current.params.length === 1 ? '' : 's'}, then Run.` : 'Nothing changes until you review and apply.'}
              </Text>
              <PillButton
                label={running ? 'Running…' : current.params.length ? 'Run…' : 'Run'}
                onPress={() => (current.params.length ? onFill(current) : onRun(current.file))}
                disabled={running || !note || !!current.problem || blocked}
                primary
                size="large"
                textColor={textColor}
                borderColor={borderColor}
              />
            </View>
          </>
        ) : (
          <Text style={styles.caption}>{loading ? 'Loading…' : 'Choose a script on the left.'}</Text>
        )}
      </View>
    </View>
  );
}

function emptyHint(group: Group, exampleCount: number): string {
  if (group === 'examples') {return 'No examples here: Settings → Write examples again puts them back.';}
  const examples = exampleCount ? 'The examples are in the Examples tab. ' : '';
  return `${examples}Your own scripts go into EXPORT/SuperRunner/Scripts (or copy an example there); then tap Reload.`;
}

function exampleHint(s: ScriptEntry): string {
  const copy = 'To change it, copy it from Scripts/Examples to Scripts (file manager) and edit the copy on a computer.';
  return isBundledExample(s.file, s.sha256)
    ? `Example: replaced when SuperRunner is updated. ${copy}`
    : `Example, changed since SuperRunner wrote it: it will be replaced when SuperRunner is updated. ${copy}`;
}

function Fact({label, value, strong}: {label: string; value: string; strong?: boolean}): React.JSX.Element {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={[styles.factValue, strong && styles.bold]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, flexDirection: 'row', padding: SPACING.base},
  left: {flex: 5, marginRight: SPACING.base},
  panel: {flex: 6, borderWidth: 2, borderColor: '#000000', borderRadius: 6, padding: SPACING.base},
  link: {fontSize: FONT.small, textDecorationLine: 'underline', marginLeft: SPACING.sm},
  row: {height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingHorizontal: SPACING.sm},
  rowOn: {backgroundColor: '#000000'},
  rowText: {flex: 1, marginRight: SPACING.sm},
  rowName: {fontSize: FONT.medium, color: '#000000'},
  rowDesc: {fontSize: FONT.small, color: '#666666'},
  rowMeta: {fontSize: FONT.small, color: '#666666'},
  onText: {color: '#ffffff'},
  bold: {fontWeight: '700'},
  hint: {fontSize: FONT.small, color: '#666666', marginTop: SPACING.md, lineHeight: 21},
  title: {fontSize: FONT.large, fontWeight: '700'},
  caption: {fontSize: FONT.small, color: '#666666', flexShrink: 1, marginRight: SPACING.sm},
  facts: {borderTopWidth: 1, borderBottomWidth: 1, marginVertical: SPACING.md, paddingVertical: SPACING.xs},
  fact: {flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4},
  factLabel: {fontSize: FONT.medium, color: '#000000'},
  factValue: {fontSize: FONT.medium, color: '#000000', flexShrink: 1, marginLeft: SPACING.base},
  desc: {fontSize: FONT.medium, color: '#000000', marginTop: SPACING.sm, lineHeight: 26},
  rights: {fontSize: FONT.small, color: '#000000', paddingVertical: 4, lineHeight: 20},
  source: {flex: 1, minHeight: 120},
  codeRow: {flexDirection: 'row', alignItems: 'flex-start'},
  code: {flex: 1, fontFamily: 'monospace', fontSize: 14, lineHeight: SOURCE_LINE_HEIGHT, color: '#000000'},
  lineNo: {width: 34, marginRight: SPACING.sm, textAlign: 'right', fontFamily: 'monospace', fontSize: 14, lineHeight: SOURCE_LINE_HEIGHT, color: '#767676'},
  actions: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: SPACING.md},
});
