/**
 * Plain text, paged, in fixed-height rows (docs/dev/history/technical-design-files-on-device.md §6.4):
 * the Scripts source, the Data and Outputs files, the run log. The text is wrapped here, by
 * domain/textRows.ts, into rows that each hold one line on screen, so a page holds exactly as many rows
 * as fit and no row is ever cut off. Android's own wrapping isn't used: a row height guessed from a
 * character count cut wrapped source lines on the A5 X (§6.5).
 *
 * Measured once per layout: the box's width (onLayout) and one character's width (a hidden line of
 * MEASURE_SAMPLE characters in the same font). Until both are known the box stays empty, so e-ink never
 * shows a layout that is corrected a moment later.
 */
import React, {useCallback, useMemo, useState} from 'react';
import {LayoutChangeEvent, StyleSheet, Text, View} from 'react-native';
import PagedSection from './PagedSection';
import {SPACING} from './theme';
import {columnsFor, TextLine, TextRow, toRows} from '../domain/textRows';

/** The font every row uses: monospace, so a row's width is its column count times one character's width. */
const FONT_SIZE = 14;
/** One row's height; rows never wrap, so this is the only height there is. */
export const TEXT_ROW_HEIGHT = 20;
const MEASURE_SAMPLE = '0123456789'.repeat(4);
const NUMBER_GAP = SPACING.sm;

interface Props {
  lines: readonly TextLine[];
  /** Line numbers in a column on the left (Scripts: errors name lines); off for plain files. */
  lineNumbers?: boolean;
  header: React.ReactNode;
  headerAccessory?: React.ReactNode;
  /** A different text: back to page 1. */
  resetKey: string | number;
  /** Changes when the view should jump to its last page (the live run log). */
  jumpToEndKey?: string | number | null;
  heightKey?: string;
  emptyHint?: string;
  textColor: string;
  borderColor: string;
}

export default function WrappedTextView({
  lines,
  lineNumbers = false,
  header,
  headerAccessory,
  resetKey,
  jumpToEndKey,
  heightKey,
  emptyHint,
  textColor,
  borderColor,
}: Props): React.JSX.Element {
  const [width, setWidth] = useState<number | null>(null);
  const [charWidth, setCharWidth] = useState<number | null>(null);
  const onBoxLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) {setWidth(prev => (prev === w ? prev : w));}
  }, []);
  const onSampleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width / MEASURE_SAMPLE.length;
    if (w > 0) {setCharWidth(prev => (prev === w ? prev : w));}
  }, []);

  const numberWidth = lineNumbers && charWidth ? String(Math.max(1, lines.length)).length * charWidth + NUMBER_GAP : 0;
  const cols = width && charWidth ? columnsFor(width - numberWidth, charWidth) : null;
  const rows = useMemo(() => (cols ? toRows(lines, cols) : []), [lines, cols]);
  const measured = cols !== null;

  return (
    <View style={styles.box} onLayout={onBoxLayout}>
      <Text style={[styles.text, styles.sample]} numberOfLines={1} allowFontScaling={false} onLayout={onSampleLayout} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {MEASURE_SAMPLE}
      </Text>
      <PagedSection<TextRow>
        header={header}
        headerAccessory={headerAccessory}
        rows={rows}
        rowHeight={() => TEXT_ROW_HEIGHT}
        resetKey={`${resetKey}:${cols ?? 0}`}
        jumpTo={jumpToEndKey != null && measured ? {key: `${jumpToEndKey}:${cols}`, index: Math.max(0, rows.length - 1)} : null}
        heightKey={heightKey}
        emptyHint={emptyHint}
        viewportContent={measured ? undefined : null}
        isCountableRow={r => r.lineNo !== null}
        renderRow={r => (
          <View key={r.index} style={styles.row}>
            {lineNumbers ? (
              <Text style={[styles.text, styles.lineNo, {width: numberWidth - NUMBER_GAP}]} numberOfLines={1} allowFontScaling={false}>
                {r.lineNo ?? ''}
              </Text>
            ) : null}
            <Text
              style={[styles.text, {color: textColor}, r.tone === 'bold' && styles.bold, r.tone === 'muted' && styles.muted]}
              numberOfLines={1}
              ellipsizeMode="clip"
              allowFontScaling={false}>
              {r.text}
            </Text>
          </View>
        )}
        textColor={textColor}
        borderColor={borderColor}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {flex: 1},
  // Never seen: laid out only to measure one character's width.
  sample: {position: 'absolute', top: 0, left: 0, opacity: 0},
  row: {height: TEXT_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', overflow: 'hidden'},
  text: {
    fontFamily: 'monospace',
    fontSize: FONT_SIZE,
    lineHeight: TEXT_ROW_HEIGHT,
    includeFontPadding: false,
    textAlignVertical: 'center',
    color: '#000000',
  },
  lineNo: {marginRight: NUMBER_GAP, textAlign: 'right', color: '#767676'},
  bold: {fontWeight: '700'},
  muted: {color: '#767676'},
});
