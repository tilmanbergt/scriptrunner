/**
 * Browses the Supernote's standard folders one level at a time (design-script-parameters.md §8):
 * - mode 'folder': folders only; the footer's Choose button takes the folder shown (the policy editor
 *   and folder parameters);
 * - mode 'note' / 'file': folders and the files with one of `exts`; tapping a file takes it.
 *
 * It opens at `start` - a folder, or the folder of a note or file, which is then marked "current
 * value" - else at `root`, else at the list of standard folders. ‹ goes up one folder, never above
 * `root`. `isAllowed` decides what can be taken; what can't is greyed with its reason. Paths are
 * storage-relative ("Note/Work"). Lists page, they never scroll.
 */
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import PagedSection from './PagedSection';
import PillButton from './PillButton';
import StatusLine from './StatusLine';
import {FONT, SPACING, useThemeColors} from './theme';
import {listFolderFiles, listNoteFolders} from '../supernote/superRunnerFile';
import {INNER_EXTS, matchesAccept} from '../domain/fileKinds';
import {errorMessage} from '../utils/errorMessage';
import {requestEinkRefresh} from '../utils/screenRefresh';

export type PickerMode = 'folder' | 'note' | 'file';
export type Allowed = {ok: true} | {ok: false; reason: string};

interface Props {
  mode: PickerMode;
  /** File extensions without the dot ('note' mode: ['note']). */
  exts?: readonly string[];
  /** The picker doesn't go above this folder. */
  root?: string | null;
  /** The current value: where the picker opens, marked in the list. */
  start?: string | null;
  title?: string;
  caption?: string;
  isAllowed?: (path: string) => Allowed;
  onPick: (path: string) => void;
  /** Shows a Cancel button (the policy editor's pane). */
  onCancel?: () => void;
  heightKey: string;
}

type Row = {kind: 'dir'; name: string} | {kind: 'file'; name: string};

const ROW = 52;
const ALLOW_ALL = (): Allowed => ({ok: true});

function parentOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

/** The folder to open at: the value itself (folder mode) or its folder, if it is inside `root`. */
export function startFolder(mode: PickerMode, start: string | null | undefined, root: string | null | undefined): string {
  const base = root ?? '';
  if (!start) {return base;}
  const folder = mode === 'folder' ? start : parentOf(start);
  if (base && !(folder === base || folder.startsWith(base + '/'))) {return base;}
  return folder;
}

export default function FolderPicker({mode, exts, root, start, title, caption, isAllowed = ALLOW_ALL, onPick, onCancel, heightKey}: Props): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  const [path, setPath] = useState(() => startFolder(mode, start, root));
  const [rows, setRows] = useState<Row[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // A new value (Reset to defaults, another field) opens the picker there again.
  useEffect(() => {
    setPath(startFolder(mode, start, root));
  }, [mode, start, root]);

  const load = useCallback(async (p: string) => {
    setRows(null);
    setProblem(null);
    try {
      const dirs = (await listNoteFolders(p)).map((name): Row => ({kind: 'dir', name}));
      // "map.csv.txt" is a .csv file too: .txt files are listed and filtered by matchesAccept (files design §3).
      const wanted = exts ?? [];
      const native = mode === 'file' && wanted.some(x => INNER_EXTS.includes(x)) && !wanted.includes('txt') ? [...wanted, 'txt'] : wanted;
      const files = mode !== 'folder' && p !== ''
        ? (await listFolderFiles(p, native)).filter(f => mode !== 'file' || matchesAccept(f.name, wanted)).map((f): Row => ({kind: 'file', name: f.name}))
        : [];
      setRows([...dirs, ...files]);
    } catch (e) {
      setRows([]);
      setProblem(`Can't list ${p || 'the folders'}: ${errorMessage(e)}`);
    }
    requestEinkRefresh();
  }, [mode, exts]);

  useEffect(() => {
    void load(path);
  }, [load, path]);

  const up = path === '' || path === (root ?? '') ? null : parentOf(path);
  const here = useMemo(() => (mode === 'folder' && path ? isAllowed(path) : null), [mode, path, isAllowed]);
  const join = (name: string) => (path ? `${path}/${name}` : name);

  return (
    <View style={styles.root}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      {caption ? <Text style={styles.caption}>{caption}</Text> : null}
      <View style={styles.list}>
        <PagedSection<Row>
          header={path || 'Supernote'}
          headerAccessory={up !== null ? <PillButton label="‹ Up" onPress={() => setPath(up)} textColor={textColor} borderColor={borderColor} /> : undefined}
          rows={rows ?? []}
          rowHeight={() => ROW}
          resetKey={path}
          heightKey={heightKey}
          emptyHint={rows === null ? 'Loading…' : mode === 'folder' ? 'No subfolders.' : 'Nothing to pick here.'}
          renderRow={r => {
            if (r.kind === 'dir') {
              return (
                <Pressable onPress={() => setPath(join(r.name))} style={[styles.row, {borderColor}]}>
                  <Text style={styles.rowText} numberOfLines={1}>{r.name}</Text>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              );
            }
            const full = join(r.name);
            const allowed = isAllowed(full);
            const current = full === start;
            return (
              <Pressable
                onPress={() => allowed.ok && onPick(full)}
                disabled={!allowed.ok}
                style={[styles.row, {borderColor}, current && styles.rowOn]}
                accessibilityState={{disabled: !allowed.ok, selected: current}}>
                <Text style={[styles.rowText, current && styles.onText, !allowed.ok && styles.off]} numberOfLines={1}>{r.name}</Text>
                <Text style={[styles.meta, current && styles.onText]} numberOfLines={1}>
                  {current ? 'current value' : allowed.ok ? '' : 'not allowed'}
                </Text>
              </Pressable>
            );
          }}
          textColor={textColor}
          borderColor={borderColor}
        />
      </View>
      {problem ? <StatusLine text={problem} strong /> : null}
      {here && !here.ok ? <StatusLine text={here.reason} /> : null}
      {mode === 'folder' || onCancel ? (
        <View style={[styles.footer, {borderColor}]}>
          {onCancel ? <PillButton label="Cancel" onPress={onCancel} size="large" textColor={textColor} borderColor={borderColor} /> : null}
          {mode === 'folder' ? (
            <PillButton
              label={path ? `Choose ${path}` : 'Choose a folder'}
              onPress={() => onPick(path)}
              disabled={!path || (here !== null && !here.ok)}
              primary
              size="large"
              textColor={textColor}
              borderColor={borderColor}
            />
          ) : null}
        </View>
      ) : (
        <Text style={styles.caption}>Tap a file to choose it.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1},
  title: {fontSize: FONT.medium, fontWeight: '700', marginBottom: SPACING.xs},
  caption: {fontSize: FONT.small, color: '#666666', marginBottom: SPACING.sm},
  list: {flex: 1, marginTop: SPACING.sm},
  row: {height: ROW, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingHorizontal: SPACING.sm},
  rowOn: {backgroundColor: '#000000'},
  rowText: {flex: 1, fontSize: FONT.medium, color: '#000000'},
  onText: {color: '#ffffff'},
  off: {color: '#767676'},
  meta: {fontSize: FONT.small, color: '#666666', marginLeft: SPACING.sm},
  chevron: {fontSize: FONT.large, paddingHorizontal: SPACING.md},
  footer: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: SPACING.sm, paddingTop: SPACING.md, borderTopWidth: 1, marginTop: SPACING.sm},
});
