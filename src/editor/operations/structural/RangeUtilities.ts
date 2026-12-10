import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import type { DocumentRange } from '../../core/DocumentRange.js';

export interface TextNodeSnapshot {
  readonly node: Text;
  readonly index: number;
  readonly start: number;
  readonly end: number;
  readonly length: number;
}

export interface RangeSnapshot {
  readonly root: Node;
  readonly nodes: readonly TextNodeSnapshot[];
  readonly start: number;
  readonly end: number;
  readonly totalLength: number;
}

export type PositionRelation = 'before' | 'at-start' | 'inside' | 'at-end' | 'after';

export function getCommonAncestor(first: Node, second: Node): Node {
  const ancestors = new Set<Node>();

  let current: Node | null = first;

  while (current) {
    ancestors.add(current);
    current = current.parentNode;
  }

  current = second;

  while (current) {
    if (ancestors.has(current)) {
      return current;
    }

    current = current.parentNode;
  }

  throw new Error('Range nodes do not share a common ancestor.');
}

export function collectTextNodes(root: Node): Text[] {
  const nodes: Text[] = [];

  if (root.nodeType === Node.TEXT_NODE) {
    nodes.push(root as Text);
  }

  const document = root.ownerDocument;

  if (!document) {
    throw new Error('Range root must belong to a document.');
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);

  let current: Node | null;

  while (true) {
    current = walker.nextNode();
    if (current == null) break;
    nodes.push(current as Text);
  }

  return nodes;
}

export function captureRangeSnapshot(range: DocumentRange): RangeSnapshot {
  const { start, end } = range;

  if (start.node.nodeType !== Node.TEXT_NODE || end.node.nodeType !== Node.TEXT_NODE) {
    throw new TypeError('Range boundaries must be text nodes.');
  }

  const root = getCommonAncestor(start.node, end.node);
  const textNodes = collectTextNodes(root);

  let offset = 0;

  const nodes: TextNodeSnapshot[] = textNodes.map((node, index) => {
    const length = node.data.length;

    const snapshot: TextNodeSnapshot = {
      end: offset + length,
      index,
      length,
      node,
      start: offset,
    };

    offset += length;

    return snapshot;
  });

  const startNode = nodes.find((item) => item.node === start.node);
  const endNode = nodes.find((item) => item.node === end.node);

  if (!startNode || !endNode) {
    throw new Error('Unable to resolve range boundaries.');
  }

  const logicalStart = startNode.start + start.offset;
  const logicalEnd = endNode.start + end.offset;

  if (logicalStart > logicalEnd) {
    throw new RangeError('Range start cannot be after range end.');
  }

  return {
    end: logicalEnd,
    nodes,
    root,
    start: logicalStart,
    totalLength: offset,
  };
}

export function getLogicalOffset(
  position: DocumentPosition,
  snapshot: RangeSnapshot,
): number | null {
  const item = snapshot.nodes.find((entry) => entry.node === position.node);

  if (!item || position.offset < 0 || position.offset > item.length) {
    return null;
  }

  return item.start + position.offset;
}

export function classifyPosition(offset: number, snapshot: RangeSnapshot): PositionRelation {
  if (offset < snapshot.start) return 'before';
  if (offset === snapshot.start) return 'at-start';
  if (offset < snapshot.end) return 'inside';
  if (offset === snapshot.end) return 'at-end';

  return 'after';
}

/**
 * Resolves an original logical offset against the current live DOM.
 *
 * Removed text nodes are ignored.
 * The returned position always references a surviving text node.
 */
export function resolveLogicalOffset(
  offset: number,
  snapshot: RangeSnapshot,
  preferredNode?: Text,
): DocumentPosition {
  const surviving = snapshot.nodes.filter(
    ({ node }) => node.isConnected || node.parentNode !== null,
  );

  const preferred = surviving.find(({ node }) => node === preferredNode);

  if (preferred) {
    const relative = offset - preferred.start;

    if (relative >= 0 && relative <= preferred.length) {
      return createPosition(preferred.node, relative);
    }
  }

  for (const item of surviving) {
    if (offset >= item.start && offset <= item.end) {
      return createPosition(item.node, Math.min(offset - item.start, item.node.data.length));
    }
  }

  const previous = [...surviving].reverse().find((item) => item.end <= offset);

  if (previous) {
    return createPosition(previous.node, previous.node.data.length);
  }

  const next = surviving.find((item) => item.start >= offset);

  if (next) {
    return createPosition(next.node, 0);
  }

  throw new Error('Unable to resolve logical position in the live DOM.');
}
