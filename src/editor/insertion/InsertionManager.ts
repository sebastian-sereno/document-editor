import type { CaretManager } from '../caret/CaretManager.js';
import type { DocumentPosition } from '../core/DocumentPosition.js';
import { createPosition } from '../core/DocumentPosition.js';
import type { CursorManager } from '../cursors/CursorManager.js';
import type { Operation, OperationModification } from '../operations/Operation.js';
import type { OperationManager } from '../operations/OperationManager.js';
import type { OperationResult } from '../operations/OperationResult.js';

import {
  InsertNodeOperation,
  type NodeInsertionOptions,
} from '../operations/structural/InsertNodeOperation.js';
import { InsertTextOperation } from '../operations/text/InsertTextOperation.js';

export interface HTMLInsertionOptions {
  /** Optional trusted sanitizer. Its output is sanitized again by the built-in policy. */
  readonly sanitize?: (html: string) => string;
}

class MultipleInsertTextOperation implements Operation {
  readonly type = 'insert-text-multiple';

  constructor(
    private readonly positions: readonly DocumentPosition[],
    private readonly text: string,
  ) {}

  getModifications(): readonly OperationModification[] {
    if (typeof this.text !== 'string' || this.text.length === 0) {
      throw new TypeError('Inserted text must be a non-empty string.');
    }

    if (this.positions.length === 0) {
      throw new Error('At least one insertion position is required.');
    }

    const modifications = this.positions.flatMap((position) => {
      if (position.node.nodeType === Node.TEXT_NODE) {
        return new InsertTextOperation(position, this.text).getModifications();
      }

      const document = position.node.ownerDocument;
      if (!document) throw new Error('Insertion position has no owning document.');
      return new InsertNodeOperation(position, document.createTextNode(this.text), {
        mode: 'move',
      }).getModifications();
    });

    const seen = new Map<Node, Set<number>>();

    for (const modification of modifications) {
      const { node, offset } = modification.from;

      let offsets = seen.get(node);

      if (!offsets) {
        offsets = new Set<number>();
        seen.set(node, offsets);
      }

      if (offsets.has(offset)) {
        throw new Error('Duplicate cursor positions are not allowed.');
      }

      offsets.add(offset);
    }

    return modifications;
  }
}

/**
 * Inserts text at an element child boundary while coalescing adjacent text
 * siblings. Keeping this as one operation ensures position mapping, rollback,
 * undo, and redo all observe one atomic DOM change.
 */
class InsertTextAtBoundaryOperation implements Operation {
  readonly type = 'insert-text-at-boundary';

  private readonly parent: Node;
  private readonly offset: number;
  private readonly previous: Text | null;
  private readonly next: Text | null;
  private survivor: Text | null = null;
  private insertionOffset = 0;
  private insertedNode: Text | null = null;
  private readonly originalPreviousLength: number;
  private readonly nextIndex: number;

  constructor(
    private readonly position: DocumentPosition,
    private readonly text: string,
  ) {
    const { node, offset } = position;
    if (node.nodeType !== Node.ELEMENT_NODE) {
      throw new TypeError('Boundary text insertion requires an element container.');
    }
    if (!Number.isInteger(offset) || offset < 0 || offset > node.childNodes.length) {
      throw new RangeError('Invalid insertion position.');
    }
    if (typeof text !== 'string' || text.length === 0) {
      throw new TypeError('Inserted text must be a non-empty string.');
    }

    this.parent = node;
    this.offset = offset;
    const previous = node.childNodes[offset - 1] ?? null;
    const next = node.childNodes[offset] ?? null;
    this.previous = previous?.nodeType === Node.TEXT_NODE ? (previous as Text) : null;
    this.next = next?.nodeType === Node.TEXT_NODE ? (next as Text) : null;
    this.originalPreviousLength = this.previous?.data.length ?? 0;
    this.nextIndex = this.next ? offset : -1;
  }

  getCaretPosition(): DocumentPosition {
    if (!this.survivor) {
      throw new Error('Text insertion has not executed.');
    }
    return createPosition(this.survivor, this.insertionOffset + this.text.length);
  }

