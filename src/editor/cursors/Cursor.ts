import type { DocumentPosition } from '../core/DocumentPosition.js';

export interface Cursor {
  readonly id: string;
  readonly position: DocumentPosition;
  /** Selection anchor for this simulated cursor, when it has an active selection. */
  readonly selectionAnchor?: DocumentPosition;
}

export interface CursorSnapshot {
  readonly cursors: readonly Cursor[];
}

export type PositionMapper = (position: DocumentPosition) => DocumentPosition;
