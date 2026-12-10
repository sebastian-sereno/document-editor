import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import { createDocumentRange, type DocumentRange } from '../../core/DocumentRange.js';
import type { Operation, OperationModification } from '../Operation.js';
import {
  captureRangeSnapshot,
  classifyPosition,
  getLogicalOffset,
  resolveLogicalOffset,
} from './RangeUtilities.js';

export class ReplaceRangeOperation implements Operation {
  readonly type = 'replace-range';

  private readonly range: DocumentRange;

  private readonly snapshot;

  private insertedNode: Text | null = null;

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

          if (!document) {
            throw new Error('Unable to resolve the owning document.');
          }

          const range = document.createRange();

          range.setStart(start.node, start.offset);
          range.setEnd(end.node, end.offset);

          range.deleteContents();

          const boundaryNode = range.startContainer;
          const boundaryOffset = range.startOffset;

          this.insertionBoundary = createPosition(boundaryNode, boundaryOffset);

          this.insertedNode = null;

          if (this.replacement.length > 0) {
            const inserted = document.createTextNode(this.replacement);
            range.insertNode(inserted);
            this.insertedNode = inserted;
          }
        },
        from: start,

        mapPosition: (position) => {
          const originalOffset = getLogicalOffset(position, snapshot);
          if (originalOffset === null) return position;

          const relation = classifyPosition(originalOffset, snapshot);

          if (relation === 'before') return position;
          if (relation === 'inside' || relation === 'at-start' || relation === 'at-end') {
            return this.getReplacementEnd();
          }

          // Preserve the original distance from the end boundary.
          const offset = originalOffset - (snapshot.end - snapshot.start) + this.replacement.length;

          if (this.insertedNode) {
            // Positions after the replacement can be resolved
            // relative to the inserted text's logical endpoint.
            const trailing = this.findTrailingPosition(position, originalOffset);
            if (trailing) return trailing;
          }

          return this.resolveAfterReplacement(offset);
        },
        to: end,
      },
    ];
  }

  private getReplacementEnd(): DocumentPosition {
    if (this.insertedNode) {
      return createPosition(this.insertedNode, this.insertedNode.length);
    }

    if (this.insertionBoundary) {
      return this.insertionBoundary;
    }

    throw new Error('Replacement has not been executed.');
  }

  private findTrailingPosition(
    original: DocumentPosition,
    originalOffset: number,
  ): DocumentPosition | null {
    const inserted = this.insertedNode;
    if (!inserted?.parentNode) return null;

    const trailingOffset = originalOffset - this.snapshot.end;

    if (original.node.parentNode) {
      const node = original.node as Text;

      if (trailingOffset <= node.data.length) {
        return createPosition(node, trailingOffset);
      }
    }

    return null;
  }

  private resolveAfterReplacement(offset: number): DocumentPosition {
    if (this.insertedNode) {
      return createPosition(this.insertedNode, this.insertedNode.length);
    }

    if (this.insertionBoundary) {
      return this.insertionBoundary;
    }

    return resolveLogicalOffset(offset, this.snapshot);
  }
}
