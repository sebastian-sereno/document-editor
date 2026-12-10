import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CaretManager } from '../../../src/editor/caret/CaretManager.js';
import { EditorDocument } from '../../../src/editor/core/Document.js';
import { createPosition } from '../../../src/editor/core/DocumentPosition.js';
import { CursorManager } from '../../../src/editor/cursors/CursorManager.js';
import type { Operation, OperationModification } from '../../../src/editor/operations/Operation.js';

import { OperationManager } from '../../../src/editor/operations/OperationManager.js';
import { SelectionManager } from '../../../src/editor/selection/SelectionManager.js';
import type { EditorStateContext } from '../../../src/editor/transactions/EditorStateSnapshot.js';
import { HistoryManager } from '../../../src/editor/transactions/HistoryManager.js';
import { TransactionManager } from '../../../src/editor/transactions/TransactionManager.js';

function createTestEnvironment() {
  const root = document.createElement('div');
  const text = document.createTextNode('Hello World');

  root.appendChild(text);
  document.body.appendChild(root);

  const editorDocument = new EditorDocument(root);

  const caret = new CaretManager(editorDocument);
  const cursors = new CursorManager(editorDocument);
  const selection = new SelectionManager(editorDocument);

  const context: EditorStateContext = {
    caret,
    cursors,
    document: editorDocument,
    selection,
  };

  const history = new HistoryManager(context);
  const transactions = new TransactionManager(context, history);

  const operations = new OperationManager(editorDocument, transactions, {
    caret,
    cursors,
    selection,
  });

  return {
    caret,
    cursors,
    dispose() {
      root.remove();
    },
    editorDocument,
    history,
    operations,
    root,
    selection,
    text,
    transactions,
  };
}

function createOperation(
  modifications: readonly OperationModification[],
  overrides: Partial<Operation> = {},
): Operation {
  return {
    getModifications: () => modifications,
    type: 'test-operation',
    ...overrides,
  };
}

function createModification(
  text: Text,
  start: number,
  end: number,
  execute: () => void,
  mapPosition?: OperationModification['mapPosition'],
): OperationModification {
  return {
    execute,
    from: createPosition(text, start),
    to: createPosition(text, end),
    ...(mapPosition ? { mapPosition } : {}),
  };
}

function createFixture() {
  const root = document.createElement('div');

  root.innerHTML = '<p>abcdef</p>';

  const documentModel = new EditorDocument(root);
  const caret = new CaretManager(documentModel);
  const cursors = new CursorManager(documentModel);

  const context = { caret, cursors, document: documentModel };

  const history = new HistoryManager(context);
  const transactions = new TransactionManager(context, history);
  const operations = new OperationManager(documentModel, transactions);

  return { caret, context, cursors, documentModel, history, operations, root, transactions };
}

function getTextNode(root: HTMLElement): Text {
  return root.querySelector('p')!.firstChild as Text;
}

