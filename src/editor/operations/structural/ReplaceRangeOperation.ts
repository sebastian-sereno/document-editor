import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition, getNodeLength } from '../../core/DocumentPosition.js';
import { createDocumentRange, type DocumentRange } from '../../core/DocumentRange.js';
import type { Operation, OperationModification } from '../Operation.js';
import { captureRangeSnapshot, type RangeSnapshot } from './RangeUtilities.js';

function getTreeRoot(node: Node): Node {
  let current = node;
  while (current.parentNode) current = current.parentNode;
  return current;
}

export class ReplaceRangeOperation implements Operation {
  readonly type = 'replace-range';

  private readonly range: DocumentRange;
  private readonly snapshot: RangeSnapshot;
  private insertedNode: Text | null = null;
  private trailingNode: Text | null = null;
  private insertionBoundary: DocumentPosition | null = null;

  constructor(
    start: DocumentPosition,
    end: DocumentPosition,
    private readonly replacement: string,
  ) {
    if (typeof replacement !== 'string') {
      throw new TypeError('Replacement must be a string.');
    }

    this.range = createDocumentRange(start, end);
    this.snapshot = captureRangeSnapshot(this.range);
  }

  getModifications(): readonly OperationModification[] {
    const { start, end } = this.range;
    const snapshot = this.snapshot;

    return [
      {
        execute: () => {
          const document = start.node.ownerDocument;
          if (!document) throw new Error('Unable to resolve the owning document.');

          const range = document.createRange();
          range.setStart(start.node, start.offset);
          range.setEnd(end.node, end.offset);
          range.deleteContents();

          this.insertionBoundary = createPosition(range.startContainer, range.startOffset);
          this.insertedNode = null;
          this.trailingNode = null;

          if (this.replacement.length > 0) {
            const inserted = document.createTextNode(this.replacement);
            range.insertNode(inserted);
            this.insertedNode = inserted;

            // Range.insertNode splits a same-node suffix into the text node
            // immediately following the inserted text. Cross-node suffixes
            // remain in the original end boundary node.
            if (start.node === end.node) {
              const next = inserted.nextSibling;
              if (next?.nodeType === Node.TEXT_NODE) this.trailingNode = next as Text;
            }
          } else if (start.node === end.node) {
            this.trailingNode = start.node as Text;
          }
        },
        from: start,
        mapPosition: (position) => this.mapOriginalPosition(position, snapshot),
        to: end,
      },
    ];
  }

  private mapOriginalPosition(
    position: DocumentPosition,
    snapshot: RangeSnapshot,
  ): DocumentPosition {
    if (
      !snapshot.root.contains(position.node) &&
      !position.node.contains(snapshot.root) &&
      getTreeRoot(position.node) !== getTreeRoot(snapshot.root)
    ) {
      return this.getReplacementEnd();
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

    const startItem = snapshot.nodes.find(({ node }) => node === snapshot.startNode);
    const endItem = snapshot.nodes.find(({ node }) => node === snapshot.endNode);
    if (!startItem || !endItem) throw new Error('Unable to resolve original range boundaries.');

    const startOffset = snapshot.start - startItem.start;
    const endOffset = snapshot.end - endItem.start;

    if (startItem === endItem && item === startItem) {
      if (position.offset < startOffset) return position;
      if (position.offset <= endOffset) return this.getReplacementEnd();

      const suffixOffset = position.offset - endOffset;
      if (this.replacement.length === 0) {
        return createPosition(startItem.node, startOffset + suffixOffset);
      }
      if (this.trailingNode) return createPosition(this.trailingNode, suffixOffset);
      return this.getReplacementEnd();
    }

    if (item.index < startItem.index) return position;
    if (item.index > endItem.index) return position;
    if (item === startItem && position.offset < startOffset) return position;
    if (item === endItem && position.offset > endOffset) {
      return createPosition(endItem.node, position.offset - endOffset);
    }

    return this.getReplacementEnd();
  }

  private getReplacementEnd(): DocumentPosition {
    if (this.insertedNode) return createPosition(this.insertedNode, this.insertedNode.length);
    if (this.insertionBoundary) return this.insertionBoundary;
    throw new Error('Replacement has not been executed.');
  }
}
