// Adapted from Kept GTD src/ui/HelpOverlay.tsx (gtdpara 0.25.1): a tab body instead of an overlay,
// with its own Back history.
/**
 * "?": the user guide (docs/user/*.md, bundled by scripts/gen-user-docs.mjs into
 * src/generated/userDocs.ts) - the same pages as on GitHub. Left: Overview and the groups of
 * docs/user/index.md; right: the selected page, paged, never scrolled. Links between pages are
 * tappable; ‹ Back walks back through the pages read. Opens at the page for the tab "?" was tapped on.
 */
import React, {useCallback, useMemo, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {HELP_OVERVIEW_PAGE, stripLeadingTitle} from '../domain/helpTopics';
import {findAnchorBlock} from '../domain/helpLinks';
import {HelpLinkTarget, parseMarkdownBlocks} from '../domain/markdownBlocks';
import {USER_DOCS} from '../generated/userDocs';
import MarkdownPager from '../ui/MarkdownBlocks';
import PagedSection from '../ui/PagedSection';
import {FONT, SPACING, useThemeColors} from '../ui/theme';
import {requestEinkRefresh} from '../utils/screenRefresh';

interface Props {
  /** Where to open: the page for the tab "?" was tapped on, or the overview. */
  start: HelpLinkTarget | null;
}

const ROW_HEIGHT = 40;
const GROUP_ROW_HEIGHT = 34;

type NavRow = {kind: 'group'; title: string} | {kind: 'page'; id: string};

function navRows(): NavRow[] {
  const rows: NavRow[] = USER_DOCS.pages[HELP_OVERVIEW_PAGE] ? [{kind: 'page', id: HELP_OVERVIEW_PAGE}] : [];
  for (const group of USER_DOCS.groups) {
    rows.push({kind: 'group', title: group.title});
    for (const id of group.pageIds) {rows.push({kind: 'page', id});}
  }
  return rows;
}

interface Place {
  page: string;
  /** First block shown. */
  row: number;
}

/** The block a link target opens at: its heading, or the top. */
function rowFor(target: HelpLinkTarget): number {
  const page = USER_DOCS.pages[target.page];
  if (!page || !target.anchor) {return 0;}
  return Math.max(0, findAnchorBlock(parseMarkdownBlocks(stripLeadingTitle(page.markdown)), target.anchor));
}

function placeFor(target: HelpLinkTarget | null): Place {
  if (!target || !USER_DOCS.pages[target.page]) {return {page: HELP_OVERVIEW_PAGE, row: 0};}
  return {page: target.page, row: rowFor(target)};
}

export default function HelpScreen({start}: Props): React.JSX.Element {
  const {textColor, borderColor} = useThemeColors();
  const [place, setPlace] = useState<Place>(() => placeFor(start));
  const [history, setHistory] = useState<Place[]>([]);
  const [firstRow, setFirstRow] = useState(0);
  const [nav, setNav] = useState(0);
  const rows = useMemo(navRows, []);
  const page = USER_DOCS.pages[place.page];
  const markdown = useMemo(() => (page ? stripLeadingTitle(page.markdown) : ''), [page]);
  const selectedIndex = rows.findIndex(r => r.kind === 'page' && r.id === place.page);

  const go = useCallback(
    (next: Place) => {
      setHistory(h => [...h, {page: place.page, row: firstRow}]);
      setPlace(next);
      setNav(n => n + 1);
      requestEinkRefresh();
    },
    [place.page, firstRow],
  );

  const back = () => {
    const prev = history[history.length - 1];
    if (!prev) {return;}
    setHistory(h => h.slice(0, -1));
    setPlace(prev);
    setNav(n => n + 1);
    requestEinkRefresh();
  };

  return (
    <View style={styles.root}>
      <View style={[styles.left, {borderColor}]}>
        <PagedSection<NavRow>
          header="Help"
          headerAccessory={
            history.length > 0 ? (
              <Pressable onPress={back} hitSlop={10} style={styles.back}>
                <Text style={[styles.backText, {color: textColor}]}>‹ Back</Text>
              </Pressable>
            ) : undefined
          }
          rows={rows}
          rowHeight={row => (row.kind === 'group' ? GROUP_ROW_HEIGHT : ROW_HEIGHT)}
          isCountableRow={row => row.kind === 'page'}
          jumpTo={selectedIndex >= 0 ? {key: place.page, index: selectedIndex} : null}
          heightKey="help:topics"
          renderRow={row =>
            row.kind === 'group' ? (
              <View key={`g:${row.title}`} style={styles.groupRow}>
                <Text style={[styles.groupTitle, {color: textColor}]}>{row.title.toUpperCase()}</Text>
              </View>
            ) : (
              <Pressable key={row.id} onPress={() => go({page: row.id, row: 0})} style={styles.row} hitSlop={2}>
                <Text style={[styles.pageText, {color: textColor}, row.id === place.page && styles.selected]} numberOfLines={1}>
                  {row.id === place.page ? '▸ ' : '  '}
                  {USER_DOCS.pages[row.id]?.title ?? row.id}
                </Text>
              </Pressable>
            )
          }
          textColor={textColor}
          borderColor={borderColor}
        />
      </View>
      <View style={styles.right}>
        {page ? (
          <MarkdownPager
            markdown={markdown}
            header={page.title}
            resetKey={place.page}
            jumpTo={{key: nav, row: place.row}}
            onLink={link => go(placeFor(link))}
            onFirstRowChange={setFirstRow}
            emptyHint="This page is empty."
            textColor={textColor}
            borderColor={borderColor}
          />
        ) : (
          <Text style={[styles.pageText, {color: textColor}]}>No help pages in this build.</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, flexDirection: 'row'},
  left: {width: '30%', borderRightWidth: 1, paddingHorizontal: SPACING.base},
  back: {paddingHorizontal: SPACING.sm},
  backText: {fontSize: FONT.small, fontWeight: '600'},
  groupRow: {height: GROUP_ROW_HEIGHT, justifyContent: 'flex-end'},
  groupTitle: {fontSize: FONT.small, fontWeight: '700', opacity: 0.6, marginBottom: 2},
  row: {height: ROW_HEIGHT, justifyContent: 'center'},
  pageText: {fontSize: FONT.medium},
  selected: {fontWeight: '700'},
  right: {flex: 1, paddingHorizontal: SPACING.lg, paddingTop: SPACING.xs},
});
