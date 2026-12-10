import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import type { Operation, OperationModification } from '../Operation.js';

export class InsertNodeOperation implements Operation {
  readonly type = 'insert-node';

  constructor(
    private readonly position: DocumentPosition,
    private readonly node: Node,
  ) {}

  getModifications(): readonly OperationModification[] {
    if (!this.node || typeof this.node.nodeType !== 'number') {
      throw new TypeError('A valid node is required.');
    }

    const parent = this.position?.node;

    if (
      !parent ||
      (parent.nodeType !== Node.ELEMENT_NODE && parent.nodeType !== Node.DOCUMENT_FRAGMENT_NODE)
    ) {
      throw new TypeError('Node insertion requires a parent container.');
    }

    if (parent === this.node || this.node.contains(parent)) {
      throw new Error('Cannot insert a node into itself or its descendant.');
    }

    if (this.node.parentNode) {
      throw new Error('Node is already attached to a parent.');
    }

    if (
      !Number.isInteger(this.position.offset) ||
      this.position.offset < 0 ||
      this.position.offset > parent.childNodes.length
    ) {
      throw new RangeError('Invalid insertion position.');
    }

    return [
      {
        execute: () => {
          parent.insertBefore(this.node, parent.childNodes[this.position.offset] ?? null);
        },

        from: this.position,

        mapPosition: (current) => {
          if (current.node !== parent) {
            return current;
          }

          return createPosition(
            parent,
            current.offset > this.position.offset ? current.offset + 1 : current.offset,
          );
        },

        to: this.position,
      },
    ];
  }
}
