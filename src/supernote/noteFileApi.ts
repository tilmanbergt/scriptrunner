/**
 * A note's pages and elements through sn-plugin-lib, each call through callHost (permission check,
 * log lines, timeout). Reads return plain objects (elements are recycled here, so nothing leaks
 * native cache to scripts). The only write, insertPageElements, needs the apply's WriteTicket
 * (supernote/writeLock.ts) and writes through the open note (S0 §12).
 */
import {PluginCommAPI, PluginFileAPI, PluginNoteAPI} from 'sn-plugin-lib';
import {log, logWarn} from '../utils/log';
import {errorMessage} from '../utils/errorMessage';
import {callHost} from './hostCall';
import {ELEMENT_TYPE, PenInfo, SdkElement, SdkGeometry, SdkResponse} from './sdkTypes';
import {assertNoteWrite, WriteTicket} from './writeLock';
import type {PageSize, PxRect} from '../domain/plan';

export type ElementKind = 'stroke' | 'title' | 'picture' | 'textbox' | 'link' | 'geometry' | 'star' | 'other';

/** What a script sees of an element: data only. */
export interface NoteElement {
  kind: ElementKind;
  /** 1-based position on the page, as the SDK counts it. */
  num: number | null;
  layer: number | null;
  rect: PxRect | null;
  text: string | null;
}

export function kindOfType(type: number): ElementKind {
  switch (type) {
    case ELEMENT_TYPE.stroke: return 'stroke';
    case ELEMENT_TYPE.title: return 'title';
    case ELEMENT_TYPE.picture: return 'picture';
    case ELEMENT_TYPE.textbox:
    case ELEMENT_TYPE.textDigestQuote:
    case ELEMENT_TYPE.textDigestCreate: return 'textbox';
    case ELEMENT_TYPE.link: return 'link';
    case ELEMENT_TYPE.geometry: return 'geometry';
    case ELEMENT_TYPE.star: return 'star';
    default: return 'other';
  }
}

