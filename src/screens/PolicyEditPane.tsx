/**
 * Edits one right of the runner policy (design-runner-policy.md §6, technical-design-0.2.md §10):
 * where scripts may read, add content elements, change keywords or delete keywords. Places are the
 * current note, all notes, or folders (with their subfolders) in the Supernote's standard folders
 * (Note, Document, INBOX, EXPORT, SCREENSHOT, MyStyle), picked in a small paged
 * folder browser. Save writes the policy; allowing a delete that wasn't allowed before asks first.
 */
import React, {useCallback, useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import PagedSection from '../ui/PagedSection';
import PillButton from '../ui/PillButton';
import StatusLine from '../ui/StatusLine';
import {FONT, SPACING, useThemeColors} from '../ui/theme';
import {policyFromPlaces, policyPlaces, widensDelete} from '../domain/policy';
import {ALL, CURRENT, describeKinds, isInside, Place} from '../domain/rights';
import {getPolicy, savePolicy} from '../runner/policyStore';
import {listNoteFolders} from '../supernote/superRunnerFile';
import {errorMessage} from '../utils/errorMessage';
import {requestEinkRefresh} from '../utils/screenRefresh';

export type PolicySlot = 'read' | 'change:elements' | 'change:keywords' | 'delete:keywords';

export const SLOT_TITLE: Record<PolicySlot, string> = {
  read: 'Scripts may read',
  'change:elements': 'Scripts may add content elements (shapes, handwriting, text boxes, pictures) in',
  'change:keywords': 'Scripts may change keywords in',
  'delete:keywords': 'Scripts may delete keywords in',
};

/** The places the policy allows for one slot. */
export function slotPlaces(slot: PolicySlot): Place[] {
  const p = getPolicy();
  if (slot === 'read') {return p.read;}
  const per = policyPlaces(p);
  if (slot === 'change:elements') {return per.change.elements;}
  if (slot === 'change:keywords') {return per.change.keywords;}
  return per.delete.keywords;
}

function withSlot(slot: PolicySlot, places: Place[]) {
  const p = getPolicy();
  const per = policyPlaces(p);
  const read = slot === 'read' ? places : p.read;
  const change = {...per.change};
  const del = {...per.delete};
  if (slot === 'change:elements') {change.elements = places;}
  if (slot === 'change:keywords') {change.keywords = places;}
  if (slot === 'delete:keywords') {del.keywords = places;}
  return policyFromPlaces(read, change, del, p.output.some(o => o.kind === 'all'));
}

interface Props {
  slot: PolicySlot;
  onClose: () => void;
}

const ROW = 48;

export default function PolicyEditPane({slot, onClose}: Props): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  const [places, setPlaces] = useState<Place[]>(() => slotPlaces(slot));
  const [picking, setPicking] = useState(false);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const has = (kind: 'current' | 'all') => places.some(p => p.kind === kind);
  const toggle = (place: Place) => {
    setPlaces(prev => (prev.some(p => p.kind === place.kind) ? prev.filter(p => p.kind !== place.kind) : [place, ...prev]));
    setMessage(null);
  };
  const folders = places.filter((p): p is {kind: 'folder'; path: string} => p.kind === 'folder');

  const save = async (confirmed: boolean) => {
    const next = withSlot(slot, places);
    const widened = widensDelete(getPolicy(), next);
    if (widened.length && !confirmed) {
      setConfirm(widened);
      return;
    }
    const r = await savePolicy(next);
    if (r.ok) {onClose();} else {
      setConfirm(null);
      setMessage(r.message);
    }
  };

  if (picking) {
    return (
      <FolderPicker
        onPick={path => {
          setPlaces(prev => [...prev.filter(p => !(p.kind === 'folder' && isInside(path, p.path))), {kind: 'folder', path}]);
          setPicking(false);
        }}
        onCancel={() => setPicking(false)}
      />
    );
  }

  return (
    <View style={styles.root}>
      <Text style={styles.title}>{SLOT_TITLE[slot]}</Text>
      <Text style={styles.caption}>
        A script runs only if everything it declares fits in here; it then gets only what it declares. Folders include their
        subfolders.
      </Text>
      <Toggle label="The current note (the note open when you tap Run)" on={has('current')} onPress={() => toggle(CURRENT)} />
      <Toggle label="All notes" on={has('all')} onPress={() => toggle(ALL)} />
      <View style={styles.list}>
        <PagedSection<{kind: 'folder'; path: string}>
          header={`Folders · ${folders.length}`}
          headerAccessory={<PillButton label="Add folder" onPress={() => setPicking(true)} textColor={textColor} borderColor={borderColor} />}
          rows={folders}
          rowHeight={() => ROW}
          heightKey="policy:folders"
          emptyHint="No folders."
          renderRow={f => (
            <View style={[styles.row, {borderColor}]}>
              <Text style={styles.rowText} numberOfLines={1}>{f.path}</Text>
              <Pressable onPress={() => setPlaces(prev => prev.filter(p => !(p.kind === 'folder' && p.path === f.path)))} hitSlop={10} accessibilityLabel={`Remove ${f.path}`}>
                <Text style={styles.remove}>✕</Text>
              </Pressable>
            </View>
          )}
          textColor={textColor}
          borderColor={borderColor}
        />
      </View>
      {message ? <StatusLine text={message} strong /> : null}
      {confirm ? (
        <View style={[styles.confirm, {borderColor}]}>
          <Text style={styles.confirmText}>
            Scripts will be allowed to delete {confirm.join('; ')}. Each delete is still listed for you to check before Apply.
          </Text>
          <View style={styles.footer}>
            <PillButton label="Cancel" onPress={() => setConfirm(null)} size="large" textColor={textColor} borderColor={borderColor} />
            <PillButton label="Allow and save" onPress={() => {
              save(true).catch(() => undefined);
            }} primary size="large" textColor={textColor} borderColor={borderColor} />
          </View>
        </View>
      ) : (
        <View style={[styles.footer, styles.footerLine, {borderColor}]}>
          <Text style={styles.caption}>{places.length === 0 ? `Nothing: no script that ${slot === 'read' ? 'reads' : describeKinds([slot.split(':')[1]])} can run.` : ''}</Text>
          <PillButton label="Cancel" onPress={onClose} size="large" textColor={textColor} borderColor={borderColor} />
          <PillButton label="Save" onPress={() => {
            save(false).catch(() => undefined);
          }} primary size="large" textColor={textColor} borderColor={borderColor} />
        </View>
      )}
    </View>
  );
}

