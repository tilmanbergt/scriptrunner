/**
 * The shapes sn-plugin-lib's calls return, typed for SuperRunner (the SDK declares most results as
 * `Object`). Only what SuperRunner reads.
 */

export interface SdkResponse<T> {
  success: boolean;
  result?: T;
  error?: {code?: number; message?: string};
}

export const ELEMENT_TYPE = {
  stroke: 0,
  title: 100,
  picture: 200,
  textbox: 500,
  textDigestQuote: 501,
  textDigestCreate: 502,
  link: 600,
  geometry: 700,
  star: 800,
} as const;

export interface SdkRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface SdkPoint {
  x: number;
  y: number;
}

export interface SdkGeometry {
  type: string;
  points: SdkPoint[];
  penColor: number;
  penType: number;
  penWidth: number;
  showLassoAfterInsert: boolean;
  ellipseCenterPoint: SdkPoint | null;
  ellipseMajorAxisRadius: number;
  ellipseMinorAxisRadius: number;
  ellipseAngle: number;
}

/** The fields of sn-plugin-lib's Element that SuperRunner reads or sets. */
export interface SdkElement {
  uuid?: string;
  type: number;
  pageNum?: number;
  layerNum?: number;
  numInPage?: number;
  textBox?: {textContentFull?: string | null; textRect?: SdkRect} | null;
  title?: {X: number; Y: number; width: number; height: number} | null;
  link?: {X: number; Y: number; width: number; height: number; fullText?: string; destPath?: string} | null;
  geometry?: SdkGeometry | null;
  picture?: {rect?: SdkRect} | null;
  recycle?: () => Promise<void>;
}

export interface PenInfo {
  type: number;
  color: number;
  width: number;
}

export function errText(r: SdkResponse<unknown> | null | undefined, fallback: string): string {
  return r?.error?.message || fallback;
}
