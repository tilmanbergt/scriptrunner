/**
 * The Data and Outputs tabs (docs/dev/history/technical-design-files-on-device.md §6): the files in
 * EXPORT/SuperRunner/Data or …/Outputs as one flat list on the left, the selected file's text on the
 * right, line by line as a text editor shows it, whatever its extension. Read-only: nothing here writes.
 * Data lists the person's files by name and the bundled examples last; Outputs lists every output
 * folder in one list, newest first, and tags the files the last run wrote.
 */
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import PagedSection from '../ui/PagedSection';
import StatusLine from '../ui/StatusLine';
import WrappedTextView from '../ui/WrappedTextView';
import {FONT, SPACING, useThemeColors} from '../ui/theme';
import {DATA_FOLDER, VIEW_MAX_BYTES} from '../domain/limits';
import {baseName, dataRows, folderOf, formatSize, OwnFile, OwnFileRow, outputRows, shortWhen} from '../domain/ownFiles';
import {splitLines, textProblem} from '../domain/textRows';
import {listOwnFiles, OwnArea, OwnFileText, PermissionMissing, readOwnFile} from '../supernote/superRunnerFile';
import {ensureFileReadPermission} from '../supernote/pluginPermissions';
import {cachedCatalog} from '../runner/scriptCatalog';
import {getRunState} from '../runner/runController';
import {errorMessage} from '../utils/errorMessage';
import {useEinkRefreshOnLoad} from '../utils/screenRefresh';

interface Props {
  area: OwnArea;
  /** A file to select when the tab opens (an output tapped in Last run), relative to the area. */
  focus?: string | null;
}

const ROW_HEIGHT = 64;
const SECTION_HEIGHT = 40;
const FOLDER_SHOWN = {data: DATA_FOLDER, outputs: 'EXPORT/SuperRunner/Outputs'} as const;
const EMPTY_HINT = {
  data: "Put files your scripts read here: EXPORT/SuperRunner/Data. Plain .txt files can be edited in the Supernote's text editor.",
  outputs: 'Files your scripts write appear here.',
} as const;

/** The last files shown, by area and path, with their modified time: switching back doesn't read again. */
const shownCache = new Map<string, {mtimeMs: number; content: OwnFileText}>();
const SHOWN_CACHE_MAX = 5;

function remember(key: string, mtimeMs: number, content: OwnFileText): void {
  shownCache.delete(key);
  shownCache.set(key, {mtimeMs, content});
  while (shownCache.size > SHOWN_CACHE_MAX) {shownCache.delete(shownCache.keys().next().value as string);}
}

