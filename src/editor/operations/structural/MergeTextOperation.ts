import { createPosition } from '../../core/DocumentPosition.js';
import type { Operation, OperationModification } from '../Operation.js';

export class MergeTextOperation implements Operation {
  readonly type = 'merge-text';

  private readonly modification: OperationModification;
  private readonly originalLength: number;

  constructor(
    private readonly first: Text,
    private readonly second: Text,
  ) {
    if (first.nodeType !== Node.TEXT_NODE || second.nodeType !== Node.TEXT_NODE) {
      throw new TypeError('Merging requires two text nodes.');
    }

    if (!first.parentNode || first.parentNode !== second.parentNode) {
      throw new Error('Text nodes must have the same parent.');
    }

    if (first.nextSibling !== second) {
      throw new Error('Text nodes must be adjacent.');
    }

    this.originalLength = first.length;

    this.modification = {
      execute: () => {
        first.appendData(second.data);
        second.remove();
      },

      from: createPosition(first, this.originalLength),

      mapPosition: (position) => {
        if (position.node === second) {
          return createPosition(first, this.originalLength + position.offset);
        }

        return position;
      },
      to: createPosition(second, 0),
    };
  }

  getModifications(): readonly OperationModification[] {
    return [this.modification];
  }
}
