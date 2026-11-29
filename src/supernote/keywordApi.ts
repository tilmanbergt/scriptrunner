/**
 * Whole-note reads and keyword writes through sn-plugin-lib (technical-design-0.2.md §6.2, §7.6),
 * each through callHost (permission check, log lines, timeout). Pages here are the SDK's (from 0);
 * I0-1: KeyWord.page and insertKeyWord's page are 0-based, `index` is 1-based per page and right for
 * deleteKeyWord as given. Keyword writes are file-level and need the apply's WriteTicket.
 */
import {PluginFileAPI} from 'sn-plugin-lib';
import {callHost} from './hostCall';
import {SdkResponse} from './sdkTypes';
import {assertNoteWrite, WriteTicket} from './writeLock';

export interface SdkKeyword {
  /** 0-based page. */
  page: number;
  text: string;
  /** 1-based position on its page, for deleteKeyWord. */
  index: number;
}

export interface SdkTitle {
  page: number;
  rect: {x: number; y: number; w: number; h: number};
  style: number;
  covers: number[];
}

function range(n: number): number[] {
  return Array.from({length: n}, (_, i) => i);
}

export async function readKeywords(path: string, pageCount: number): Promise<SdkKeyword[]> {
  if (pageCount <= 0) {return [];}
  const r = await callHost<unknown[]>({
    name: 'getKeyWords',
    permission: 'read',
    path,
    startArgs: [path],
    call: () => PluginFileAPI.getKeyWords(path, range(pageCount)) as Promise<SdkResponse<unknown[]>>,
    ok: x => x.success,
    failMessage: "Could not read the note's keywords.",
    failArgs: [path],
    doneArgs: x => [path, `${(x.result ?? []).length} keywords`],
    timeout: {ms: 30000, message: 'Reading the keywords took too long.'},
  });
  return (r.result ?? []).map((k: any) => ({page: Number(k.page), text: String(k.keyword ?? k.keyWord ?? ''), index: Number(k.index)}));
}

export async function readTitles(path: string, pageCount: number): Promise<SdkTitle[]> {
  if (pageCount <= 0) {return [];}
  const r = await callHost<unknown[]>({
    name: 'getTitles',
    permission: 'read',
    path,
    startArgs: [path],
    call: () => PluginFileAPI.getTitles(path, range(pageCount)) as Promise<SdkResponse<unknown[]>>,
    ok: x => x.success,
    failMessage: "Could not read the note's titles.",
    failArgs: [path],
    doneArgs: x => [path, `${(x.result ?? []).length} titles`],
    timeout: {ms: 30000, message: 'Reading the titles took too long.'},
  });
  return (r.result ?? []).map((t: any) => ({
    page: Number(t.page),
    rect: {x: Number(t.X), y: Number(t.Y), w: Number(t.width), h: Number(t.height)},
    style: Number(t.style),
    covers: Array.isArray(t.controlTrailNums) ? t.controlTrailNums.map(Number) : [],
  }));
}

/** 0-based pages with a five-star. */
export async function readStars(path: string): Promise<number[]> {
  const r = await callHost<number[]>({
    name: 'searchFiveStars',
    permission: 'read',
    path,
    startArgs: [path],
    call: () => PluginFileAPI.searchFiveStars(path) as Promise<SdkResponse<number[]>>,
    ok: x => x.success,
    failMessage: "Could not read the note's five-stars.",
    failArgs: [path],
    doneArgs: x => [path, `${(x.result ?? []).length} pages`],
    timeout: {ms: 30000, message: 'Reading the five-stars took too long.'},
  });
  return (r.result ?? []).map(Number);
}

/** The number of elements on a page (I0-9: a number, ~40 ms). */
export async function readElementCount(path: string, page: number): Promise<number> {
  const r = await callHost<number>({
    name: 'getElementCounts',
    permission: 'read',
    path,
    startArgs: [path, `page=${page}`],
    call: () => PluginFileAPI.getElementCounts(path, page) as Promise<SdkResponse<number>>,
    ok: x => x.success,
    failMessage: 'Could not count the elements of a page.',
    failArgs: [path, `page=${page}`],
    doneArgs: x => [path, `page=${page}`, `${x.result}`],
    timeout: {ms: 15000, message: 'Counting the elements took too long.'},
  });
  return Number(r.result ?? 0);
}

export async function insertKeyword(ticket: WriteTicket, path: string, page: number, text: string): Promise<void> {
  assertNoteWrite(ticket, path, 'insertKeyWord', 'keyword-add');
  await callHost<unknown>({
    name: 'insertKeyWord',
    permission: 'write',
    path,
    startArgs: [path, `page=${page}`, text],
    call: () => PluginFileAPI.insertKeyWord(path, page, text) as Promise<SdkResponse<unknown>>,
    ok: x => x.success && x.result !== false,
    failMessage: 'Could not add the keyword.',
    failArgs: [path, `page=${page}`, text],
    doneArgs: () => [path, `page=${page}`, text],
    timeout: {ms: 30000, message: 'Adding the keyword took too long.'},
  });
}

/** Deletes the keyword at `index` (1-based, from a getKeyWords of this page right before). */
export async function deleteKeyword(ticket: WriteTicket, path: string, page: number, index: number): Promise<void> {
  assertNoteWrite(ticket, path, 'deleteKeyWord', 'keyword-delete');
  await callHost<boolean>({
    name: 'deleteKeyWord',
    permission: 'write',
    path,
    startArgs: [path, `page=${page}`, `index=${index}`],
    call: () => PluginFileAPI.deleteKeyWord(path, page, index) as Promise<SdkResponse<boolean>>,
    ok: x => x.success && x.result !== false,
    failMessage: 'Could not remove the keyword.',
    failArgs: [path, `page=${page}`, `index=${index}`],
    doneArgs: () => [path, `page=${page}`, `index=${index}`],
    timeout: {ms: 30000, message: 'Removing the keyword took too long.'},
  });
}