function rectOf(el: SdkElement): PxRect | null {
  const box = el.textBox?.textRect ?? el.picture?.rect;
  if (box) {return {x: box.left, y: box.top, w: box.right - box.left, h: box.bottom - box.top};}
  const xywh = el.title ?? el.link;
  if (xywh) {return {x: xywh.X, y: xywh.Y, w: xywh.width, h: xywh.height};}
  const pts = el.geometry?.points;
  if (pts && pts.length) {
    const xs = pts.map(p => p.x);
    const ys = pts.map(p => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return {x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y};
  }
  return null;
}

function toPlain(el: SdkElement): NoteElement {
  return {
    kind: kindOfType(el.type),
    num: typeof el.numInPage === 'number' ? el.numInPage : null,
    layer: typeof el.layerNum === 'number' ? el.layerNum : null,
    rect: rectOf(el),
    text: el.textBox?.textContentFull ?? el.link?.fullText ?? null,
  };
}

export async function getPageCount(path: string): Promise<number> {
  const r = await callHost<number>({
    name: 'getNoteTotalPageNum',
    permission: 'read',
    path,
    startArgs: [path],
    call: () => PluginFileAPI.getNoteTotalPageNum(path) as Promise<SdkResponse<number>>,
    ok: x => x.success && typeof x.result === 'number',
    failMessage: "Could not read the note's page count.",
    failArgs: [path],
    doneArgs: x => [path, `${x.result} pages`],
    timeout: {ms: 15000, message: 'Reading the page count took too long.'},
  });
  return r.result as number;
}

export async function getPageSize(path: string, page: number): Promise<PageSize> {
  const r = await callHost<PageSize>({
    name: 'getPageSize',
    permission: 'read',
    path,
    startArgs: [path, `page=${page}`],
    call: () => PluginFileAPI.getPageSize(path, page) as Promise<SdkResponse<PageSize>>,
    ok: x => x.success && !!x.result,
    failMessage: 'Could not read the page size.',
    failArgs: [path],
    doneArgs: x => [path, `${x.result?.width}×${x.result?.height}`],
    timeout: {ms: 15000, message: 'Reading the page size took too long.'},
  });
  return r.result as PageSize;
}

/** Every element on `page` (0-based) of `path`, as plain data. Param order as the SDK: page first. */
export async function readElements(page: number, path: string): Promise<NoteElement[]> {
  const r = await callHost<SdkElement[]>({
    name: 'getElements',
    permission: 'read',
    path,
    startArgs: [path, `page=${page}`],
    call: () => PluginFileAPI.getElements(page, path) as Promise<SdkResponse<SdkElement[]>>,
    ok: x => x.success,
    failMessage: "Could not read this page's elements.",
    failArgs: [path],
    doneArgs: x => [path, `${(x.result ?? []).length} elements`],
    timeout: {ms: 30000, message: 'Reading the page took too long.'},
  });
  const elements = r.result ?? [];
  const plain = elements.map(toPlain);
  for (const el of elements) {
    try {
      await el.recycle?.();
    } catch (e) {
      logWarn('readElements: recycle failed', errorMessage(e));
    }
  }
  return plain;
}

export async function getPenInfo(): Promise<PenInfo> {
  try {
    const r = (await PluginCommAPI.getPenInfo()) as SdkResponse<PenInfo> | null;
    if (r?.success && r.result) {return r.result;}
  } catch (e) {
    logWarn('getPenInfo failed, using the default pen', errorMessage(e));
  }
  return {type: 10, color: 0, width: 400};
}

/** Saves the open note's in-memory changes to its file. */
export async function saveCurrentNote(): Promise<void> {
  await callHost<boolean>({
    name: 'saveCurrentNote',
    permission: null,
    startArgs: [],
    call: () => PluginNoteAPI.saveCurrentNote() as Promise<SdkResponse<boolean>>,
    ok: x => x.success,
    failMessage: 'Could not save the open note.',
    failArgs: [],
    failLog: 'error',
    doneArgs: () => [],
    timeout: {ms: 15000, message: 'Saving the note took too long.'},
  });
}

function rectPolygon(rect: PxRect, pen: PenInfo): SdkGeometry {
  const {x, y, w, h} = rect;
  return {
    type: 'GEO_polygon',
    points: [{x, y}, {x: x + w, y}, {x: x + w, y: y + h}, {x, y: y + h}, {x, y}],
    penColor: pen.color,
    penType: pen.type,
    penWidth: pen.width,
    showLassoAfterInsert: false,
    ellipseCenterPoint: null,
    ellipseMajorAxisRadius: 0,
    ellipseMinorAxisRadius: 0,
    ellipseAngle: 0,
  };
}

/** A native-cached geometry element for a rectangle (page pixels), ready for insertPageElements. */
export async function createRectElement(page: number, rect: PxRect, pen: PenInfo): Promise<SdkElement> {
  const r = await callHost<SdkElement>({
    name: 'createElement',
    permission: null,
    startArgs: ['type=700'],
    call: () => PluginCommAPI.createElement(ELEMENT_TYPE.geometry) as Promise<SdkResponse<SdkElement>>,
    ok: x => x.success && !!x.result,
    failMessage: 'Could not create the shape.',
    failArgs: [],
    failLog: 'error',
    doneArgs: () => [],
  });
  const el = r.result as SdkElement;
  el.pageNum = page;
  el.layerNum = 0;
  el.geometry = rectPolygon(rect, pen);
  return el;
}

/**
 * Inserts `elements` on `page` of the open note (S0 §12: shows at once, persists). Refused unless
 * the apply's WriteTicket for `path` is live (layer L4).
 */
export async function insertPageElements(ticket: WriteTicket, path: string, page: number, elements: SdkElement[]): Promise<void> {
  assertNoteWrite(ticket, path, 'insertPageElements', 'elements');
  await callHost<boolean>({
    name: 'insertPageElements',
    permission: 'write',
    path,
    startArgs: [path, `page=${page}`, `${elements.length} elements`],
    call: () => PluginCommAPI.insertPageElements(elements, page, null) as Promise<SdkResponse<boolean>>,
    ok: x => x.success && x.result !== false,
    failMessage: 'Could not add the shapes.',
    failArgs: [path, `page=${page}`],
    doneArgs: () => [path, `page=${page}`],
    timeout: {ms: 30000, message: 'Adding the shapes took too long.'},
  });
  log('insertPageElements: inserted', elements.length, 'on page', page);
}

/** Frees the native cache of elements made with createRectElement (after inserting them, or not). */
export function recycleCreated(elements: SdkElement[]): void {
  for (const el of elements) {
    if (!el.uuid) {continue;}
    try {
      PluginCommAPI.recycleElement(el.uuid);
    } catch (e) {
      logWarn('recycleCreated failed', errorMessage(e));
    }
  }
}

/** Turns the open note to `page` (0-based). Never throws: false when the host refused. */
export async function jumpToPage(page: number): Promise<boolean> {
  try {
    const r = (await PluginCommAPI.jumpToPage(page)) as SdkResponse<boolean> | null;
    return !!r?.success;
  } catch (e) {
    logWarn('jumpToPage failed', errorMessage(e));
    return false;
  }
}

/** Opens another note at `page` (0-based) in the NOTE app (I0-6). Never throws: false when the host refused. */
export async function openNoteAt(path: string, page: number): Promise<boolean> {
  try {
    const r = (await PluginFileAPI.openFile(path, page)) as SdkResponse<boolean> | null;
    return !!r?.success;
  } catch (e) {
    logWarn('openNoteAt failed', errorMessage(e));
    return false;
  }
}
