// Adapted from Kept GTD src/domain/helpTopics.ts (gtdpara 0.25.1).
/**
 * In-app help: which page of docs/user/ opens for which tab, and the overview page. Pure; the pages
 * come from src/generated/userDocs.ts (scripts/gen-user-docs.mjs).
 */
import {HelpLinkTarget} from './markdownBlocks';

export const HELP_OVERVIEW_PAGE = 'index';

/** Tab key (ui/TabBar.tsx AppTab) → the help page (and heading) "?" opens. */
export const HELP_PAGE_FOR_TAB: Record<string, HelpLinkTarget> = {
  scripts: {page: 'scripts-and-runs', anchor: 'the-scripts-tab'},
  lastRun: {page: 'scripts-and-runs', anchor: 'last-run'},
  data: {page: 'data-and-outputs', anchor: null},
  outputs: {page: 'data-and-outputs', anchor: null},
  settings: {page: 'settings', anchor: null},
};

/** Drops the page's leading `# Title` line (the help header shows the title). */
export function stripLeadingTitle(markdown: string): string {
  return markdown.replace(/^\s*#\s+[^\n]*\n?/, '');
}