describe('OperationManager', () => {
  it('executes a valid operation', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    const operation: Operation = {
      getModifications() {
        return [
          {
            execute() {
              text.insertData(2, 'X');
            },
            from: createPosition(text, 2),
            to: createPosition(text, 2),
          },
        ];
      },
      type: 'test-insertion',
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('success');
    expect(result.modificationsExecuted).toBe(1);
    expect(editor.root.textContent).toBe('abXcdef');
    expect(editor.history.getUndoCount()).toBe(1);
  });

  it('sorts modifications in descending document order', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    const executionOrder: number[] = [];

    const operation: Operation = {
      getModifications() {
        return [
          {
            execute() {
              executionOrder.push(1);
              text.deleteData(1, 1);
            },
            from: createPosition(text, 1),
            to: createPosition(text, 2),
          },
          {
            execute() {
              executionOrder.push(4);
              text.deleteData(4, 1);
            },
            from: createPosition(text, 4),
            to: createPosition(text, 5),
          },
        ];
      },
      type: 'descending-test',
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('success');
    expect(executionOrder).toEqual([4, 1]);
    expect(editor.root.textContent).toBe('acdf');
  });

  it('rejects overlapping modifications before execution', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    const execute = vi.fn();

    const operation: Operation = {
      getModifications() {
        return [
          {
            execute,
            from: createPosition(text, 1),
            to: createPosition(text, 4),
          },
          {
            execute,
            from: createPosition(text, 3),
            to: createPosition(text, 5),
          },
        ];
      },
      type: 'overlap-test',
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('failed');
    expect(result.error?.message).toContain('Overlapping');
    expect(execute).not.toHaveBeenCalled();
    expect(editor.root.textContent).toBe('abcdef');
  });

  it('rejects duplicate insertions at the same position', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    const execute = vi.fn();

    const operation: Operation = {
      getModifications() {
        const position = createPosition(text, 2);

        return [
          {
            execute,
            from: position,
            to: position,
          },
          {
            execute,
            from: position,
            to: position,
          },
        ];
      },
      type: 'duplicate-insertion',
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('failed');
    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects invalid operations', () => {
    const editor = createFixture();

    const result = editor.operations.execute({
      getModifications: () => [],
      type: '',
    });

    expect(result.status).toBe('failed');
    expect(result.error).toBeDefined();
    expect(editor.history.getUndoCount()).toBe(0);
  });

  it('rolls back modifications when execution fails', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    const operation: Operation = {
      getModifications() {
        return [
          {
            execute() {
              text.insertData(1, 'X');

              throw new Error('Execution failed.');
            },
            from: createPosition(text, 1),
            to: createPosition(text, 1),
          },
        ];
      },
      type: 'failure-test',
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('rolled-back');
    expect(result.error?.message).toBe('Execution failed.');
    expect(editor.root.textContent).toBe('abcdef');
    expect(editor.history.getUndoCount()).toBe(0);
    expect(editor.transactions.hasActiveTransaction()).toBe(false);
  });

  it('rolls back when beforeExecute fails', () => {
    const editor = createFixture();

    const operation: Operation = {
      beforeExecute() {
        throw new Error('Before hook failed.');
      },

      getModifications: () => [],
      type: 'before-failure',
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('rolled-back');
    expect(editor.history.getUndoCount()).toBe(0);
  });

  it('rolls back when afterExecute fails', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    const operation: Operation = {
      afterExecute() {
        throw new Error('After hook failed.');
      },

      getModifications() {
        return [
          {
            execute() {
              text.insertData(1, 'X');
            },
            from: createPosition(text, 1),
            to: createPosition(text, 1),
          },
        ];
      },
      type: 'after-failure',
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('rolled-back');
    expect(editor.root.textContent).toBe('abcdef');
    expect(editor.history.getUndoCount()).toBe(0);
  });

  it('rolls back when result validation fails', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    const operation: Operation = {
      getModifications() {
        return [
          {
            execute() {
              text.insertData(1, 'X');
            },
            from: createPosition(text, 1),
            to: createPosition(text, 1),
          },
        ];
      },
      type: 'result-failure',

      validateResult: () => false,
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('rolled-back');
    expect(editor.root.textContent).toBe('abcdef');
  });

  it('joins an existing transaction', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    editor.transactions.begin();

    const operation: Operation = {
      getModifications() {
        return [
          {
            execute() {
              text.insertData(1, 'X');
            },
            from: createPosition(text, 1),
            to: createPosition(text, 1),
          },
        ];
      },
      type: 'nested-operation',
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('success');
    expect(editor.transactions.getDepth()).toBe(1);
    expect(editor.history.getUndoCount()).toBe(0);

    editor.transactions.commit();

    expect(editor.history.getUndoCount()).toBe(1);
  });

  it('aborts the outer transaction when a nested operation fails', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    editor.transactions.begin();

    text.insertData(1, 'X');

    const operation: Operation = {
      getModifications() {
        return [
          {
            execute() {
              throw new Error('Nested failure.');
            },
            from: createPosition(text, 2),
            to: createPosition(text, 2),
          },
        ];
      },
      type: 'nested-failure',
    };

    const result = editor.operations.execute(operation);

    expect(result.status).toBe('rolled-back');
    expect(editor.root.textContent).toBe('abcdef');
    expect(editor.transactions.hasActiveTransaction()).toBe(false);
  });

  it('creates one history entry for a successful operation', () => {
    const editor = createFixture();

    const text = getTextNode(editor.root);

    const operation: Operation = {
      getModifications() {
        return [
          {
            execute() {
              text.insertData(1, 'X');
            },
            from: createPosition(text, 1),
            to: createPosition(text, 1),
          },
        ];
      },
      type: 'history-test',
    };

    editor.operations.execute(operation);

    expect(editor.history.getUndoCount()).toBe(1);

    expect(editor.history.undo()).toBe(true);
    expect(editor.root.textContent).toBe('abcdef');

    expect(editor.history.redo()).toBe(true);
    expect(editor.root.textContent).toBe('aXbcdef');
  });
});

