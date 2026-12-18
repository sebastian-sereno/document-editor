import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createDocumentRange, type DocumentRange } from '../../core/DocumentRange.js';
import type { Operation, OperationModification } from '../Operation.js';
import { captureRangeSnapshot, mapPositionAfterDeletion } from './RangeUtilities.js';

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
          if (!document) throw new Error('Unable to resolve the owning document.');

          const range = document.createRange();
          range.setStart(start.node, start.offset);
          range.setEnd(end.node, end.offset);
          range.deleteContents();
        },
        from: start,
        mapPosition: (position) => mapPositionAfterDeletion(position, snapshot),
        to: end,
      },
    ];
  }
}
