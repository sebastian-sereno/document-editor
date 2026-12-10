import type { EditorStateContext, EditorStateSnapshot } from './EditorStateSnapshot.js';

import { restoreEditorState } from './EditorStateSnapshot.js';

interface HistoryEntry {
  readonly before: EditorStateSnapshot;
  readonly after: EditorStateSnapshot;
}

export class HistoryManager {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private transactionGuard: () => boolean = () => false;

  constructor(
    private readonly context: EditorStateContext,
    private readonly limit = 100,
  ) {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new RangeError('History limit must be a positive safe integer.');
    }
  }

  record(before: EditorStateSnapshot, after: EditorStateSnapshot): void {
    if (!before || typeof before !== 'object') {
      throw new TypeError('Invalid previous editor state snapshot.');
    } else if (!after || typeof after !== 'object') {
      throw new TypeError('Invalid next editor state snapshot.');
    }

    const nextUndoStack = [...this.undoStack, { after, before }];

    if (nextUndoStack.length > this.limit) {
      nextUndoStack.shift();
    }

    // Commit both stack changes together.
    this.undoStack = nextUndoStack;
    this.redoStack = [];
  }

  undo(): boolean {
    this.assertNoActiveTransaction();

    const entry = this.undoStack[this.undoStack.length - 1];
    if (!entry) return false;

    // Do not modify history until restoration succeeds.
    restoreEditorState(this.context, entry.before);

    this.undoStack.pop();
    this.redoStack.push(entry);

    return true;
  }

  redo(): boolean {
    this.assertNoActiveTransaction();

    const entry = this.redoStack[this.redoStack.length - 1];
    if (!entry) return false;

    // Do not modify history until restoration succeeds.
    restoreEditorState(this.context, entry.after);

    this.redoStack.pop();
    this.undoStack.push(entry);

    return true;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.assertNoActiveTransaction();

    this.undoStack = [];
    this.redoStack = [];
  }

  getLimit(): number {
    return this.limit;
  }

  getUndoCount(): number {
    return this.undoStack.length;
  }

  getRedoCount(): number {
    return this.redoStack.length;
  }

  setTransactionGuard(guard: () => boolean): void {
    if (typeof guard !== 'function') {
      throw new TypeError('Transaction guard must be a function.');
    }

    this.transactionGuard = guard;
  }

  private assertNoActiveTransaction(): void {
    if (this.transactionGuard()) {
      throw new Error('Cannot navigate history during an active transaction.');
    }
  }
}