describe('OperationManager - failure handling', () => {
  let env: ReturnType<typeof createTestEnvironment>;

  beforeEach(() => {
    env = createTestEnvironment();
  });

  it('reports failed when operation validation fails', () => {
    const operation = createOperation([], {
      validate: () => false,
    });

    const result = env.operations.execute(operation);

    expect(result.status).toBe('failed');
    expect(result.modificationsExecuted).toBe(0);
    expect(env.transactions.hasActiveTransaction()).toBe(false);
    expect(env.history.canUndo()).toBe(false);
  });

  it('reports rolled-back when a modification throws', () => {
    const modification = createModification(env.text, 0, 0, () => {
      env.text.data = 'Changed';
      throw new Error('Modification failed');
    });

    const result = env.operations.execute(createOperation([modification]));

    expect(result.status).toBe('rolled-back');
    expect(result.error).toBeInstanceOf(Error);

    expect(env.root.textContent).toBe('Hello World');
    expect(env.transactions.hasActiveTransaction()).toBe(false);
  });

  it('reports rolled-back when afterExecute throws', () => {
    const modification = createModification(env.text, 0, 0, () => {
      env.text.insertData(0, 'Changed ');
    });

    const result = env.operations.execute(
      createOperation([modification], {
        afterExecute: () => {
          throw new Error('After hook failed');
        },
      }),
    );

    expect(result.status).toBe('rolled-back');
    expect(env.root.textContent).toBe('Hello World');
  });

  it('reports rolled-back when result validation fails', () => {
    const modification = createModification(env.text, 0, 0, () => {
      env.text.insertData(0, 'Changed ');
    });

    const result = env.operations.execute(
      createOperation([modification], {
        validateResult: () => false,
      }),
    );

    expect(result.status).toBe('rolled-back');
    expect(env.root.textContent).toBe('Hello World');
  });
});

describe('OperationManager - position reconciliation', () => {
  let env: ReturnType<typeof createTestEnvironment>;

  beforeEach(() => {
    env = createTestEnvironment();
  });

  it('reconciles the caret after text insertion', () => {
    env.caret.set(createPosition(env.text, 8));

    const modification = createModification(
      env.text,
      5,
      5,
      () => env.text.insertData(5, 'Beautiful '),
      (position) => {
        if (position.node !== env.text) return position;

        return createPosition(
          env.text,
          position.offset > 5 ? position.offset + 10 : position.offset,
        );
      },
    );

    const result = env.operations.execute(createOperation([modification]));

    expect(result.status).toBe('success');
    expect(env.caret.get()?.node).toBe(env.text);
    expect(env.caret.get()?.offset).toBe(18);
  });

  it('reconciles active cursors and preserves their IDs', () => {
    const cursorId = env.cursors.add(createPosition(env.text, 8));

    const modification = createModification(
      env.text,
      5,
      5,
      () => env.text.insertData(5, 'Beautiful '),
      (position) => {
        if (position.node !== env.text) return position;

        return createPosition(
          env.text,
          position.offset > 5 ? position.offset + 10 : position.offset,
        );
      },
    );

    const result = env.operations.execute(createOperation([modification]));

    expect(result.status).toBe('success');

    const cursors = env.cursors.getAll();

    expect(cursors).toHaveLength(1);
    expect(cursors[0]?.id).toBe(cursorId);
    expect(cursors[0]?.position.offset).toBe(18);
  });

  it('reconciles saved cursor snapshots', () => {
    env.cursors.add(createPosition(env.text, 8));
    env.cursors.save('before-insertion');

    const modification = createModification(
      env.text,
      5,
      5,
      () => env.text.insertData(5, 'Beautiful '),
      (position) => {
        if (position.node !== env.text) return position;

        return createPosition(
          env.text,
          position.offset > 5 ? position.offset + 10 : position.offset,
        );
      },
    );

    const result = env.operations.execute(createOperation([modification]));

    expect(result.status).toBe('success');

    env.cursors.clear();
    env.cursors.restore('before-insertion');

    const restored = env.cursors.getAll();

    expect(restored).toHaveLength(1);
    expect(restored[0]?.position.offset).toBe(18);
  });

  it('rolls back if position mapping throws', () => {
    env.caret.set(createPosition(env.text, 8));

    const modification = createModification(
      env.text,
      5,
      5,
      () => env.text.insertData(5, 'Beautiful '),
      () => {
        throw new Error('Mapping failed');
      },
    );

    const result = env.operations.execute(createOperation([modification]));

    expect(result.status).toBe('rolled-back');
    expect(env.root.textContent).toBe('Hello World');

    // Snapshot restoration replaces DOM nodes.
    expect(env.caret.get()?.node).toBe(env.text);
    expect(env.caret.get()?.offset).toBe(8);
  });
});