  getModifications(): readonly OperationModification[] {
    return [
      {
        execute: () => this.execute(),
        from: this.position,
        mapPosition: (position) => this.mapPosition(position),
        to: this.position,
      },
    ];
  }

  private execute(): void {
    if (this.previous) {
      this.survivor = this.previous;
      this.insertionOffset = this.originalPreviousLength;
      this.previous.insertData(this.insertionOffset, this.text);

      if (this.next) {
        this.previous.appendData(this.next.data);
        this.next.remove();
      }
      return;
    }

    if (this.next) {
      this.survivor = this.next;
      this.insertionOffset = 0;
      this.next.insertData(0, this.text);
      return;
    }

    const document = this.parent.ownerDocument;
    if (!document) throw new Error('Insertion container has no owning document.');
    this.insertedNode = document.createTextNode(this.text);
    this.parent.insertBefore(this.insertedNode, this.parent.childNodes[this.offset] ?? null);
    this.survivor = this.insertedNode;
    this.insertionOffset = 0;
  }

  private mapPosition(position: DocumentPosition): DocumentPosition {
    if (this.previous && position.node === this.previous) {
      return createPosition(
        this.previous,
        position.offset >= this.originalPreviousLength
          ? position.offset + this.text.length
          : position.offset,
      );
    }

    if (this.next && position.node === this.next) {
      if (this.previous) {
        return createPosition(
          this.previous,
          this.originalPreviousLength + this.text.length + position.offset,
        );
      }
      return createPosition(this.next, position.offset + this.text.length);
    }

    if (position.node === this.parent) {
      let mappedOffset = position.offset;
      if (this.next && this.previous && mappedOffset > this.nextIndex) {
        mappedOffset -= 1;
      } else if (!this.previous && !this.next && mappedOffset > this.offset) {
        mappedOffset += 1;
      }
      return createPosition(this.parent, mappedOffset);
    }

    return position;
  }
}

export class InsertionManager {
  private failureSequence = 0;
  constructor(
    private readonly operations: OperationManager,
    private readonly caret: CaretManager,
    private readonly cursors: CursorManager,
  ) {}

  private createFailure(error: unknown): OperationResult {
    const startedAt = Date.now();
    const id = `operation-failed-${startedAt.toString(16).slice(-8)}-${++this.failureSequence}`;

    return this.operations.createFailedResult(id, 'insertion', startedAt, error);
  }

  insertText(text: string): OperationResult {
    try {
      return this.insertTextAt(this.caret.get(), text);
    } catch (error) {
      return this.createFailure(error);
    }
  }

  insertTextAt(position: DocumentPosition, text: string): OperationResult {
    try {
      if (typeof text !== 'string' || text.length === 0) {
        throw new TypeError('Inserted text must be a non-empty string.');
      }

      if (position.node.nodeType !== Node.TEXT_NODE) {
        const document = position.node.ownerDocument;
        if (!document) throw new Error('Insertion position has no owning document.');

        const currentCaret = this.caret.get();
        const shouldAdvanceCaret =
          currentCaret.node === position.node && currentCaret.offset === position.offset;
        const operation = new InsertTextAtBoundaryOperation(position, text);
        const result = this.operations.execute(operation);

        // The boundary operation reuses an adjacent text node when possible,
        // and merges both neighbors when typing between two text nodes. Move
        // only the active caret; other logical positions are handled by its mapper.
        if (result.status === 'success' && shouldAdvanceCaret) {
          this.caret.set(operation.getCaretPosition());
        }

        return result;
      }

      return this.operations.execute(new InsertTextOperation(position, text));
    } catch (error) {
      return this.createFailure(error);
    }
  }

  insertTextAtCursors(text: string): OperationResult {
    try {
      this.assertValidText(text);

      const cursors = this.cursors.getAll();

      if (cursors.length === 0) {
        return this.createFailure(new Error('No active cursors available for insertion.'));
      }

      const positions = cursors.map((cursor) => cursor.position);

      return this.operations.execute(new MultipleInsertTextOperation(positions, text));
    } catch (error) {
      return this.createFailure(error);
    }
  }

