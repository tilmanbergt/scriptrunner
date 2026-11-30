/**
 * Last run (docs/dev/history/technical-design-mvp.md §3.9, canvas "2 · Read-only result" and
 * "3 · Review"): the run's log while it runs and after, and the proposed changes. While a script
 * runs, new log lines reach the screen at most every 500 ms with an explicit e-ink refresh (the
 * panel kept an old state without it, S0 §11).
 *
 * While running, the head shows the script's own time and the pages read ("Running… 0:42 · page 37
 * of 300 read"), updated every second. After the run: review (check/uncheck, details on the right,
 * Apply N changes / Discard), then the applied result per change with "Go to p. N".
 */
import React, {useEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import CountTabs from '../ui/CountTabs';
import PagedSection from '../ui/PagedSection';
import WrappedTextView from '../ui/WrappedTextView';
import {TextLine} from '../domain/textRows';
import PillButton from '../ui/PillButton';
import StatusLine from '../ui/StatusLine';
import {FONT, SPACING, useThemeColors} from '../ui/theme';
import {Change} from '../domain/plan';
import {clockTime, formatRunLogLine, RunLogLine} from '../domain/runLogFormat';
import {displayPath, fileName, LOGS_FOLDER} from '../supernote/devicePaths';
import {
  applyCurrentPlan,
  cancelRun,
  discardPlan,
  getRunState,
  cancelConfirm,
  confirmRemovals,
  goToNotePage,
  goToResult,
  setNoteChecked,
  startUndo,
  RunState,
  setAllChecked,
  subscribeRun,
  toggleChange,
} from '../runner/runController';
import {ChangeResult} from '../runner/applyEngine';
import {ResultRow} from '../runner/results';
import {formatDuration} from '../runner/scriptClock';
import {requestEinkRefresh} from '../utils/screenRefresh';

interface Props {
  onRunAgain: (file: string) => void;
  onDone: () => void;
  /** After "Go to p. N": close the panel so the note shows. */
  onShowNote: () => void;
  onOpenSettings: () => void;
  /** Opens the Outputs tab at a file the run wrote ("find-pages/report.txt"). */
  onOpenOutput: (path: string) => void;
}

type Tab = 'log' | 'changes' | 'results';

const SCREEN_FLUSH_MS = 500;
const RESULT_HEIGHT = 64;
const NOTE_ROW_HEIGHT = 44;
const SECTION_HEIGHT = 40;
/** The running head (time, pages read) is redrawn this often even when no log line comes. */
const RUNNING_TICK_MS = 1000;
const DETAILS_WIDTH = 300;

/**
 * While a script runs, the Log tab shows only its newest lines: paging the whole log on every redraw
 * grows with the log and slowed a 625-note run by ~11 s (docs/dev/performance.md, run 4). The whole
 * log is paged once the run has ended.
 */
const LIVE_LOG_LINES = 40;

/** Each log line as text to show, made once (a line never changes); the viewer wraps it into rows. */
const logTexts = new WeakMap<RunLogLine, TextLine>();

function logText(line: RunLogLine): TextLine {
  let t = logTexts.get(line);
  if (t === undefined) {
    t = {text: formatRunLogLine(line), tone: line.kind === 'error' ? 'bold' : line.kind === 'trace' ? 'muted' : 'plain'};
    logTexts.set(line, t);
  }
  return t;
}

/** Re-renders on run changes, but at most every SCREEN_FLUSH_MS, each time with an e-ink refresh. */
function useThrottledRun(): RunState | null {
  const [, setTick] = useState(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const kick = () => {
      if (pending.current) {return;}
      pending.current = setTimeout(() => {
        pending.current = null;
        setTick(t => t + 1);
        requestEinkRefresh();
      }, SCREEN_FLUSH_MS);
    };
    let unsubLog: (() => void) | null = null;
    const attach = () => {
      unsubLog?.();
      unsubLog = getRunState()?.log.subscribe(kick) ?? null;
    };
    attach();
    const unsubRun = subscribeRun(() => {
      attach();
      kick();
    });
    const ticker = setInterval(() => {
      const st = getRunState();
      if (st && (st.status === 'starting' || st.status === 'running' || st.applying)) {kick();}
    }, RUNNING_TICK_MS);
    return () => {
      unsubRun();
      unsubLog?.();
      clearInterval(ticker);
      if (pending.current) {clearTimeout(pending.current);}
    };
  }, []);
  return getRunState();
}

