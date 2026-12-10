import { beforeEach, describe, expect, it } from 'vitest';
import { CaretManager } from '../../../src/editor/caret/CaretManager.js';
import { EditorDocument } from '../../../src/editor/core/Document.js';
import { createPosition } from '../../../src/editor/core/DocumentPosition.js';
import { CursorManager } from '../../../src/editor/cursors/CursorManager.js';
import type { Operation, OperationModification } from '../../../src/editor/operations/Operation.js';

import { OperationManager } from '../../../src/editor/operations/OperationManager.js';
import { SelectionManager } from '../../../src/editor/selection/SelectionManager.js';

import { HistoryManager } from '../../../src/editor/transactions/HistoryManager.js';
import { TransactionManager } from '../../../src/editor/transactions/TransactionManager.js';

describe('OperationManager reconciliation', () => {
  let root: HTMLElement;
  let text: Text;

  let editorDocument: EditorDocument;
  let caret: CaretManager;
  let cursors: CursorManager;
  let selection: SelectionManager;

  let history: HistoryManager;
  let transactions: TransactionManager;
  let operations: OperationManager;

  beforeEach(() => {
    root = document.createElement('div');
    text = document.createTextNode('Hello World');
    root.appendChild(text);

    editorDocument = new EditorDocument(root);

    caret = new CaretManager(editorDocument);
    cursors = new CursorManager(editorDocument);
    selection = new SelectionManager(editorDocument);

    history = new HistoryManager({
      caret,
      cursors,
      document: editorDocument,
      selection,
    });

    transactions = new TransactionManager(
      {
        caret,
        cursors,
        document: editorDocument,
        selection,
      },
      history,
    );

    operations = new OperationManager(editorDocument, transactions, {
      caret,
      cursors,
      selection,
    });
  });

  function createInsertOperation(offset: number, value: string): Operation {
    const position = createPosition(text, offset);

    const modification: OperationModification = {
      execute() {
        text.insertData(offset, value);
      },
      from: position,

      mapPosition(current) {
        if (current.node !== text) {
          return current;
        }

        return createPosition(
          text,
          current.offset > offset ? current.offset + value.length : current.offset,
        );
      },
      to: position,
    };

    return {
      getModifications() {
        return [modification];
      },
      type: 'test-insert',
    };
  }

  it('reconciles the caret after insertion', () => {
    caret.set(createPosition(text, 8));

    const result = operations.execute(createInsertOperation(2, 'ABC'));

    expect(result.status).toBe('success');
    expect(text.textContent).toBe('HeABCl lo World'.replace(' ', ''));

    expect(caret.get()).toEqual({
      node: text,
      offset: 11,
    });
  });

  it('reconciles saved caret positions', () => {
    caret.set(createPosition(text, 5));
    caret.save('saved');

    const result = operations.execute(createInsertOperation(2, 'ABC'));

    expect(result.status).toBe('success');

    caret.restore('saved');

    expect(caret.get()).toEqual({
      node: text,
      offset: 8,
    });
  });

  it('reconciles active cursors and preserves their IDs', () => {
    const cursorId = cursors.add(createPosition(text, 7));

    const result = operations.execute(createInsertOperation(2, 'ABC'));

    expect(result.status).toBe('success');

    const restored = cursors.getAll();

    expect(restored).toHaveLength(1);
    expect(restored[0]!.id).toBe(cursorId);
    expect(restored[0]!.position.offset).toBe(10);
  });

  it('reconciles saved cursor snapshots', () => {
    cursors.add(createPosition(text, 7));
    cursors.save('saved');

    const result = operations.execute(createInsertOperation(2, 'ABC'));

    expect(result.status).toBe('success');

    cursors.clear();
    cursors.restore('saved');

    expect(cursors.getAll()[0]!.position.offset).toBe(10);
  });

  it('reconciles selection anchor and focus', () => {
    selection.set(createPosition(text, 4), createPosition(text, 9));

    const result = operations.execute(createInsertOperation(2, 'ABC'));

    expect(result.status).toBe('success');

    const restored = selection.get();

    expect(restored?.anchor.offset).toBe(7);
    expect(restored?.focus.offset).toBe(12);
  });

  it('rolls back when position reconciliation fails', () => {
    const originalText = text.textContent;

    caret.set(createPosition(text, 8));

    const invalidPosition = createPosition(document.createTextNode('outside'), 0);

    const operation: Operation = {
      getModifications() {
        return [
          {
            execute() {
              text.insertData(2, 'ABC');
            },
            from: createPosition(text, 2),

            mapPosition() {
              return invalidPosition;
            },
            to: createPosition(text, 2),
          },
        ];
      },
      type: 'invalid-mapping',
    };

    const result = operations.execute(operation);

    expect(result.status).toBe('rolled-back');
    expect(result.error).toBeInstanceOf(Error);

    expect(root.textContent).toBe(originalText);

    // Rollback restores positions against the restored DOM.
    expect(caret.get()?.offset).toBe(8);
    expect(caret.get()?.node).toBe(text);
  });

  it('reports validation failures as failed without opening a transaction', () => {
    const operation: Operation = {
      getModifications() {
        return [];
      },
      type: 'invalid-operation',

      validate() {
        return false;
      },
    };

    const result = operations.execute(operation);

    expect(result.status).toBe('failed');
    expect(transactions.hasActiveTransaction()).toBe(false);
    expect(history.getUndoCount()).toBe(0);
  });

  it('records successful operations for undo and redo', () => {
    const originalText = root.textContent;

    const result = operations.execute(createInsertOperation(2, 'ABC'));

    expect(result.status).toBe('success');
    expect(history.canUndo()).toBe(true);

    expect(history.undo()).toBe(true);
    expect(root.textContent).toBe(originalText);

    expect(history.redo()).toBe(true);
    expect(root.textContent).toBe('HeABCl lo World'.replace(' ', ''));
  });
});
