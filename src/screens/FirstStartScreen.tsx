/**
 * First start (docs/dev/history/technical-design-mvp.md §3.4.1): says in SuperRunner's own words
 * what it reads and writes before the host's permission dialog, whose text it can't set.
 */
import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import PillButton from '../ui/PillButton';
import {FONT, SPACING} from '../ui/theme';
import {ensureFileReadPermission, ensureFileWritePermission} from '../supernote/pluginPermissions';
import {ensureFolders} from '../supernote/superRunnerFile';
import {refreshEinkNow} from '../utils/screenRefresh';

interface Props {
  onDone: () => void;
}

export default function FirstStartScreen({onDone}: Props): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const allow = async () => {
    setBusy(true);
    await refreshEinkNow();
    const read = await ensureFileReadPermission();
    const write = await ensureFileWritePermission();
    if (write) {
      try {
        await ensureFolders();
      } catch {
        // the Scripts screen says what is missing
      }
    }
    setBusy(false);
    if (read && write) {
      onDone();
      return;
    }
    setRefused(
      !read
        ? "Reading isn't allowed, so SuperRunner can't list or run scripts. You can allow it later."
        : "Writing isn't allowed: scripts run, but logs stay on screen and Apply won't work.",
    );
  };

  return (
    <View style={styles.root}>
      <Text style={styles.title}>SuperRunner</Text>
      <Text style={styles.body}>
        SuperRunner reads the scripts in EXPORT/SuperRunner/Scripts and the note you run a script on. It puts its
        example scripts into EXPORT/SuperRunner/Scripts/Examples, and replaces them when it is updated.
      </Text>
      <Text style={styles.body}>
        While a script runs, it writes only its log, to EXPORT/SuperRunner/Logs. It changes a note only when you tap
        Apply, and only the changes you kept checked.
      </Text>
      <Text style={styles.body}>
        Scripts are checked before they run, also scripts you got from someone else: they can only propose changes.
        Nothing a script does leaves your device.
      </Text>
      <Text style={styles.hint}>The Supernote asks twice next: for reading, then for writing.</Text>
      {refused ? <Text style={styles.refused}>{refused}</Text> : null}
      <View style={styles.actions}>
        {refused ? <PillButton label="Continue" onPress={onDone} size="large" textColor="#000000" borderColor="#dddddd" /> : null}
        <PillButton label={busy ? 'Asking…' : 'Allow'} onPress={allow} disabled={busy} primary size="large" textColor="#000000" borderColor="#000000" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, padding: SPACING.xl, maxWidth: 720},
  title: {fontSize: FONT.large, fontWeight: '700', marginBottom: SPACING.lg},
  body: {fontSize: FONT.medium, lineHeight: 26, marginBottom: SPACING.md, color: '#000000'},
  hint: {fontSize: FONT.small, color: '#666666', marginBottom: SPACING.lg},
  refused: {fontSize: FONT.medium, fontWeight: '700', marginBottom: SPACING.lg},
  actions: {flexDirection: 'row', justifyContent: 'flex-end'},
});