const RESULT_MARK: Record<ChangeResult, string> = {applied: '✓', skipped: '–', failed: '✗', 'not applied': '·'};

/** What a change row says, after "p. N". */
function changeText(c: Change): {main: string; detail: string} {
  switch (c.kind) {
    case 'addRect':
      return {main: 'Add rectangle', detail: `${c.rect.x},${c.rect.y} · ${c.rect.w}×${c.rect.h}`};
    case 'addKeyword':
      return {main: `+ keyword "${c.text}"`, detail: c.why ?? ''};
    case 'renameKeyword':
      return {main: `"${c.from}" → "${c.to}"`, detail: c.why ?? ''};
    case 'removeKeyword':
      return {main: `− keyword "${c.text}"`, detail: c.why ?? ''};
  }
}

function runningText(run: RunState): string {
  const p = run.progress;
  const parts = [`Running… ${formatDuration(run.clock?.scriptMs() ?? 0)}`];
  if (p.notesListed > 0) {
    parts.push(`note ${p.notesRead} of ${p.notesListed} read`);
  } else if (p.lastPage !== null && run.scope) {
    parts.push(`page ${p.lastPage} of ${run.scope.pageCount} read`);
    if (p.pagesRead > 1) {parts.push(`${p.pagesRead} pages so far`);}
  }
  if (run.traced) {parts.push('tracing');}
  return parts.join(' · ');
}

/** The changes list: one header row per note (with its own checkbox) when the plan has several notes. */
type ChangeRow = {kind: 'note'; note: string; count: number; checked: number} | {kind: 'change'; change: Change};

function changeRows(changes: Change[]): ChangeRow[] {
  const notes = [...new Set(changes.map(c => c.note))];
  if (notes.length <= 1) {return changes.map(change => ({kind: 'change', change}));}
  return notes.flatMap(note => {
    const inNote = changes.filter(c => c.note === note);
    return [{kind: 'note' as const, note, count: inNote.length, checked: inNote.filter(c => c.checked).length}, ...inNote.map(change => ({kind: 'change' as const, change}))];
  });
}

const KIND_WORDS: Record<Change['kind'], string> = {
  addRect: 'Add rectangle',
  addKeyword: 'Add keyword',
  renameKeyword: 'Rename keyword',
  removeKeyword: 'Remove keyword',
};

function Details({change, total, result}: {change: Change; total: number; result: ChangeResult | null}): React.JSX.Element {
  const rows: Array<[string, string]> = [
    ['Change', `${change.id} of ${total}`],
    ['Kind', KIND_WORDS[change.kind]],
    ['Note', displayPath(change.note)],
    ['Page', String(change.page + 1)],
  ];
  if (change.kind === 'addRect') {
    rows.push(['Position', `x ${change.rect.x}, y ${change.rect.y}`], ['Size', `${change.rect.w} × ${change.rect.h} px`], ['Layer', 'main'], ['Pen', 'the pen selected when you apply']);
  } else if (change.kind === 'renameKeyword') {
    rows.push(['Before', change.from], ['After', change.to]);
  } else {
    rows.push(['Keyword', change.text]);
  }
  if (change.why) {rows.push(['Why', change.why]);}
  rows.push(['From', change.line ? `line ${change.line}` : 'line unknown']);
  if (change.via) {rows.push(['Via', change.via]);}
  if (result) {rows.push(['Result', result]);}
  return (
    <View style={styles.details}>
      {rows.map(([k, v]) => (
        <View key={k} style={styles.detailRow}>
          <Text style={styles.detailKey}>{k}</Text>
          <Text style={styles.detailValue}>{v}</Text>
        </View>
      ))}
    </View>
  );
}

