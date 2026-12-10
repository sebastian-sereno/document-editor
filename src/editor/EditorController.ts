import type { CaretManager } from './caret/CaretManager.js';
import type { EditorDocument } from './core/Document.js';
import type { CursorManager } from './cursors/CursorManager.js';
import type { InsertionManager } from './insertion/InsertionManager.js';
import type { SelectionManager } from './selection/SelectionManager.js';
import type { HistoryManager } from './transactions/HistoryManager.js';
import type { TransactionManager } from './transactions/TransactionManager.js';

export interface EditorControllerDependencies {
  document: EditorDocument;
  caret: CaretManager;
  cursors: CursorManager;
  selection: SelectionManager;
  insertion: InsertionManager;
  transactions: TransactionManager;
  history: HistoryManager;
}

export class EditorController {
  constructor(private readonly dependencies: EditorControllerDependencies) {}

  getDocument(): EditorDocument {
    return this.dependencies.document;
  }

  getSelection() {
    return this.dependencies.selection.get();
  }

  getCaret() {
    return this.dependencies.caret.get();
  }

  insertText(text: string) {
    return this.dependencies.insertion.insertText(text);
  }

  undo(): void {
    this.dependencies.history.undo();
  }

  redo(): void {
    this.dependencies.history.redo();
  }

  beginTransaction(): void {
    this.dependencies.transactions.begin();
  }

  commitTransaction(): void {
    this.dependencies.transactions.commit();
  }

  rollbackTransaction(): void {
    this.dependencies.transactions.rollback();
  }
}
