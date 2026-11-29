/** The in-app help: every tab's "?" target exists in the bundled docs (docs/user, scripts/gen-user-docs.mjs). */
import {HELP_OVERVIEW_PAGE, HELP_PAGE_FOR_TAB, stripLeadingTitle} from '../../src/domain/helpTopics';
import {pageAnchors} from '../../src/domain/helpLinks';
import {USER_DOCS} from '../../src/generated/userDocs';

test('the overview and every tab target exist, with their headings', () => {
  expect(USER_DOCS.pages[HELP_OVERVIEW_PAGE]).toBeDefined();
  for (const [tab, target] of Object.entries(HELP_PAGE_FOR_TAB)) {
    const page = USER_DOCS.pages[target.page];
    expect([tab, page !== undefined]).toEqual([tab, true]);
    if (target.anchor) {expect(pageAnchors(stripLeadingTitle(page.markdown))).toContain(target.anchor);}
  }
});

test('every page is in a group of the index', () => {
  const grouped = new Set(USER_DOCS.groups.flatMap(g => g.pageIds));
  expect(Object.keys(USER_DOCS.pages).filter(id => id !== HELP_OVERVIEW_PAGE && !grouped.has(id))).toEqual([]);
  expect(USER_DOCS.groups.map(g => g.title)).not.toContain('More');
});
