/**
 * "?" - the short in-app help: where scripts go, what `sn` offers, the time limit and tracing,
 * review and Apply, what SuperRunner may write.
 */
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {FONT, SPACING} from '../ui/theme';

const SECTIONS: Array<{title: string; lines: string[]}> = [
  {
    title: 'Scripts',
    lines: [
      'Put .js files into EXPORT/SuperRunner/Scripts (USB or sync), then tap Reload under Scripts.',
      'A script runs on the note that is open. It reads the note and proposes changes; nothing changes until you apply them.',
      'Optional header lines: // @name Frame every page and // @desc What it does.',
    ],
  },
  {
    title: 'What a script can use',
    lines: [
      'sn.note() → { name, page, pageCount }. Pages count from 1, as on the device.',
      'await sn.elements(page, { type: "textbox" }) → [{ kind, num, layer, rect, text }]. Types: stroke, title, picture, textbox, link, geometry, star.',
      'sn.log(...) writes to the run log.',
      'sn.plan.addRect(page, { x, y, w, h }) proposes a rectangle, in page pixels (1404 × 1872 on the A5 X). Needs // @change rect in the header.',
      'async/await works; async methods and "for await" don\'t.',
    ],
  },
  {
    title: 'What a script may do',
    lines: [
      'A script declares what it needs in its header: // @read current, folder:Note/Work · // @change rect · // @change keywords in folder:Note/Work · // @delete keywords in … · // @output folder:<name>. Without these lines it may only read the current note.',
      'Settings → What scripts may do sets the limit for every script. A script that declares more doesn\'t run; the Scripts tab says what is too much. Each script gets only what it declares.',
      'Folders include their subfolders. "The current note" is the note open when you tap Run.',
    ],
  },
  {
    title: 'Time limit and tracing',
    lines: [
      'A script stops after 5 minutes of its own time, or when you tap Cancel. Time SuperRunner spends reading the note for it doesn\'t count, so long notes are fine; loops and waits do.',
      'While it runs, the head shows its time and the pages read: Running… 0:42 · page 37 of 300 read.',
      'Settings → "Trace every sn call" writes each call into the run log with its script line, arguments, result and time. For finding out what a script does; leave it off otherwise.',
    ],
  },
  {
    title: 'Review and Apply',
    lines: [
      'Under Changes, uncheck what you don\'t want; tap a row for its details. Apply N changes writes the checked ones; Discard drops the plan.',
      'Apply asks for writing if it isn\'t allowed yet, and refuses when the note changed on a page it would write since the run - then run the script again.',
      'After Apply each change shows ✓ applied, – skipped, ✗ failed or · not applied. "Go to p. N" turns the note to the first changed page.',
    ],
  },
  {
    title: 'What SuperRunner writes',
    lines: [
      'While a script runs: only its log, to EXPORT/SuperRunner/Logs.',
      'A note: only when you tap Apply, only the changes you kept checked, and only the note the plan was made on.',
      'Scripts are your own code. SuperRunner guards against mistakes, but a script written to get around it could; only run scripts you trust.',
    ],
  },
];

export default function HelpScreen(): React.JSX.Element {
  return (
    <View style={styles.root}>
      {SECTIONS.map(s => (
        <View key={s.title} style={styles.section}>
          <Text style={styles.title}>{s.title}</Text>
          {s.lines.map(l => (
            <Text key={l} style={styles.line}>• {l}</Text>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, padding: SPACING.xl, maxWidth: 820},
  section: {marginBottom: SPACING.lg},
  title: {fontSize: FONT.medium, fontWeight: '700', marginBottom: SPACING.sm},
  line: {fontSize: FONT.small, lineHeight: 22, color: '#000000', marginBottom: 4},
});
