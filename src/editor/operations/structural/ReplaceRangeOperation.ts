import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import { createDocumentRange, type DocumentRange } from '../../core/DocumentRange.js';

import type { Operation, OperationModification } from '../Operation.js';

interface TextNodeSnapshot {
  readonly node: Text;
  readonly index: number;
  readonly length: number;
}

export class ReplaceRangeOperation implements Operation {
  readonly type = 'replace-range';

  private readonly range: DocumentRange;
  private readonly textOrder = new Map<Node, number>();
  private readonly textSnapshots: TextNodeSnapshot[] = [];

  private insertedNode: Text | null = null;
  private insertionBoundary: DocumentPosition | null = null;

  constructor(
    start: DocumentPosition,
    end: DocumentPosition,
    private readonly replacement: string,
  ) {
    if (typeof replacement !== 'string') {
      throw new TypeError('Replacement must be a string.');
    }

    if (start.node.nodeType !== Node.TEXT_NODE || end.node.nodeType !== Node.TEXT_NODE) {
      throw new TypeError('Range replacement currently requires text-node boundaries.');
    }

    this.range = createDocumentRange(start, end);

    const commonAncestor = this.getCommonAncestor(start.node, end.node);

    const walker = commonAncestor.ownerDocument!.createTreeWalker(
      commonAncestor,
      NodeFilter.SHOW_TEXT,
    );

    let node: Node | null = null;
    let index = 0;

    // TreeWalker.nextNode() excludes its root.
    // Include the root explicitly when it is a text node.
    if (commonAncestor.nodeType === Node.TEXT_NODE) {
      const text = commonAncestor as Text;

      this.textOrder.set(text, index);

      this.textSnapshots.push({
        index,
        length: text.length,
        node: text,
      });

      index++;
    }

    while (true) {
      node = walker.nextNode();
      if (node == null) return;
      const text = node as Text;

      this.textOrder.set(text, index);

      this.textSnapshots.push({
        index,
        length: text.length,
        node: text,
      });

      index++;
    }

    if (!this.textOrder.has(start.node) || !this.textOrder.has(end.node)) {
      throw new Error('Unable to resolve range boundaries.');
    }
  }

  getModifications(): readonly OperationModification[] {
    const { start, end } = this.range;

    const startIndex = this.textOrder.get(start.node)!;
    const endIndex = this.textOrder.get(end.node)!;

    const startNode = start.node as Text;
    const endNode = end.node as Text;

    const startOffset = start.offset;
    const endOffset = end.offset;

    const replacementLength = this.replacement.length;

    return [
      {
        execute: () => {
          const document = start.node.ownerDocument!;

          const range = document.createRange();

          range.setStart(start.node, start.offset);
          range.setEnd(end.node, end.offset);

          // Delete the selected content.
          range.deleteContents();

          // Capture the resulting insertion boundary.
          const boundaryNode = range.startContainer;
          const boundaryOffset = range.startOffset;

          this.insertionBoundary = createPosition(boundaryNode, boundaryOffset);

          this.insertedNode = null;

          // Insert replacement text.
          if (this.replacement.length > 0) {
            const text = document.createTextNode(this.replacement);

            range.insertNode(text);

            this.insertedNode = text;
          }
        },
        from: start,

        mapPosition: (position) => {
          const positionIndex = this.textOrder.get(position.node);

          if (positionIndex === undefined) {
            return position;
          }

          // Positions before the replaced range remain unchanged.
          if (
            positionIndex < startIndex ||
            (positionIndex === startIndex && position.offset < startOffset)
          ) {
            return position;
          }

          // Positions inside the replaced range move to replacement end.
          if (
            positionIndex < endIndex ||
            (positionIndex === endIndex && position.offset <= endOffset)
          ) {
            return this.getReplacementEnd();
          }

          // Positions after the original ending boundary.
          if (positionIndex === endIndex) {
            const survivingNode = this.findSurvivingPositionNode(position.node);

            if (survivingNode) {
              const mappedOffset = position.offset - endOffset;

              return createPosition(survivingNode, mappedOffset);
            }

            return this.getReplacementEnd();
          }

          // Positions in subsequent text nodes are unaffected.
          return position;
        },
        to: end,
      },
    ];
  }

  private getReplacementEnd(): DocumentPosition {
    if (this.insertedNode) {
      return createPosition(this.insertedNode, this.insertedNode.length);
    }

    if (this.insertionBoundary) {
      return this.insertionBoundary;
    }

    throw new Error('Replacement has not been executed.');
  }

  private findSurvivingPositionNode(node: Node): Text | null {
    if (node.nodeType === Node.TEXT_NODE && node.parentNode) {
      return node as Text;
    }

    return null;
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
