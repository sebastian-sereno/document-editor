import { createPosition } from '../../core/DocumentPosition.js';
import type { Operation, OperationModification } from '../Operation.js';

export class DeleteNodeOperation implements Operation {
  readonly type = 'delete-node';

  private readonly modification: OperationModification;
  private readonly parent: Node;
  private readonly index: number;

  constructor(private readonly node: Node) {
    if (!node || typeof node.nodeType !== 'number') {
      throw new TypeError('A valid node is required.');
    }

    if (!node.parentNode) {
      throw new Error('Cannot delete a detached node.');
    }

    this.parent = node.parentNode;
    this.index = Array.prototype.indexOf.call(this.parent.childNodes, node);

    this.modification = {
      execute: () => {
        if (node.parentNode !== this.parent) {
          throw new Error('Node is no longer in its original parent.');
        }

        this.parent.removeChild(node);
      },

      from: createPosition(this.parent, this.index),

      mapPosition: (position) => {
        if (position.node === this.parent) {
          return createPosition(
            this.parent,
            position.offset > this.index ? position.offset - 1 : position.offset,
          );
        }

        if (node.contains(position.node)) {
          return createPosition(this.parent, this.index);
        }

        return position;
      },
      to: createPosition(this.parent, this.index + 1),
    };
  }

  getModifications(): readonly OperationModification[] {
    return [this.modification];
  }
}