/** Paths below Outputs/ the last run wrote ("find-pages/report.txt"). */
function lastRunOutputs(): Set<string> {
  const written = getRunState()?.outputs?.written ?? [];
  return new Set(written.map(w => w.path.replace(/^Outputs\//, '')));
}

/** Scripts whose `file` setting defaults to this Data file. */
function usedBy(path: string): string[] {
  const full = `${DATA_FOLDER}/${path}`;
  return (cachedCatalog() ?? [])
    .filter(s => s.params.some(p => p.type === 'file' && p.default === full))
    .map(s => s.name);
}

type Content = {kind: 'loading'} | {kind: 'text'; file: OwnFile; content: OwnFileText} | {kind: 'error'; message: string};

export default function OwnFilesScreen({area, focus}: Props): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  const [files, setFiles] = useState<OwnFile[] | null>(null);
  const [more, setMore] = useState(0);
  const [status, setStatus] = useState<{text: string; needsRead?: boolean} | null>(null);
  const [selected, setSelected] = useState<string | null>(focus ?? null);
  const [content, setContent] = useState<Content | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEinkRefreshOnLoad(files === null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const listed = await listOwnFiles(area);
        if (!alive) {return;}
        setFiles(listed.files);
        setMore(listed.more);
        setStatus(null);
        setSelected(prev => {
          const rows = area === 'data' ? dataRows(listed.files) : outputRows(listed.files);
          const first = rows.find(r => r.kind === 'file');
          return prev && listed.files.some(f => f.path === prev) ? prev : first?.kind === 'file' ? first.file.path : null;
        });
      } catch (e) {
        if (!alive) {return;}
        setFiles([]);
        setStatus(e instanceof PermissionMissing ? {text: "Reading isn't allowed.", needsRead: true} : {text: `Couldn't list the files: ${errorMessage(e)}`});
      }
    })();
    return () => {
      alive = false;
    };
  }, [area, reloadKey]);

  const current = files?.find(f => f.path === selected) ?? null;
  useEffect(() => {
    if (!current) {
      setContent(null);
      return;
    }
    const key = `${area}:${current.path}`;
    const known = shownCache.get(key);
    if (known && known.mtimeMs === current.mtimeMs) {
      setContent({kind: 'text', file: current, content: known.content});
      return;
    }
    let alive = true;
    setContent({kind: 'loading'});
    readOwnFile(area, current.path, VIEW_MAX_BYTES)
      .then(read => {
        remember(key, current.mtimeMs, read);
        if (alive) {setContent({kind: 'text', file: current, content: read});}
      })
      .catch(e => {
        if (alive) {setContent({kind: 'error', message: `Couldn't read ${baseName(current.path)}: ${errorMessage(e)}`});}
      });
    return () => {
      alive = false;
    };
  }, [area, current]);

  const fresh = useMemo(() => (area === 'outputs' ? lastRunOutputs() : new Set<string>()), [area]);
  const rows = useMemo<OwnFileRow[]>(() => (files ? (area === 'data' ? dataRows(files) : outputRows(files)) : []), [area, files]);
  const focusIndex = focus ? rows.findIndex(r => r.kind === 'file' && r.file.path === focus) : -1;
  const now = Date.now();

  const lines = useMemo(() => (content?.kind === 'text' ? splitLines(content.content.text).map(text => ({text})) : []), [content]);
  const problem = content?.kind === 'text' ? (content.content.binary ? 'binary' : textProblem(content.content.text)) : null;

  const allow = useCallback(async () => {
    if (await ensureFileReadPermission()) {setReloadKey(k => k + 1);}
  }, []);

  return (
    <View style={styles.root}>
      <View style={styles.left}>
        <PagedSection<OwnFileRow>
          header={`${FOLDER_SHOWN[area]} · ${files?.length ?? 0} file${files?.length === 1 ? '' : 's'}`}
          headerAccessory={
            <Pressable onPress={() => setReloadKey(k => k + 1)} hitSlop={8}>
              <Text style={styles.link}>Reload</Text>
            </Pressable>
          }
          rows={rows}
          rowHeight={r => (r.kind === 'section' ? SECTION_HEIGHT : ROW_HEIGHT)}
          isCountableRow={r => r.kind === 'file'}
          resetKey={area}
          jumpTo={focusIndex >= 0 ? {key: `focus:${focus}`, index: focusIndex} : null}
          heightKey={`files:${area}`}
          emptyHint={files === null ? 'Loading…' : EMPTY_HINT[area]}
          renderRow={r => {
            if (r.kind === 'section') {
              return <Text key="section" style={[styles.section, {borderColor}]}>{r.title}</Text>;
            }
            const f = r.file;
            const on = f.path === selected;
            const isNew = fresh.has(f.path);
            const caption = area === 'outputs'
              ? [folderOf(f.path), shortWhen(f.mtimeMs, now), formatSize(f.size)].filter(Boolean).join(' · ')
              : `${shortWhen(f.mtimeMs, now)} · ${formatSize(f.size)}`;
            return (
              <Pressable key={f.path} onPress={() => setSelected(f.path)} style={[styles.row, {borderColor}, on && styles.rowOn]}>
                <View style={styles.rowText}>
                  <Text style={[styles.rowName, on && styles.onText]} numberOfLines={1}>
                    {area === 'data' ? f.path.replace(/^Examples\//, '') : baseName(f.path)}
                  </Text>
                  <Text style={[styles.rowDesc, on && styles.onText]} numberOfLines={1}>{caption}</Text>
                </View>
                {isNew ? <Text style={[styles.tag, on && styles.onText]}>NEW</Text> : null}
              </Pressable>
            );
          }}
          textColor={textColor}
          borderColor={borderColor}
        />
        {more ? <StatusLine text={`+ ${more} more files not listed.`} /> : null}
        {status ? <StatusLine text={status.text} strong action={status.needsRead ? {label: 'Allow', onPress: () => {allow().catch(() => undefined);}} : undefined} /> : null}
        <Text style={styles.hint}>
          {area === 'data'
            ? 'Files your scripts read, shown as plain text. Nothing is changed here.'
            : 'Files your scripts wrote, shown as plain text. Nothing is changed here.'}
        </Text>
      </View>

      <View style={styles.panel}>
        {current ? (
          <>
            <Text style={styles.title} numberOfLines={2}>{baseName(current.path)}</Text>
            <Text style={styles.caption}>
              {[area === 'outputs' ? `Outputs/${folderOf(current.path)}` : `Data${folderOf(current.path) ? `/${folderOf(current.path)}` : ''}`,
                formatSize(current.size), shortWhen(current.mtimeMs, now), fresh.has(current.path) ? 'written by the last run' : '']
                .filter(Boolean).join(' · ')}
            </Text>
            {area === 'data' && usedBy(current.path).length ? <Text style={styles.caption}>Used by: {usedBy(current.path).join(', ')}</Text> : null}
            {content?.kind === 'text' && content.content.truncated ? (
              <StatusLine text={`Showing the first ${formatSize(content.content.text.length)} of ${formatSize(content.content.size)}.`} />
            ) : null}
            <View style={styles.body}>
              {content?.kind === 'error' ? (
                <StatusLine text={content.message} strong />
              ) : content?.kind !== 'text' ? (
                <Text style={styles.caption}>Loading…</Text>
              ) : problem === 'binary' ? (
                <Text style={styles.caption}>This file isn't text and can't be shown here.</Text>
              ) : problem === 'empty' ? (
                <Text style={styles.caption}>Empty file.</Text>
              ) : (
                <WrappedTextView
                  header={`${lines.length} line${lines.length === 1 ? '' : 's'}`}
                  lines={lines}
                  resetKey={`${area}:${current.path}:${current.mtimeMs}`}
                  heightKey={`files:${area}:view`}
                  textColor={textColor}
                  borderColor={borderColor}
                />
              )}
            </View>
          </>
        ) : (
          <Text style={styles.caption}>{files === null ? 'Loading…' : files.length ? 'Choose a file on the left.' : EMPTY_HINT[area]}</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, flexDirection: 'row', padding: SPACING.base},
  left: {flex: 5, marginRight: SPACING.base},
  panel: {flex: 6, borderWidth: 2, borderColor: '#000000', borderRadius: 6, padding: SPACING.base},
  link: {fontSize: FONT.small, textDecorationLine: 'underline', marginLeft: SPACING.sm},
  section: {height: SECTION_HEIGHT, fontSize: FONT.small, fontWeight: '700', color: '#000000', textAlignVertical: 'bottom', paddingBottom: 6, borderBottomWidth: 1},
  row: {height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingHorizontal: SPACING.sm},
  rowOn: {backgroundColor: '#000000'},
  rowText: {flex: 1, marginRight: SPACING.sm},
  rowName: {fontSize: FONT.medium, color: '#000000'},
  rowDesc: {fontSize: FONT.small, color: '#666666'},
  tag: {fontSize: FONT.small, fontWeight: '700', color: '#000000'},
  onText: {color: '#ffffff'},
  hint: {fontSize: FONT.small, color: '#666666', marginTop: SPACING.md, lineHeight: 21},
  title: {fontSize: FONT.large, fontWeight: '700'},
  caption: {fontSize: FONT.small, color: '#666666', marginTop: 2},
  body: {flex: 1, marginTop: SPACING.md, minHeight: 120},
});
