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
  goToPage,
  RunState,
  setAllChecked,
  subscribeRun,
  toggleChange,
} from '../runner/runController';
import {ChangeResult} from '../runner/applyEngine';
import {formatDuration} from '../runner/scriptClock';
import {requestEinkRefresh} from '../utils/screenRefresh';

interface Props {
  onRunAgain: (file: string) => void;
  onDone: () => void;
  /** After "Go to p. N": close the panel so the note shows. */
  onShowNote: () => void;
  onOpenSettings: () => void;
}

const SCREEN_FLUSH_MS = 500;
/** The running head (time, pages read) is redrawn this often even when no log line comes. */
const RUNNING_TICK_MS = 1000;
const DETAILS_WIDTH = 300;
const LOG_CHARS_PER_LINE = 95;

function logRowHeight(line: RunLogLine): number {
  const chars = formatRunLogLine(line).length;
  return 24 + Math.max(0, Math.ceil(chars / LOG_CHARS_PER_LINE) - 1) * 19;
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

function rectText(c: Change): string {
  return `${c.rect.x},${c.rect.y} · ${c.rect.w}×${c.rect.h}`;
}

function runningText(run: RunState): string {
  const p = run.progress;
  const parts = [`Running… ${formatDuration(run.clock?.scriptMs() ?? 0)}`];
  if (p.lastPage !== null && run.scope) {parts.push(`page ${p.lastPage} of ${run.scope.pageCount} read`);}
  if (p.pagesRead > 1) {parts.push(`${p.pagesRead} pages so far`);}
  if (run.traced) {parts.push('tracing');}
  return parts.join(' · ');
}

function Details({change, total, result}: {change: Change; total: number; result: ChangeResult | null}): React.JSX.Element {
  const rows: Array<[string, string]> = [
    ['Change', `${change.id} of ${total}`],
    ['Kind', 'Add rectangle'],
    ['Page', String(change.page + 1)],
    ['Position', `x ${change.rect.x}, y ${change.rect.y}`],
    ['Size', `${change.rect.w} × ${change.rect.h} px`],
    ['Layer', 'main'],
    ['Pen', 'the pen selected when you apply'],
    ['From', change.line ? `line ${change.line}` : 'line unknown'],
  ];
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

export default function LastRunScreen({onRunAgain, onDone, onShowNote, onOpenSettings}: Props): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  const run = useThrottledRun();
  const [tab, setTab] = useState<'log' | 'changes'>('log');
  const [selected, setSelected] = useState<number | null>(null);
  const planCount = run?.plan?.changes.length ?? 0;
  useEffect(() => {
    if (run?.status === 'done' && planCount > 0) {setTab('changes');}
    setSelected(null);
  }, [run?.status, run?.runId, planCount]);

  if (!run) {
    return (
      <View style={styles.root}>
        <Text style={styles.caption}>No script has run yet. Choose one under Scripts and tap Run.</Text>
      </View>
    );
  }

  const running = run.status === 'starting' || run.status === 'running';
  const lines = run.log.lines;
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

  const firstFailed = applied && plan ? plan.changes.findIndex(c => applied.results[c.id] === 'failed') : -1;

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

      <CountTabs<'log' | 'changes'>
        tabs={[
          {key: 'changes', label: 'Changes', count: planCount},
          {key: 'log', label: 'Log', count: lines.length},
        ]}
        active={tab}
        onSelect={setTab}
        borderColor={borderColor}
      />

      <View style={styles.list}>
        {tab === 'log' ? (
          <PagedSection<RunLogLine>
            header={run.log.saveState === 'saved' ? `Saved: ${displayPath(LOGS_FOLDER)}/${run.log.fileName}` : 'Log'}
            rows={lines}
            rowHeight={logRowHeight}
            resetKey={run.runId}
            jumpTo={{key: `${run.runId}:${lines.length}`, index: Math.max(0, lines.length - 1)}}
            heightKey="lastRun:log"
            renderRow={l => (
              <Text style={[styles.logLine, l.kind === 'error' && styles.bold, l.kind === 'trace' && styles.trace]}>{formatRunLogLine(l)}</Text>
            )}
            textColor={textColor}
            borderColor={borderColor}
          />
        ) : (
          <View style={styles.changesArea}>
            <View style={styles.changeList}>
              <PagedSection<Change>
                header={plan ? `${fileName(plan.note)} · add only` : 'Changes'}
                rows={plan?.changes ?? []}
                rowHeight={() => 48}
                resetKey={run.runId}
                jumpTo={firstFailed >= 0 ? {key: `${run.runId}:failed`, index: firstFailed} : null}
                heightKey="lastRun:changes"
                emptyHint={run.applyMessage && !plan ? 'The plan was dropped. Run the script again.' : 'This run proposed no changes.'}
                renderRow={c => {
                  const result = applied?.results[c.id] ?? null;
                  const isSelected = selectedChange?.id === c.id;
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
                        <Text style={[styles.changeText, !c.checked && !result && styles.unchecked]}>Add rectangle</Text>
                        <Text style={styles.caption}>{rectText(c)}{result && result !== 'applied' ? ` · ${result}` : ''}</Text>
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
              label={`Apply ${checkedCount} change${checkedCount === 1 ? '' : 's'}`}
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
            <View style={styles.spacer} />
            {applied.firstPage !== null ? (
              <PillButton
                label={`Go to p. ${applied.firstPage + 1}`}
                onPress={() => {
                  goToPage(applied.firstPage ?? 0).then(onShowNote).catch(() => undefined);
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
  logLine: {fontFamily: 'monospace', fontSize: 14, color: '#000000', paddingVertical: 2},
  bold: {fontWeight: '700'},
  trace: {color: '#555555'},
  changesArea: {flex: 1, flexDirection: 'row'},
  changeList: {flex: 1},
  detailsPane: {width: DETAILS_WIDTH, borderLeftWidth: 1, paddingLeft: SPACING.md, marginLeft: SPACING.md},
  details: {paddingTop: SPACING.sm},
  detailRow: {flexDirection: 'row', paddingVertical: 4},
  detailKey: {width: 84, fontSize: FONT.small, color: '#666666'},
  detailValue: {flex: 1, fontSize: FONT.small, color: '#000000'},
  changeRow: {height: 48, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1},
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
  footer: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', borderTopWidth: 1, paddingTop: SPACING.md, marginTop: SPACING.sm, gap: SPACING.sm},
});
