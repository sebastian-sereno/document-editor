import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import type { Operation, OperationModification } from '../Operation.js';

export class ReplaceTextOperation implements Operation {
  readonly type = 'replace-text';

  private readonly modification: OperationModification;

  constructor(
    private readonly start: DocumentPosition,
    private readonly end: DocumentPosition,
    private readonly replacement: string,
  ) {
    if (typeof replacement !== 'string') {
      throw new TypeError('Replacement must be a string.');
    }

    if (start.node !== end.node || start.node.nodeType !== Node.TEXT_NODE) {
      throw new TypeError('Replacement requires positions within the same text node.');
    }

    createPosition(start.node, start.offset);
    createPosition(end.node, end.offset);

    if (start.offset > end.offset) {
      throw new RangeError('Replacement start cannot be after its end.');
    }

    this.modification = {
      execute: () => {
        const node = start.node as Text;

        node.replaceData(start.offset, end.offset - start.offset, replacement);
      },
      from: start,

      mapPosition: (position) => {
        if (position.node !== start.node) {
          return position;
        }

        const removedLength = end.offset - start.offset;
        const delta = replacement.length - removedLength;

        if (position.offset <= start.offset) {
          return position;
        }

        if (position.offset <= end.offset) {
          return createPosition(position.node, start.offset + replacement.length);
        }

        return createPosition(position.node, position.offset + delta);
      },
      to: end,
    };
  }

  getModifications(): readonly OperationModification[] {
    return [this.modification];
  }
}
