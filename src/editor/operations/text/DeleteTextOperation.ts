import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import type { Operation, OperationModification } from '../Operation.js';

export class DeleteTextOperation implements Operation {
  readonly type = 'delete-text';

  constructor(
    private readonly start: DocumentPosition,
    private readonly end: DocumentPosition,
  ) {
    if (
      !start?.node ||
      !end?.node ||
      start.node !== end.node ||
      start.node.nodeType !== Node.TEXT_NODE
    ) {
      throw new TypeError('Deletion requires positions within the same text node.');
    }

    createPosition(start.node, start.offset);
    createPosition(end.node, end.offset);

    if (start.offset > end.offset) {
      throw new RangeError('Deletion start cannot be after its end.');
    }
  }

  getModifications(): readonly OperationModification[] {
    const node = this.start.node as Text;

    return [
      {
        execute: () => {
          node.deleteData(this.start.offset, this.end.offset - this.start.offset);
        },

        from: this.start,

        mapPosition: (position) => {
          if (position.node !== node) return position;
          if (position.offset <= this.start.offset) return position;
          if (position.offset <= this.end.offset) return createPosition(node, this.start.offset);
          return createPosition(node, position.offset - (this.end.offset - this.start.offset));
        },

        to: this.end,
      },
    ];
  }
}
