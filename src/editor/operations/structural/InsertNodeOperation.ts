import type { DocumentPosition } from '../../core/DocumentPosition.js';
import { createPosition } from '../../core/DocumentPosition.js';
import type { Operation, OperationModification } from '../Operation.js';

export type NodeInsertionMode = 'clone' | 'move';

export interface NodeInsertionOptions {
  /** Deep-clone the supplied node instead of transferring it. */
  readonly mode?: NodeInsertionMode;
}

/**
 * Inserts a node at a child boundary or text position.
 *
 * A directly-created operation transfers a detached node by default.
 * Higher-level APIs may choose clone mode as their friendlier default.
 */
export class InsertNodeOperation implements Operation {
  readonly type = 'insert-node';

  private readonly sourceNode: Node;
  private readonly options: NodeInsertionOptions;

  private inserted!: Node;
  private parent!: Node;
  private textNode: Text | null = null;
  private textOffset = -1;
  private containerOffset = -1;
  private originalParent: Node | null = null;
  private originalIndex = -1;
  private insertedCount = 0;

  private insertionIndex = -1;
  private sourceIndexAfterSplit = -1;
  private suffixNode: Text | null = null;
  private splitText = false;
  private sameParentNoop = false;
  private prepared = false;

  constructor(
    private readonly position: DocumentPosition,
    node: Node,
    options: NodeInsertionOptions = {},
  ) {
    this.sourceNode = node;
    this.options = options;
  }

  getModifications(): readonly OperationModification[] {
    this.prepare();

    return [
      {
        execute: () => this.execute(),
        from: this.position,
        mapPosition: (current) => this.mapPosition(current),
        to: this.position,
      },
    ];
  }

  private prepare(): void {
    if (this.prepared) return;

    const node = this.sourceNode;
    if (!node || typeof node.nodeType !== 'number') {
      throw new TypeError('A valid node is required.');
    }

    const allowedTypes: number[] = [
      Node.ELEMENT_NODE,
      Node.TEXT_NODE,
      Node.COMMENT_NODE,
      Node.DOCUMENT_FRAGMENT_NODE,
    ];
    if (!allowedTypes.includes(node.nodeType)) {
      throw new TypeError(
        'Only element, text, comment, and DocumentFragment nodes can be inserted.',
      );
    }

    if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE && 'host' in node) {
      throw new TypeError('A ShadowRoot cannot be inserted as a node.');
    }

    const position = this.position;
    if (
      !position?.node ||
      typeof position.node.nodeType !== 'number' ||
      !Number.isInteger(position.offset) ||
      position.offset < 0
    ) {
      throw new TypeError('A valid insertion position is required.');
    }

    this.textNode = position.node.nodeType === Node.TEXT_NODE ? (position.node as Text) : null;
    this.textOffset = this.textNode ? position.offset : -1;

    const parent = this.textNode ? this.textNode.parentNode : position.node;
    if (!parent || parent.nodeType !== Node.ELEMENT_NODE) {
      throw new TypeError('Node insertion requires a parent container.');
    }

    this.parent = parent;
    this.containerOffset = this.textNode
      ? (Array.prototype.indexOf.call(parent.childNodes, this.textNode) as number)
      : position.offset;

    if (this.textNode) {
      if (this.containerOffset < 0 || this.textOffset > this.textNode.length) {
        throw new RangeError('Invalid insertion position.');
      }
    } else if (this.containerOffset > parent.childNodes.length) {
      throw new RangeError('Invalid insertion position.');
    }

    if (parent === node || node.contains(parent) || node === this.textNode) {
      throw new Error('Cannot insert a node into itself or its descendant.');
    }

    const mode = this.options.mode;
    if (mode !== undefined && mode !== 'clone' && mode !== 'move') {
      throw new TypeError('Node insertion mode must be "clone" or "move".');
    }

    // Direct operations require an unattached node unless clone mode was
    // explicitly requested. InsertionManager supplies clone mode by default.
    if (mode === undefined && node.parentNode) {
      throw new Error('Node is already attached to a parent.');
    }

    this.originalParent = mode === 'move' ? node.parentNode : null;
    this.originalIndex = this.originalParent
      ? (Array.prototype.indexOf.call(this.originalParent.childNodes, node) as number)
      : -1;

    this.inserted = mode === 'clone' ? node.cloneNode(true) : node;
    this.insertedCount =
      this.inserted.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? this.inserted.childNodes.length : 1;

    if (this.insertedCount === 0) {
      throw new Error('Cannot insert an empty node or DocumentFragment.');
    }

    this.sameParentNoop =
      !this.textNode &&
      this.originalParent === this.parent &&
      (this.containerOffset === this.originalIndex ||
        this.containerOffset === this.originalIndex + 1);

    this.prepared = true;
  }

  private execute(): void {
    if (this.sameParentNoop) return;

    let reference: Node | null;

    if (this.textNode) {
      if (this.textOffset === 0) {
        // Keep the original text node and its identity at the leading edge.
        reference = this.textNode;
      } else if (this.textOffset === this.textNode.length) {
        // Likewise, no split is needed at the trailing edge.
        reference = this.textNode.nextSibling;
      } else {
        this.suffixNode = this.textNode.splitText(this.textOffset);
        this.splitText = true;
        reference = this.suffixNode;
      }
    } else {
      reference = this.parent.childNodes[this.containerOffset] ?? null;
    }

    if (this.originalParent === this.parent && this.originalParent) {
      this.sourceIndexAfterSplit = Array.prototype.indexOf.call(
        this.parent.childNodes,
        this.inserted,
      ) as number;
    }

    const fragmentChildren =
      this.inserted.nodeType === Node.DOCUMENT_FRAGMENT_NODE
        ? Array.from(this.inserted.childNodes)
        : [this.inserted];

    this.parent.insertBefore(this.inserted, reference);

    const firstInserted = fragmentChildren[0];
    if (!firstInserted) throw new Error('Inserted node could not be resolved.');

    this.insertionIndex = Array.prototype.indexOf.call(
      this.parent.childNodes,
      firstInserted,
    ) as number;
  }

  private mapPosition(current: DocumentPosition): DocumentPosition {
    if (this.sameParentNoop) return current;

    if (this.textNode && current.node === this.textNode) {
      if (!this.splitText) return current;
      if (current.offset < this.textOffset) return current;

      if (current.offset === this.textOffset) {
        return createPosition(this.parent, this.insertionIndex + this.insertedCount);
      }

      const suffix = this.suffixNode;
      if (!suffix) throw new Error('Split text suffix could not be resolved.');

      return createPosition(suffix, current.offset - this.textOffset);
    }

    let mappedOffset = current.offset;

    // Splitting a text node adds one child to its parent.
    if (
      this.splitText &&
      current.node === this.parent &&
      mappedOffset >= this.containerOffset + 1
    ) {
      mappedOffset += 1;
    }

    if (this.originalParent && current.node === this.originalParent && this.originalIndex >= 0) {
      const sourceIndex =
        this.originalParent === this.parent && this.splitText
          ? this.sourceIndexAfterSplit
          : this.originalIndex;

      if (sourceIndex >= 0 && mappedOffset > sourceIndex) mappedOffset -= 1;
    }

    // A position exactly at the insertion boundary retains its affinity.
    if (
      current.node === this.parent &&
      this.insertionIndex >= 0 &&
      mappedOffset > this.insertionIndex
    ) {
      mappedOffset += this.insertedCount;
    }

    if (current.node === this.parent || current.node === this.originalParent) {
      return createPosition(current.node, mappedOffset);
    }

    return current;
  }
}
