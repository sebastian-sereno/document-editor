import type { DocumentPosition } from './DocumentPosition.js';
import { createPosition } from './DocumentPosition.js';

export interface DocumentRange {
  readonly start: DocumentPosition;
  readonly end: DocumentPosition;
}

export function createDocumentRange(start: DocumentPosition, end: DocumentPosition): DocumentRange {
  if (!start?.node || !end?.node) {
    throw new TypeError('Invalid document range positions.');
  }

  createPosition(start.node, start.offset);
  createPosition(end.node, end.offset);

  if (start.node.ownerDocument !== end.node.ownerDocument) {
    throw new TypeError('Range positions must belong to the same document.');
  }

  const document = start.node.ownerDocument;

  if (!document) {
    throw new TypeError('Range nodes must belong to a document.');
  }

  const range = document.createRange();

  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);

  if (range.collapsed && (start.node !== end.node || start.offset !== end.offset)) {
    throw new RangeError('Invalid document range.');
  }

  const startRange = document.createRange();
  const endRange = document.createRange();

  startRange.setStart(start.node, start.offset);
  startRange.collapse(true);

  endRange.setStart(end.node, end.offset);
  endRange.collapse(true);

  if (startRange.compareBoundaryPoints(0, endRange) > 0) {
    throw new RangeError('Range start cannot be after its end.');
  }

  return Object.freeze({
    end: createPosition(end.node, end.offset),
    start: createPosition(start.node, start.offset),
  });
}