  insertNodeAt(
    position: DocumentPosition,
    node: Node,
    options: NodeInsertionOptions = {},
  ): OperationResult {
    try {
      return this.operations.execute(
        new InsertNodeOperation(position, node, {
          mode: options.mode ?? 'clone',
        }),
      );
    } catch (error) {
      return this.createFailure(error);
    }
  }

  insertNode(node: Node, options: NodeInsertionOptions = {}): OperationResult {
    try {
      return this.insertNodeAt(this.caret.get(), node, options);
    } catch (error) {
      return this.createFailure(error);
    }
  }

  insertHTML(html: string, options: HTMLInsertionOptions = {}): OperationResult {
    try {
      return this.insertHTMLAt(this.caret.get(), html, options);
    } catch (error) {
      return this.createFailure(error);
    }
  }

  insertHTMLAt(
    position: DocumentPosition,
    html: string,
    options: HTMLInsertionOptions = {},
  ): OperationResult {
    try {
      if (typeof html !== 'string') throw new TypeError('HTML input must be a string.');
      const document = position.node.ownerDocument;
      if (!document) throw new Error('Unable to resolve the insertion document.');

      const source = options.sanitize ? options.sanitize(html) : html;
      if (typeof source !== 'string') throw new TypeError('HTML sanitizer must return a string.');

      const template = document.createElement('template');
      template.innerHTML = source;
      this.sanitizeFragment(template.content);

      return this.operations.execute(
        new InsertNodeOperation(position, template.content, { mode: 'move' }),
      );
    } catch (error) {
      return this.createFailure(error);
    }
  }

  private sanitizeFragment(fragment: DocumentFragment): void {
    const blockedElements = new Set([
      'APPLET',
      'BASE',
      'EMBED',
      'FORM',
      'FRAME',
      'FRAMESET',
      'IFRAME',
      'LINK',
      'META',
      'OBJECT',
      'SCRIPT',
      'STYLE',
      'TEMPLATE',
      'SVG',
      'MATH',
    ]);
    const urlAttributes = new Set([
      'action',
      'background',
      'cite',
      'formaction',
      'href',
      'manifest',
      'poster',
      'src',
      'xlink:href',
    ]);
    const walker = fragment.ownerDocument.createTreeWalker(fragment, NodeFilter.SHOW_ELEMENT);
    const elements: Element[] = [];
    let current = walker.nextNode();
    while (current) {
      elements.push(current as Element);
      current = walker.nextNode();
    }

    for (const element of elements) {
      if (blockedElements.has(element.tagName) || element.tagName.includes('-')) {
        element.remove();
        continue;
      }

      for (const attribute of Array.from(element.attributes)) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value.trim().replace(/[\u0000-\u0020]+/g, '');

        if (
          name.startsWith('on') ||
          name === 'srcdoc' ||
          name === 'style' ||
          name === 'srcset' ||
          name === 'is' ||
          name === 'ping'
        ) {
          element.removeAttribute(attribute.name);
          continue;
        }

        if (urlAttributes.has(name)) {
          const allowed =
            name === 'href' || name === 'xlink:href'
              ? new Set(['http:', 'https:', 'mailto:', 'tel:'])
              : new Set(['http:', 'https:']);
          try {
            const base = fragment.ownerDocument.baseURI.startsWith('about:')
              ? 'https://sanitizer.invalid/'
              : fragment.ownerDocument.baseURI;
            const resolved = new URL(attribute.value, base);
            if (!allowed.has(resolved.protocol)) element.removeAttribute(attribute.name);
          } catch {
            element.removeAttribute(attribute.name);
          }
        }

        if (name === 'target' && attribute.value.toLowerCase() === '_blank') {
          element.setAttribute('rel', 'noopener noreferrer');
        }
      }
    }
  }

  private assertValidText(text: string): void {
    if (typeof text !== 'string' || text.length === 0) {
      throw new TypeError('Inserted text must be a non-empty string.');
    }
  }
}
