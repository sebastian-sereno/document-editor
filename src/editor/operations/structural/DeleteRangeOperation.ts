import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import { createDocumentRange, type DocumentRange } from '../../core/DocumentRange.js';

import type { Operation, OperationModification } from '../Operation.js';

export class DeleteRangeOperation implements Operation {
  readonly type = 'delete-range';

  private readonly range: DocumentRange;

  private readonly textOrder: Map<Node, number>;

  constructor(start: DocumentPosition, end: DocumentPosition) {
    if (start.node.nodeType !== Node.TEXT_NODE || end.node.nodeType !== Node.TEXT_NODE) {
      throw new TypeError('Range deletion currently requires text-node boundaries.');
    }

    this.range = createDocumentRange(start, end);

    const commonAncestor = this.getCommonAncestor(start.node, end.node);

    this.textOrder = new Map();

    let index = 0;

    // Include the common ancestor if it is itself a text node.
    if (commonAncestor.nodeType === Node.TEXT_NODE) {
      this.textOrder.set(commonAncestor, index++);
    }

    const walker = commonAncestor.ownerDocument!.createTreeWalker(
      commonAncestor,
      NodeFilter.SHOW_TEXT,
    );

    let node: Node | null;

    while (true) {
      node = walker.nextNode();
      if (node == null) break;
      this.textOrder.set(node, index++);
    }

    if (!this.textOrder.has(start.node) || !this.textOrder.has(end.node)) {
      throw new Error('Unable to resolve range boundaries.');
    }

    if (this.textOrder.get(start.node)! > this.textOrder.get(end.node)!) {
      throw new RangeError('Range start cannot be after range end.');
    }
  }

  getModifications(): readonly OperationModification[] {
    const { start, end } = this.range;

    return [
      {
        execute: () => {
          const document = start.node.ownerDocument!;

          const range = document.createRange();

          range.setStart(start.node, start.offset);
          range.setEnd(end.node, end.offset);

          range.deleteContents();
        },
        from: start,

        mapPosition: (position) => {
          const positionIndex = this.textOrder.get(position.node);

          const startIndex = this.textOrder.get(start.node)!;
          const endIndex = this.textOrder.get(end.node)!;

          if (positionIndex === undefined) {
            return position;
          }

          // Single text-node deletion.
          if (start.node === end.node) {
            if (position.node !== start.node) {
              return position;
            }

            if (position.offset <= start.offset) {
              return position;
            }

            if (position.offset <= end.offset) {
              return createPosition(start.node, start.offset);
            }

            return createPosition(start.node, position.offset - (end.offset - start.offset));
          }

          // Positions before the deletion remain unchanged.
          if (
            positionIndex < startIndex ||
            (positionIndex === startIndex && position.offset <= start.offset)
          ) {
            return position;
          }

          // Positions after the end boundary remain in the
          // surviving end text node.
          if (positionIndex === endIndex && position.offset > end.offset) {
            return createPosition(end.node, position.offset - end.offset);
          }

          if (positionIndex > endIndex) {
            return position;
          }

          // Positions inside the deleted range collapse.
          return createPosition(start.node, start.offset);
        },
        to: end,
      },
    ];
  }

  private getCommonAncestor(first: Node, second: Node): Node {
    const ancestors = new Set<Node>();

    let current: Node | null = first;

    while (current) {
      ancestors.add(current);
      current = current.parentNode;
    }

    current = second;

    while (current) {
      if (ancestors.has(current)) {
        return current;
      }

      current = current.parentNode;
    }

    throw new Error('Range nodes do not share a common ancestor.');
  }
}