function Toggle({label, on, onPress}: {label: string; on: boolean; onPress: () => void}): React.JSX.Element {
  return (
    <Pressable onPress={onPress} style={styles.toggle} accessibilityRole="checkbox" accessibilityState={{checked: on}}>
      <View style={[styles.box, on && styles.boxOn]}>
        <Text style={styles.boxMark}>{on ? '✓' : ''}</Text>
      </View>
      <Text style={styles.toggleText}>{label}</Text>
    </Pressable>
  );
}

/** Browses the standard folders and their subfolders, one level at a time; "Use" picks the folder shown. */
function FolderPicker({onPick, onCancel}: {onPick: (path: string) => void; onCancel: () => void}): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  /** "" = the Supernote's standard folders. */
  const [path, setPath] = useState('');
  const [names, setNames] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async (p: string) => {
    setNames(null);
    setProblem(null);
    try {
      setNames(await listNoteFolders(p));
    } catch (e) {
      setNames([]);
      setProblem(`Can't list ${p || 'the folders'}: ${errorMessage(e)}`);
    }
    requestEinkRefresh();
  }, []);

  useEffect(() => {
    void load(path);
  }, [load, path]);

  const up = path === '' ? null : path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

  return (
    <View style={styles.root}>
      <Text style={styles.title}>Choose a folder</Text>
      <Text style={styles.caption}>Tap a folder to open it; Use takes the folder shown, with its subfolders.</Text>
      <View style={styles.list}>
        <PagedSection<string>
          header={path || 'Supernote'}
          headerAccessory={up !== null ? <PillButton label="Up" onPress={() => setPath(up)} textColor={textColor} borderColor={borderColor} /> : undefined}
          rows={names ?? []}
          rowHeight={() => ROW}
          resetKey={path}
          heightKey="policy:picker"
          emptyHint={names === null ? 'Loading…' : 'No subfolders.'}
          renderRow={n => (
            <Pressable onPress={() => setPath(path ? `${path}/${n}` : n)} style={[styles.row, {borderColor}]}>
              <Text style={styles.rowText} numberOfLines={1}>{n}</Text>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          )}
          textColor={textColor}
          borderColor={borderColor}
        />
      </View>
      {problem ? <StatusLine text={problem} strong /> : null}
      <View style={[styles.footer, styles.footerLine, {borderColor}]}>
        <PillButton label="Cancel" onPress={onCancel} size="large" textColor={textColor} borderColor={borderColor} />
        <PillButton label={path ? `Use ${path}` : 'Choose a folder'} onPress={() => onPick(path)} disabled={!path} primary size="large" textColor={textColor} borderColor={borderColor} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, padding: SPACING.xl, maxWidth: 900},
  title: {fontSize: FONT.large, fontWeight: '700', marginBottom: SPACING.xs},
  caption: {fontSize: FONT.small, color: '#666666', marginBottom: SPACING.sm, flexShrink: 1, flex: 1},
  toggle: {flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.sm},
  box: {width: 28, height: 28, borderWidth: 2, borderColor: '#000000', alignItems: 'center', justifyContent: 'center', marginRight: SPACING.md},
  boxOn: {backgroundColor: '#000000'},
  boxMark: {color: '#ffffff', fontWeight: '700'},
  toggleText: {fontSize: FONT.medium, color: '#000000'},
  list: {flex: 1, marginTop: SPACING.md},
  row: {height: ROW, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1},
  rowText: {flex: 1, fontSize: FONT.medium, color: '#000000'},
  remove: {fontSize: FONT.large, paddingHorizontal: SPACING.md},
  chevron: {fontSize: FONT.large, paddingHorizontal: SPACING.md},
  footer: {flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: SPACING.sm, paddingTop: SPACING.md},
  footerLine: {borderTopWidth: 1, marginTop: SPACING.sm},
  confirm: {borderWidth: 2, borderRadius: 6, padding: SPACING.md, marginTop: SPACING.sm},
  confirmText: {fontSize: FONT.medium, color: '#000000'},
});
