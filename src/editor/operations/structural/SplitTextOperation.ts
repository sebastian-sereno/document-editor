import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import type { Operation, OperationModification } from '../Operation.js';

export class SplitTextOperation implements Operation {
  readonly type = 'split-text';

  private readonly modification: OperationModification;

  constructor(private readonly position: DocumentPosition) {
    if (position.node.nodeType !== Node.TEXT_NODE) {
      throw new TypeError('Text splitting requires a text node.');
    }

    createPosition(position.node, position.offset);

    this.modification = {
      execute: () => {
        const node = position.node as Text;
        const parent = node.parentNode;

        if (!parent) {
          throw new Error('Cannot split a detached text node.');
        }

        node.splitText(position.offset);
      },

      from: position,

      mapPosition: (current) => {
        if (current.node !== position.node) {
          return current;
        }

        if (current.offset <= position.offset) {
          return current;
        }

        // The new node is created during execution.
        const nextNode = position.node.nextSibling;

        if (!nextNode || nextNode.nodeType !== Node.TEXT_NODE) {
          throw new Error('Split text node could not be resolved.');
        }

        return createPosition(nextNode, current.offset - position.offset);
      },
      to: position,
    };
  }

  getModifications(): readonly OperationModification[] {
    return [this.modification];
  }
}
