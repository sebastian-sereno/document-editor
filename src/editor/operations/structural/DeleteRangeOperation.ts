import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createDocumentRange, type DocumentRange } from '../../core/DocumentRange.js';
import type { Operation, OperationModification } from '../Operation.js';
import {
  captureRangeSnapshot,
  classifyPosition,
  getLogicalOffset,
  resolveLogicalOffset,
} from './RangeUtilities.js';

export class DeleteRangeOperation implements Operation {
  readonly type = 'delete-range';

  private readonly range: DocumentRange;

  private readonly snapshot;

  constructor(start: DocumentPosition, end: DocumentPosition) {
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
        },
        from: start,

        mapPosition: (position) => {
          const originalOffset = getLogicalOffset(position, snapshot);
          if (originalOffset === null) return position;

          const relation = classifyPosition(originalOffset, snapshot);

          if (relation === 'before') return position;
          if (relation === 'inside' || relation === 'at-start' || relation === 'at-end') {
            return resolveLogicalOffset(snapshot.start, snapshot);
          }

          const offset = originalOffset - (snapshot.end - snapshot.start);

          return resolveLogicalOffset(offset, snapshot);
        },
        to: end,
      },
    ];
  }
}
