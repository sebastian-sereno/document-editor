import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition, getNodeLength } from '../../core/DocumentPosition.js';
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
  readonly startNode: Text;
  readonly endNode: Text;
  readonly nodes: readonly TextNodeSnapshot[];
  readonly childLists: ReadonlyMap<Node, readonly Node[]>;
  readonly start: number;
  readonly end: number;
  readonly totalLength: number;
}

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

function captureChildLists(root: Node): ReadonlyMap<Node, readonly Node[]> {
  const childLists = new Map<Node, readonly Node[]>();

  for (let current: Node | null = root; current; current = current.parentNode) {
    childLists.set(current, Object.freeze(Array.from(current.childNodes)));
  }

  const visit = (node: Node): void => {
    childLists.set(node, Object.freeze(Array.from(node.childNodes)));
    for (const child of Array.from(node.childNodes)) visit(child);
  };

  visit(root);
  return childLists;
}

function getTreeRoot(node: Node): Node {
  let current = node;
  while (current.parentNode) current = current.parentNode;
  return current;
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
    childLists: captureChildLists(root),
    end: logicalEnd,
    endNode: end.node as Text,
    nodes,
    root,
    start: logicalStart,
    startNode: start.node as Text,
    totalLength: offset,
  };
}

/** Maps a position captured in the original tree after its range was deleted. */
export function mapPositionAfterDeletion(
  position: DocumentPosition,
  snapshot: RangeSnapshot,
): DocumentPosition {
  if (
    !snapshot.root.contains(position.node) &&
    !position.node.contains(snapshot.root) &&
    getTreeRoot(position.node) !== getTreeRoot(snapshot.root)
  ) {
    const startNode = snapshot.nodes.find(({ node }) => node === snapshot.startNode);
    if (!startNode) throw new Error('Unable to resolve original range start node.');
    return createPosition(startNode.node, snapshot.start - startNode.start);
  }

  const item = snapshot.nodes.find(({ node }) => node === position.node);
  if (!item) {
    const originalChildren = snapshot.childLists.get(position.node);
    if (originalChildren && position.offset >= 0 && position.offset <= originalChildren.length) {
      const removedBefore = originalChildren
        .slice(0, position.offset)
        .filter((child) => child.parentNode !== position.node).length;
      const maximum = getNodeLength(position.node);
      return createPosition(position.node, Math.min(position.offset - removedBefore, maximum));
    }

    const maximum = getNodeLength(position.node);
    if (position.offset > maximum) return createPosition(position.node, maximum);
    return position;
  }
  if (position.offset < 0 || position.offset > item.length) return position;

  const startNode = snapshot.nodes.find(({ node }) => node === snapshot.startNode);
  const endNode = snapshot.nodes.find(({ node }) => node === snapshot.endNode);
  if (!startNode || !endNode) throw new Error('Unable to resolve original range boundary nodes.');

  if (startNode === endNode && item === startNode) {
    if (position.offset < snapshot.start - startNode.start) return position;
    if (position.offset <= snapshot.end - startNode.start) {
      return createPosition(startNode.node, snapshot.start - startNode.start);
    }
    return createPosition(startNode.node, position.offset - (snapshot.end - snapshot.start));
  }

  if (item.index < startNode.index) return position;
  if (item.index > endNode.index) return position;
  if (item === startNode && position.offset < snapshot.start - startNode.start) return position;
  if (item === endNode && position.offset > snapshot.end - endNode.start) {
    return createPosition(endNode.node, position.offset - (snapshot.end - endNode.start));
  }

  return createPosition(startNode.node, snapshot.start - startNode.start);
}
