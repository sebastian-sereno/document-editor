import { CaretManager } from './caret/CaretManager.js';
import { EditorDocument } from './core/Document.js';
import type { DocumentPosition } from './core/DocumentPosition.js';
import { CursorManager } from './cursors/CursorManager.js';
import { EditingManager } from './editing/EditingManager.js';
import { type HTMLInsertionOptions, InsertionManager } from './insertion/InsertionManager.js';
import { OperationManager } from './operations/OperationManager.js';
import type { OperationResult } from './operations/OperationResult.js';
import type { NodeInsertionOptions } from './operations/structural/InsertNodeOperation.js';
import { SelectionManager } from './selection/SelectionManager.js';
import type { EditorStateContext } from './transactions/EditorStateSnapshot.js';
import { HistoryManager } from './transactions/HistoryManager.js';
import { TransactionManager } from './transactions/TransactionManager.js';

export interface EditorOptions {
  readonly root: HTMLElement;
}

export class Editor implements EditorStateContext {
  readonly document: EditorDocument;

  readonly caret: CaretManager;
  readonly cursors: CursorManager;
  readonly selection: SelectionManager;

  readonly editing: EditingManager;
  readonly operations: OperationManager;
  readonly insertion: InsertionManager;

  readonly history: HistoryManager;
  readonly transactions: TransactionManager;

  private destroyed = false;

  constructor(options: EditorOptions) {
    if (!options?.root) {
      throw new TypeError('Editor root is required.');
    }

    this.document = new EditorDocument(options.root);
    this.caret = new CaretManager(this.document);
    this.cursors = new CursorManager(this.document);
    this.selection = new SelectionManager(this.document);

    this.history = new HistoryManager(this);
    this.transactions = new TransactionManager(this, this.history);

    this.operations = new OperationManager(this.document, this.transactions, {
      caret: this.caret,
      cursors: this.cursors,
      selection: this.selection,
    });

    this.insertion = new InsertionManager(this.operations, this.caret, this.cursors);
    this.editing = new EditingManager(
      this.caret,
      this.selection,
      this.insertion,
      this.operations,
      this.document,
    );
  }

  insertText(text: string) {
    this.assertNotDestroyed();
    return this.editing.insertText(text);
  }

  insertTextAt(position: DocumentPosition, text: string): OperationResult {
    this.assertNotDestroyed();
    return this.insertion.insertTextAt(position, text);
  }

  insertTextAtCursors(text: string): OperationResult {
    this.assertNotDestroyed();
    return this.editing.insertTextAtCursors(text);
  }

  deleteText(start: DocumentPosition, end: DocumentPosition): OperationResult {
    this.assertNotDestroyed();
    return this.editing.deleteText(start, end);
  }

  replaceText(
    start: DocumentPosition,
    end: DocumentPosition,
    replacement: string,
  ): OperationResult {
    this.assertNotDestroyed();
    return this.editing.replaceText(start, end, replacement);
  }

  insertNode(node: Node, options: NodeInsertionOptions = {}): OperationResult {
    this.assertNotDestroyed();
    return this.insertion.insertNode(node, options);
  }

  insertNodeAt(
    position: DocumentPosition,
    node: Node,
    options: NodeInsertionOptions = {},
  ): OperationResult {
    this.assertNotDestroyed();
    return this.insertion.insertNodeAt(position, node, options);
  }

  insertHTML(html: string, options: HTMLInsertionOptions = {}): OperationResult {
    this.assertNotDestroyed();
    return this.insertion.insertHTML(html, options);
  }

  insertHTMLAt(
    position: DocumentPosition,
    html: string,
    options: HTMLInsertionOptions = {},
  ): OperationResult {
    this.assertNotDestroyed();
    return this.insertion.insertHTMLAt(position, html, options);
  }

  deleteRange(start: DocumentPosition, end: DocumentPosition): OperationResult {
    this.assertNotDestroyed();
    return this.editing.deleteText(start, end);
  }

  replaceRange(
    start: DocumentPosition,
    end: DocumentPosition,
    replacement: string,
  ): OperationResult {
    this.assertNotDestroyed();
    return this.editing.replaceText(start, end, replacement);
  }

  deleteSelection(): OperationResult {
    this.assertNotDestroyed();
    return this.editing.deleteSelection();
  }

  deleteBackward(): OperationResult {
    this.assertNotDestroyed();
    return this.editing.deleteBackward();
  }

  deleteForward(): OperationResult {
    this.assertNotDestroyed();
    return this.editing.deleteForward();
  }

  beginTransaction(): void {
    this.assertNotDestroyed();
    this.transactions.begin();
  }

  commitTransaction(): void {
    this.assertNotDestroyed();
    this.transactions.commit();
  }

  rollbackTransaction(): void {
    this.assertNotDestroyed();
    this.transactions.rollback();
  }

  undo(): boolean {
    this.assertNotDestroyed();
    return this.history.undo();
  }

  redo(): boolean {
    this.assertNotDestroyed();
    return this.history.redo();
  }

  canUndo(): boolean {
    this.assertNotDestroyed();
    return this.history.canUndo();
  }

  canRedo(): boolean {
    this.assertNotDestroyed();
    return this.history.canRedo();
  }

  destroy(): void {
    if (this.destroyed) return;

    // Restore the original state if a transaction is unfinished.
    if (this.transactions.hasActiveTransaction()) {
      this.transactions.rollback();
    }

    this.caret.clear();
    this.cursors.clear();
    this.cursors.clearSaved();
    this.selection.clear();

    this.history.clear();

    this.destroyed = true;
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  private assertNotDestroyed(): void {
    if (this.destroyed) {
      throw new Error('Editor has been destroyed.');
    }
  }
}