describe('OperationManager - nested transactions', () => {
  let env: ReturnType<typeof createTestEnvironment>;

  beforeEach(() => {
    env = createTestEnvironment();
  });

  it('joins an existing transaction', () => {
    env.transactions.begin();

    const modification = createModification(env.text, 0, 0, () =>
      env.text.insertData(0, 'Nested '),
    );

    const result = env.operations.execute(createOperation([modification]));

    expect(result.status).toBe('success');
    expect(env.transactions.hasActiveTransaction()).toBe(true);
    expect(env.transactions.getDepth()).toBe(1);

    // The outer transaction owns the final history entry.
    expect(env.history.canUndo()).toBe(false);

    env.transactions.commit();

    expect(env.history.canUndo()).toBe(true);
    expect(env.root.textContent).toBe('Nested Hello World');
  });

  it('aborts the entire outer transaction after nested failure', () => {
    env.transactions.begin();

    env.text.insertData(0, 'Outer ');

    const modification = createModification(env.text, 0, 0, () => {
      throw new Error('Nested operation failed');
    });

    const result = env.operations.execute(createOperation([modification]));

    expect(result.status).toBe('rolled-back');
    expect(env.transactions.hasActiveTransaction()).toBe(false);
    expect(env.root.textContent).toBe('Hello World');
  });

  it('rejects nested execution when disabled', () => {
    const operations = new OperationManager(env.editorDocument, env.transactions, {
      allowNestedTransactions: false,
      caret: env.caret,
      cursors: env.cursors,
    });

    env.transactions.begin();

    const modification = createModification(env.text, 0, 0, () =>
      env.text.insertData(0, 'Nested '),
    );

    const result = operations.execute(createOperation([modification]));

    expect(result.status).toBe('failed');

    // The manager rejected the nested operation without
    // aborting the transaction owned by its caller.
    expect(env.transactions.hasActiveTransaction()).toBe(true);
    expect(env.transactions.getDepth()).toBe(1);

    env.transactions.rollback();

    expect(env.root.textContent).toBe('Hello World');
  });
});

describe('OperationManager - modification boundaries', () => {
  let env: ReturnType<typeof createTestEnvironment>;

  beforeEach(() => {
    env = createTestEnvironment();
  });

  it('executes modifications in descending order', () => {
    const executionOrder: number[] = [];

    const modifications = [
      createModification(env.text, 0, 1, () => {
        executionOrder.push(0);
      }),
      createModification(env.text, 5, 6, () => {
        executionOrder.push(5);
      }),
      createModification(env.text, 9, 10, () => {
        executionOrder.push(9);
      }),
    ];

    const result = env.operations.execute(createOperation(modifications));

    expect(result.status).toBe('success');
    expect(executionOrder).toEqual([9, 5, 0]);
  });

  it('allows adjacent replacements', () => {
    const modifications = [
      createModification(env.text, 0, 5, () => env.text.replaceData(0, 5, 'Hi')),
      createModification(env.text, 5, 11, () => env.text.replaceData(5, 6, 'There')),
    ];

    const result = env.operations.execute(createOperation(modifications));

    expect(result.status).toBe('success');
    expect(env.root.textContent).toBe('HiThere');
  });

  it('rejects duplicate zero-width insertions', () => {
    const modifications = [
      createModification(env.text, 3, 3, () => env.text.insertData(3, 'A')),
      createModification(env.text, 3, 3, () => env.text.insertData(3, 'B')),
    ];

    const result = env.operations.execute(createOperation(modifications));

    expect(result.status).toBe('failed');
    expect(env.root.textContent).toBe('Hello World');
  });

  it('rejects an insertion strictly inside a replacement', () => {
    const modifications = [
      createModification(env.text, 1, 6, () => env.text.replaceData(1, 5, 'A')),
      createModification(env.text, 3, 3, () => env.text.insertData(3, 'B')),
    ];

    const result = env.operations.execute(createOperation(modifications));

    expect(result.status).toBe('failed');
    expect(env.root.textContent).toBe('Hello World');
  });

  it('allows insertion at a replacement boundary', () => {
    const modifications = [
      createModification(env.text, 0, 5, () => env.text.replaceData(0, 5, 'Hi')),
      createModification(env.text, 5, 5, () => env.text.insertData(5, '!')),
    ];

    const result = env.operations.execute(createOperation(modifications));

    expect(result.status).toBe('success');
  });

  it('rejects reversed modification ranges', () => {
    const modification: OperationModification = {
      execute: vi.fn(),
      from: createPosition(env.text, 8),
      to: createPosition(env.text, 2),
    };

    const result = env.operations.execute(createOperation([modification]));

    expect(result.status).toBe('failed');
    expect(modification.execute).not.toHaveBeenCalled();
  });
});
