import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import type { Operation, OperationModification } from '../Operation.js';

export class InsertTextOperation implements Operation {
  readonly type = 'insert-text';

  constructor(
    private readonly position: DocumentPosition,
    private readonly text: string,
  ) {
    if (typeof this.text !== 'string' || this.text.length === 0) {
      throw new TypeError('Inserted text must be a non-empty string.');
    }

    if (!this.position?.node || this.position.node.nodeType !== Node.TEXT_NODE) {
      throw new TypeError('Text insertion requires a text node.');
    }

    const node = this.position.node as Text;

    if (
      !Number.isInteger(this.position.offset) ||
      this.position.offset < 0 ||
      this.position.offset > node.data.length
    ) {
      throw new RangeError('Invalid insertion position.');
    }
  }

  getModifications(): readonly OperationModification[] {
    const node = this.position.node as Text;

    return [
      {
        execute: () => {
          node.insertData(this.position.offset, this.text);
        },

        from: this.position,

        mapPosition: (current) => {
          if (current.node !== node) {
            return current;
          }

          return createPosition(
            node,
            current.offset >= this.position.offset
              ? current.offset + this.text.length
              : current.offset,
          );
        },

        to: this.position,
      },
    ];
  }
}
