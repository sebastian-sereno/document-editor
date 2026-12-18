import type { CaretManager } from '../caret/CaretManager.js';
import type { EditorDocument } from '../core/Document.js';
import type { DocumentPosition } from '../core/DocumentPosition.js';
import { createPosition } from '../core/DocumentPosition.js';
import type { InsertionManager } from '../insertion/InsertionManager.js';
import type { OperationManager } from '../operations/OperationManager.js';
import type { OperationResult } from '../operations/OperationResult.js';
import { DeleteRangeOperation } from '../operations/structural/DeleteRangeOperation.js';
import { ReplaceRangeOperation } from '../operations/structural/ReplaceRangeOperation.js';
import { DeleteTextOperation } from '../operations/text/DeleteTextOperation.js';
import type { SelectionManager } from '../selection/SelectionManager.js';

export class EditingManager {
  private failureSequence = 0;

  constructor(
    private readonly caret: CaretManager,
    private readonly selection: SelectionManager,
    private readonly insertion: InsertionManager,
    private readonly operations: OperationManager,
    private readonly document?: EditorDocument,
  ) {}

  deleteText(start: DocumentPosition, end: DocumentPosition): OperationResult {
    return this.executeSafely('delete-range', () => new DeleteRangeOperation(start, end));
  }

  replaceText(
    start: DocumentPosition,
    end: DocumentPosition,
    replacement: string,
  ): OperationResult {
    return this.executeSafely(
      'replace-range',
      () => new ReplaceRangeOperation(start, end, replacement),
    );
  }

  insertText(text: string): OperationResult {
    if (this.selection.hasSelection()) return this.replaceSelection(text);
    return this.insertion.insertText(text);
  }

  replaceSelection(text: string): OperationResult {
    try {
      if (!this.selection.hasSelection()) return this.insertion.insertText(text);

      const range = this.selection.getRange();
      if (!range) throw new Error('Unable to resolve selection range.');

      const start = createPosition(range.startContainer, range.startOffset);
      const end = createPosition(range.endContainer, range.endOffset);
      const result = this.operations.execute(new ReplaceRangeOperation(start, end, text));

      // A replacement consumes the active selection. Keeping a collapsed
      // selection here makes the next insertText() call replace that range
      // again instead of using the caret established by the replacement.
      if (result.status === 'success') this.selection.clear();

      return result;
    } catch (error) {
      return this.createFailure('replace-selection', error);
    }
  }

  deleteSelection(): OperationResult {
    if (!this.selection.hasSelection()) {
      return this.createFailure('delete-selection', new Error('No active selection to delete.'));
    }
    return this.replaceSelection('');
  }

  insertTextAtCursors(text: string): OperationResult {
    return this.insertion.insertTextAtCursors(text);
  }

  deleteBackward(): OperationResult {
    if (this.selection.hasSelection()) return this.deleteSelection();

    try {
      const position = this.caret.get();
      const previous = this.findAdjacentTextPosition(position, 'backward');
      if (!previous)
        return this.createFailure(
          'delete-backward',
          new Error('No character exists before the caret.'),
        );

      const end =
        position.node.nodeType === Node.TEXT_NODE
          ? position
          : createPosition(
              previous.node,
              this.nextCodePointOffset((previous.node as Text).data, previous.offset) ??
                previous.offset,
            );
      const operation =
        previous.node === end.node && previous.node.nodeType === Node.TEXT_NODE
          ? new DeleteTextOperation(previous, end)
          : new DeleteRangeOperation(previous, end);
      const result = this.operations.execute(operation);
      if (result.status === 'success') this.caret.set(previous);
      return result;
    } catch (error) {
      return this.createFailure('delete-backward', error);
    }
  }

  deleteForward(): OperationResult {
    if (this.selection.hasSelection()) return this.deleteSelection();

    try {
      const position = this.caret.get();
      const next = this.findAdjacentTextPosition(position, 'forward');
      if (!next)
        return this.createFailure(
          'delete-forward',
          new Error('No character exists after the caret.'),
        );
      const start =
        position.node.nodeType === Node.TEXT_NODE ? position : createPosition(next.node, 0);
      const operation =
        start.node === next.node && start.node.nodeType === Node.TEXT_NODE
          ? new DeleteTextOperation(start, next)
          : new DeleteRangeOperation(start, next);
      return this.operations.execute(operation);
    } catch (error) {
      return this.createFailure('delete-forward', error);
    }
  }

  private executeSafely(
    type: string,
    createOperation: () => DeleteRangeOperation | ReplaceRangeOperation,
  ): OperationResult {
    try {
      return this.operations.execute(createOperation());
    } catch (error) {
      return this.createFailure(type, error);
    }
  }

  private createFailure(type: string, error: unknown): OperationResult {
    const startedAt = Date.now();
    const id = `operation-failed-${startedAt.toString(16)}-${++this.failureSequence}`;
    return this.operations.createFailedResult(id, type, startedAt, error);
  }

  private findAdjacentTextPosition(
    position: DocumentPosition,
    direction: 'backward' | 'forward',
  ): DocumentPosition | null {
    const root = this.document?.getRoot();
    if (!root) {
      if (position.node.nodeType !== Node.TEXT_NODE) return null;
      const text = position.node as Text;
      if (direction === 'backward') {
        const start = this.previousCodePointOffset(text.data, position.offset);
        return start === null ? null : createPosition(text, start);
      }
      const end = this.nextCodePointOffset(text.data, position.offset);
      return end === null ? null : createPosition(text, end);
    }

    const ownerDocument = root.ownerDocument;
    if (!ownerDocument) return null;
    const walker = ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      nodes.push(current as Text);
      current = walker.nextNode();
    }

    const caretRange = ownerDocument.createRange();
    caretRange.setStart(position.node, position.offset);
    caretRange.collapse(true);

    if (direction === 'backward') {
      for (let index = nodes.length - 1; index >= 0; index--) {
        const node = nodes[index]!;
        const startRange = ownerDocument.createRange();
        startRange.setStart(node, 0);
        startRange.collapse(true);
        if (startRange.compareBoundaryPoints(Range.START_TO_START, caretRange) < 0) {
          const offset = node === position.node ? position.offset : node.length;
          const start = this.previousCodePointOffset(node.data, offset);
          if (start !== null) return createPosition(node, start);
        }
      }
      return null;
    }

    for (const node of nodes) {
      const endRange = ownerDocument.createRange();
      endRange.setStart(node, node.length);
      endRange.collapse(true);
      if (endRange.compareBoundaryPoints(Range.START_TO_START, caretRange) > 0) {
        const offset = node === position.node ? position.offset : 0;
        const end = this.nextCodePointOffset(node.data, offset);
        if (end !== null) return createPosition(node, end);
      }
    }

    return null;
  }

  private previousCodePointOffset(value: string, offset: number): number | null {
    if (offset <= 0) return null;
    const last = value.charCodeAt(offset - 1);
    if (last >= 0xdc00 && last <= 0xdfff && offset >= 2) {
      const first = value.charCodeAt(offset - 2);
      if (first >= 0xd800 && first <= 0xdbff) return offset - 2;
    }
    return offset - 1;
  }

  private nextCodePointOffset(value: string, offset: number): number | null {
    if (offset >= value.length) return null;
    const first = value.charCodeAt(offset);
    if (first >= 0xd800 && first <= 0xdbff && offset + 1 < value.length) {
      const second = value.charCodeAt(offset + 1);
      if (second >= 0xdc00 && second <= 0xdfff) return offset + 2;
    }
    return offset + 1;
  }
}