export default function LastRunScreen({onRunAgain, onDone, onShowNote, onOpenSettings, onOpenOutput}: Props): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  const run = useThrottledRun();
  const [tab, setTab] = useState<Tab>('log');
  const [selected, setSelected] = useState<number | null>(null);
  const planCount = run?.plan?.changes.length ?? 0;
  const resultRows = run?.results?.rows ?? [];
  const hasResults = !!run?.results && !run.results.empty;
  useEffect(() => {
    if (run?.status === 'done' && planCount > 0) {setTab('changes');} else if (run?.status === 'done' && hasResults) {setTab('results');}
    setSelected(null);
  }, [run?.status, run?.runId, planCount, hasResults]);

  if (!run) {
    return (
      <View style={styles.root}>
        <Text style={styles.caption}>No script has run yet. Choose one under Scripts and tap Run.</Text>
      </View>
    );
  }

  const running = run.status === 'starting' || run.status === 'running';
  const lines = run.log.lines;
  const logRows = running ? lines.slice(-LIVE_LOG_LINES) : lines;
  const plan = run.plan;
  const applied = run.applied;
  const reviewing = !!plan && !applied;
  const checkedCount = plan?.changes.filter(c => c.checked).length ?? 0;
  const busy = run.applying;
  const selectedChange = plan?.changes.find(c => c.id === selected) ?? plan?.changes[0] ?? null;

  const statusText =
    run.status === 'starting' ? 'Starting…' :
    run.status === 'running' ? 'Running…' :
    run.status === 'refused' ? "Didn't run" :
    run.status === 'failed' ? 'Failed' :
    busy ? 'Applying…' :
    applied ? (applied.failed || applied.notApplied ? 'Partly applied' : 'Applied') :
    planCount > 0 ? 'Nothing changed yet' : 'Read only';

  const rows = changeRows(plan?.changes ?? []);
  const firstFailed = applied ? rows.findIndex(r => r.kind === 'change' && applied.results[r.change.id] === 'failed') : -1;
  const removals = plan?.changes.filter(c => c.checked && c.kind === 'removeKeyword').length ?? 0;

  return (
    <View style={styles.root}>
      <View style={styles.headRow}>
        <View style={styles.head}>
          <Text style={styles.title} numberOfLines={1}>{run.script}</Text>
          <Text style={styles.caption}>
            {running
              ? runningText(run)
              : `ran ${clockTime(run.startedAt)}${run.ms !== null ? ` · ${(run.ms / 1000).toFixed(1)} s` : ''}${run.traced ? ' · traced' : ''}`}
          </Text>
        </View>
        <Text style={[styles.badge, run.status === 'failed' || run.status === 'refused' ? styles.badgeFilled : null]}>{statusText}</Text>
      </View>

      {run.message ? (
        <StatusLine
          text={run.message}
          strong
          action={run.refusal === 'policy' ? {label: 'Settings', onPress: onOpenSettings} : undefined}
        />
      ) : null}
      {run.applyMessage ? (
        <StatusLine
          text={run.applyMessage}
          strong
          action={/settings changed since/.test(run.applyMessage) ? {label: 'Settings', onPress: onOpenSettings} : undefined}
        />
      ) : null}

      {run.outputs?.written.length ? (
        <View style={styles.outputs}>
          <Text style={styles.caption}>Wrote </Text>
          {run.outputs.written.map(w => (
            <Pressable key={w.path} onPress={() => onOpenOutput(w.path.replace(/^Outputs\//, ''))} hitSlop={6} accessibilityRole="link">
              <Text style={styles.outputLink}>EXPORT/SuperRunner/{w.path}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {run.outputs?.problem ? <StatusLine text={`${run.outputs.problem}.`} strong /> : null}

      <CountTabs<Tab>
        tabs={[
          {key: 'changes', label: 'Changes', count: planCount},
          {key: 'results', label: 'Results', count: run.results?.reportedRows ?? 0},
          {key: 'log', label: 'Log', count: lines.length},
        ]}
        active={tab}
        onSelect={setTab}
        borderColor={borderColor}
      />

      <View style={styles.list}>
        {tab === 'results' ? (
          <PagedSection<ResultRow>
            header={run.results?.counts.size ? run.results.countsLine() : 'Results'}
            rows={resultRows}
            rowHeight={r => (r.kind === 'section' ? SECTION_HEIGHT : RESULT_HEIGHT)}
            isCountableRow={r => r.kind === 'row'}
            resetKey={run.runId}
            heightKey="lastRun:results"
            emptyHint={run.results?.dropped ? 'See the log.' : 'This run reported no results.'}
            renderRow={r =>
              r.kind === 'section' ? (
                <Text style={[styles.sectionRow, {borderColor}]} numberOfLines={1}>{r.title}</Text>
              ) : (
                <View style={[styles.resultRow, {borderColor}]}>
                  <View style={styles.resultText}>
                    <Text style={styles.resultMain} numberOfLines={2}>{r.text}</Text>
                    <Text style={styles.caption} numberOfLines={1}>
                      {r.noteName ?? ''}{r.page ? ` · p. ${r.page}` : ''}
                    </Text>
                  </View>
                  {r.notePath && !running ? (
                    <PillButton
                      label={r.page ? `Go to p. ${r.page}` : 'Open'}
                      onPress={() => {
                        goToResult(r).then(ok => (ok ? onShowNote() : undefined)).catch(() => undefined);
                      }}
                      textColor={textColor}
                      borderColor={borderColor}
                    />
                  ) : null}
                </View>
              )
            }
            textColor={textColor}
            borderColor={borderColor}
          />
        ) : tab === 'log' ? (
          <WrappedTextView
            header={
              running && lines.length > LIVE_LOG_LINES
                ? `Log: newest ${LIVE_LOG_LINES} of ${lines.length} lines (all of them when the run ends)`
                : run.log.saveState === 'saved' ? `Saved: ${displayPath(LOGS_FOLDER)}/${run.log.fileName}` : 'Log'
            }
            lines={logRows.map(logText)}
            resetKey={`${run.runId}:${running ? 'live' : 'all'}`}
            jumpToEndKey={`${run.runId}:${lines.length}`}
            heightKey="lastRun:log"
            textColor={textColor}
            borderColor={borderColor}
          />
        ) : (
          <View style={styles.changesArea}>
            <View style={styles.changeList}>
              <PagedSection<ChangeRow>
                header={plan ? (plan.undoOf ? 'Undo' : Object.keys(plan.fingerprints).length > 1 ? `${Object.keys(plan.fingerprints).length} notes` : fileName(plan.note)) : 'Changes'}
                rows={rows}
                rowHeight={r => (r.kind === 'note' ? NOTE_ROW_HEIGHT : 48)}
                isCountableRow={r => r.kind === 'change'}
                resetKey={plan?.runId ?? run.runId}
                jumpTo={firstFailed >= 0 ? {key: `${run.runId}:failed`, index: firstFailed} : null}
                heightKey="lastRun:changes"
                emptyHint={run.applyMessage && !plan ? 'The plan was dropped. Run the script again.' : 'This run proposed no changes.'}
                renderRow={r => {
                  if (r.kind === 'note') {
                    const all = r.checked === r.count;
                    return (
                      <View style={[styles.noteRow, {borderColor}]}>
                        {applied ? null : (
                          <Pressable
                            onPress={() => setNoteChecked(r.note, !all)}
                            disabled={busy}
                            hitSlop={8}
                            accessibilityRole="checkbox"
                            accessibilityState={{checked: all}}
                            style={[styles.checkbox, all && styles.checkboxOn]}>
                            <Text style={styles.checkMark}>{all ? '✓' : r.checked > 0 ? '–' : ''}</Text>
                          </Pressable>
                        )}
                        <Text style={styles.noteTitle} numberOfLines={1}>{fileName(r.note)}</Text>
                        <Text style={styles.caption}>{r.checked} of {r.count}</Text>
                      </View>
                    );
                  }
                  const c = r.change;
                  const result = applied?.results[c.id] ?? null;
                  const isSelected = selectedChange?.id === c.id;
                  const t = changeText(c);
                  return (
                    <View style={[styles.changeRow, {borderColor}, isSelected && styles.changeRowSelected]}>
                      {result ? (
                        <Text style={styles.mark}>{RESULT_MARK[result]}</Text>
                      ) : (
                        <Pressable
                          onPress={() => toggleChange(c.id)}
                          disabled={busy}
                          hitSlop={8}
                          accessibilityRole="checkbox"
                          accessibilityState={{checked: c.checked}}
                          style={[styles.checkbox, c.checked && styles.checkboxOn]}>
                          <Text style={styles.checkMark}>{c.checked ? '✓' : ''}</Text>
                        </Pressable>
                      )}
                      <Pressable style={styles.changeBody} onPress={() => setSelected(c.id)}>
                        <Text style={styles.changePage}>p. {c.page + 1}</Text>
                        <Text style={[styles.changeText, !c.checked && !result && styles.unchecked]} numberOfLines={1}>{t.main}</Text>
                        <Text style={styles.caption} numberOfLines={1}>{t.detail}{result && result !== 'applied' ? ` · ${result}` : ''}</Text>
                      </Pressable>
                    </View>
                  );
                }}
                textColor={textColor}
                borderColor={borderColor}
              />
            </View>
            {selectedChange && plan ? (
              <View style={[styles.detailsPane, {borderColor}]}>
                <Details change={selectedChange} total={plan.changes.length} result={applied?.results[selectedChange.id] ?? null} />
              </View>
            ) : null}
          </View>
        )}
      </View>

      {run.log.saveState === 'not allowed' ? <StatusLine text="Log not saved: writing isn't allowed." /> : null}
      {run.log.saveState === 'failed' ? <StatusLine text="Log not saved: writing the file failed." /> : null}

      <View style={[styles.footer, {borderColor}]}>
        {running ? (
          <>
            <Text style={styles.caption}>Cancel stops the script at its next step.</Text>
            <PillButton label="Cancel" onPress={cancelRun} size="large" textColor={textColor} borderColor={borderColor} />
          </>
        ) : busy ? (
          <Text style={styles.caption}>
            Applying… {run.applyProgress ? `${run.applyProgress.done} of ${run.applyProgress.total}` : ''}
          </Text>
        ) : reviewing && plan && run.confirm ? (
          <>
            <Text style={[styles.confirmText]}>{run.confirm}</Text>
            <PillButton label="Cancel" onPress={cancelConfirm} size="large" textColor={textColor} borderColor={borderColor} />
            <PillButton
              label="Remove and apply"
              onPress={() => {
                confirmRemovals().catch(() => undefined);
              }}
              primary
              size="large"
              textColor={textColor}
              borderColor={borderColor}
            />
          </>
        ) : reviewing && plan ? (
          <>
            <Text style={styles.caption}>{checkedCount} of {planCount} selected</Text>
            <PillButton
              label={checkedCount === planCount ? 'Select none' : 'Select all'}
              onPress={() => setAllChecked(checkedCount !== planCount)}
              textColor={textColor}
              borderColor={borderColor}
            />
            <View style={styles.spacer} />
            <PillButton label="Discard" onPress={() => {
              discardPlan().catch(() => undefined);
            }} size="large" textColor={textColor} borderColor={borderColor} />
            <PillButton
              label={`Apply ${checkedCount} change${checkedCount === 1 ? '' : 's'}${removals ? ` (${removals} removal${removals === 1 ? '' : 's'})` : ''}`}
              onPress={() => {
                applyCurrentPlan().catch(() => undefined);
              }}
              disabled={checkedCount === 0}
              primary
              size="large"
              textColor={textColor}
              borderColor={borderColor}
            />
          </>
        ) : applied ? (
          <>
            <Text style={styles.caption}>
              Applied {applied.applied}
              {applied.skipped ? ` · skipped ${applied.skipped}` : ''}
              {applied.failed ? ` · failed ${applied.failed}` : ''}
              {applied.notApplied ? ` · not applied ${applied.notApplied}` : ''}
              {applied.error ? ` · ${applied.error}` : ''}
            </Text>
            {applied.undoFile ? <Text style={styles.caption}>Undo journal: EXPORT/SuperRunner/Undo/{applied.undoFile}</Text> : null}
            <View style={styles.spacer} />
            {applied.undo.length > 0 ? (
              <PillButton
                label="Undo"
                onPress={() => {
                  startUndo().catch(() => undefined);
                }}
                size="large"
                textColor={textColor}
                borderColor={borderColor}
              />
            ) : null}
            {applied.first ? (
              <PillButton
                label={`Go to p. ${applied.first.page + 1}`}
                onPress={() => {
                  const f = applied.first;
                  if (f) {goToNotePage(f.note, f.page).then(ok => (ok ? onShowNote() : undefined)).catch(() => undefined);}
                }}
                size="large"
                textColor={textColor}
                borderColor={borderColor}
              />
            ) : null}
            <PillButton label="Done" onPress={onDone} primary size="large" textColor={textColor} borderColor={borderColor} />
          </>
        ) : (
          <>
            <View style={styles.spacer} />
            <PillButton label="Run again" onPress={() => onRunAgain(run.script)} size="large" textColor={textColor} borderColor={borderColor} />
            <PillButton label="Done" onPress={onDone} primary size="large" textColor={textColor} borderColor={borderColor} />
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, padding: SPACING.base},
  headRow: {flexDirection: 'row', alignItems: 'flex-end', marginBottom: SPACING.sm},
  head: {flex: 1},
  title: {fontSize: FONT.large, fontWeight: '700'},
  caption: {fontSize: FONT.small, color: '#666666', flexShrink: 1, marginRight: SPACING.sm},
  badge: {fontSize: FONT.small, fontWeight: '700', borderWidth: 2, borderColor: '#000000', borderRadius: 14, paddingHorizontal: 10, paddingVertical: 3},
  badgeFilled: {backgroundColor: '#000000', color: '#ffffff'},
  list: {flex: 1},
  outputs: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingVertical: SPACING.xs},
  outputLink: {fontSize: FONT.small, fontWeight: '700', color: '#000000', textDecorationLine: 'underline', marginRight: SPACING.md},
  bold: {fontWeight: '700'},
  changesArea: {flex: 1, flexDirection: 'row'},
  changeList: {flex: 1},
  detailsPane: {width: DETAILS_WIDTH, borderLeftWidth: 1, paddingLeft: SPACING.md, marginLeft: SPACING.md},
  details: {paddingTop: SPACING.sm},
  detailRow: {flexDirection: 'row', paddingVertical: 4},
  detailKey: {width: 84, fontSize: FONT.small, color: '#666666'},
  detailValue: {flex: 1, fontSize: FONT.small, color: '#000000'},
  changeRow: {height: 48, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1},
  noteRow: {height: NOTE_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2},
  noteTitle: {flex: 1, fontSize: FONT.medium, fontWeight: '700'},
  confirmText: {flex: 1, fontSize: FONT.small, fontWeight: '700', color: '#000000', marginRight: SPACING.sm},
  changeRowSelected: {borderLeftWidth: 4, borderLeftColor: '#000000'},
  checkbox: {width: 28, height: 28, borderWidth: 2, borderColor: '#000000', marginHorizontal: SPACING.sm, alignItems: 'center', justifyContent: 'center'},
  checkboxOn: {backgroundColor: '#000000'},
  checkMark: {color: '#ffffff', fontSize: FONT.small, fontWeight: '700'},
  mark: {width: 44, textAlign: 'center', fontSize: FONT.large, fontWeight: '700'},
  changeBody: {flex: 1, flexDirection: 'row', alignItems: 'center', height: 48},
  changePage: {width: 64, fontSize: FONT.medium, fontWeight: '700'},
  changeText: {flex: 1, fontSize: FONT.medium},
  unchecked: {color: '#888888', textDecorationLine: 'line-through'},
  spacer: {flex: 1},
  sectionRow: {height: SECTION_HEIGHT, fontSize: FONT.medium, fontWeight: '700', paddingTop: SPACING.sm, borderBottomWidth: 2},
  resultRow: {height: RESULT_HEIGHT, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1},
  resultText: {flex: 1, marginRight: SPACING.sm},
  resultMain: {fontSize: FONT.small, color: '#000000'},
  footer: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', borderTopWidth: 1, paddingTop: SPACING.md, marginTop: SPACING.sm, gap: SPACING.sm},
});
