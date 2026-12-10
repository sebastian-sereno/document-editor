import type { DocumentPosition } from './DocumentPosition.js';

export function comparePositions(left: DocumentPosition, right: DocumentPosition): number {
  const document = left.node.ownerDocument;

  if (!document || right.node.ownerDocument !== document) {
    throw new Error('Positions must belong to the same document.');
  }

  const leftRange = document.createRange();
  const rightRange = document.createRange();

  leftRange.setStart(left.node, left.offset);
  leftRange.collapse(true);

  rightRange.setStart(right.node, right.offset);
  rightRange.collapse(true);

  return leftRange.compareBoundaryPoints(Range.START_TO_START, rightRange);
}
