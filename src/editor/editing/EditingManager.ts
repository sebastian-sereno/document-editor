import type { CaretManager } from '../caret/CaretManager.js';
import type { DocumentPosition } from '../core/DocumentPosition.js';
import type { InsertionManager } from '../insertion/InsertionManager.js';
import type { OperationManager } from '../operations/OperationManager.js';
import type { OperationResult } from '../operations/OperationResult.js';
import { DeleteTextOperation } from '../operations/text/DeleteTextOperation.js';
import { ReplaceTextOperation } from '../operations/text/ReplaceTextOperation.js';
import type { SelectionManager } from '../selection/SelectionManager.js';

export class EditingManager {
  constructor(
    private readonly caret: CaretManager,
    private readonly selection: SelectionManager,
    private readonly insertion: InsertionManager,
    private readonly operations: OperationManager,
  ) {}

  deleteText(start: DocumentPosition, end: DocumentPosition): OperationResult {
    return this.operations.execute(new DeleteTextOperation(start, end));
  }

  replaceText(
    start: DocumentPosition,
    end: DocumentPosition,
    replacement: string,
  ): OperationResult {
    return this.operations.execute(new ReplaceTextOperation(start, end, replacement));
  }

  insertText(text: string): OperationResult {
    if (this.selection.hasSelection()) {
      return this.replaceSelection(text);
    }

    return this.insertion.insertText(text);
  }

  replaceSelection(text: string): OperationResult {
    const selection = this.selection.get();

    if (!selection) {
      return this.insertion.insertText(text);
    }

    const range = this.selection.getRange();

    if (!range) {
      throw new Error('Unable to resolve selection range.');
    }

    if (selection.anchor.node !== selection.focus.node) {
      throw new Error('Cross-node selection replacement is not supported yet.');
    }

    const start = {
      node: range.startContainer,
      offset: range.startOffset,
    };

    const end = {
      node: range.endContainer,
      offset: range.endOffset,
    };

    return this.operations.execute(new ReplaceTextOperation(start, end, text));
  }

  deleteSelection(): OperationResult | null {
    if (!this.selection.hasSelection()) {
      return null;
    }

    return this.replaceSelection('');
  }

  insertTextAtCursors(text: string): OperationResult | null {
    return this.insertion.insertTextAtCursors(text);
  }

  deleteBackward(): OperationResult | null {
    if (this.selection.hasSelection()) {
      return this.deleteSelection();
    }

    const position = this.caret.get();

    if (position.node.nodeType !== Node.TEXT_NODE) {
      return null;
    }

    if (position.offset === 0) {
      return null;
    }

    const start = {
      node: position.node,
      offset: position.offset - 1,
    };

    const result = this.operations.execute(new DeleteTextOperation(start, position));

    if (result.status === 'success') {
      this.caret.set(start);
    }

    return result;
  }

  deleteForward(): OperationResult | null {
    if (this.selection.hasSelection()) {
      return this.deleteSelection();
    }

    const position = this.caret.get();

    if (position.node.nodeType !== Node.TEXT_NODE) {
      return null;
    }

    const node = position.node as Text;

    if (position.offset >= node.length) {
      return null;
    }

    const end = {
      node,
      offset: position.offset + 1,
    };

    return this.operations.execute(new DeleteTextOperation(position, end));
  }
}
