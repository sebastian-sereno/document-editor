import type { DocumentPosition } from './DocumentPosition.js';
import { createPosition } from './DocumentPosition.js';

export interface DocumentRange {
  readonly start: DocumentPosition;
  readonly end: DocumentPosition;
}
function getTreeRoot(node: Node): Node {
  let current = node;

  while (current.parentNode) {
    current = current.parentNode;
  }

  return current;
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

  if (getTreeRoot(start.node) !== getTreeRoot(end.node)) {
    throw new TypeError('Range positions must belong to the same DOM tree.');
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

  return Object.freeze({
    end: createPosition(end.node, end.offset),
    start: createPosition(start.node, start.offset),
  });
}
