import { describe, expect, it, vi } from 'vitest';
import { CaretManager } from '../../../src/editor/caret/CaretManager.js';
import { EditorDocument } from '../../../src/editor/core/Document.js';
import { createPosition } from '../../../src/editor/core/DocumentPosition.js';
import { CursorManager } from '../../../src/editor/cursors/CursorManager.js';
import * as StateSnapshot from '../../../src/editor/transactions/EditorStateSnapshot.js';
import {
  captureEditorState,
  type EditorStateContext,
  type EditorStateSnapshot,
} from '../../../src/editor/transactions/EditorStateSnapshot.js';
import { HistoryManager } from '../../../src/editor/transactions/HistoryManager.js';
import { TransactionManager } from '../../../src/editor/transactions/TransactionManager.js';

function createSnapshot(value: string): EditorStateSnapshot {
  return {
    caret: null,
    cursors: [],
    document: {
      children: [document.createTextNode(value)],
    },
  };
}

function createFixture(limit = 100, includeSelection = false) {
  const root = document.createElement('div');
  root.innerHTML = '<p>Original</p>';

  const documentModel = new EditorDocument(root);
  const caret = new CaretManager(documentModel);
  const cursors = new CursorManager(documentModel);

  const context: EditorStateContext = {
    caret,
    cursors,
    document: documentModel,
  };

  const history = new HistoryManager(context, limit);
  const transactions = new TransactionManager(context, history);

  const paragraph = root.firstChild as HTMLElement;
  const text = paragraph.firstChild as Text;

  caret.set(createPosition(text, 2));

  if (includeSelection) {
    // Selection tests use a separate fixture because SelectionManager
    // may have additional initialization requirements.
  }

  return {
    caret,
    context,
    cursors,
    document: documentModel,
    history,
    paragraph,
    root,
    text,
    transactions,
  };
}

function setCaretToDocumentStart(root: HTMLElement, caret: CaretManager): void {
  const paragraph = root.querySelector('p');

  if (!paragraph) {
    throw new Error('Expected paragraph in document root.');
  }

  const text = paragraph.firstChild;

  if (!text || text.nodeType !== Node.TEXT_NODE) {
    throw new Error('Expected paragraph text node.');
  }

  caret.set(createPosition(text, 0));
}

describe('HistoryManager', () => {
  function createContext() {
    const root = document.createElement('div');
    root.textContent = 'Initial';

    const text = root.firstChild as Text;

    const context = {
      caret: {
        clear: vi.fn(),
        get: () => ({ node: text, offset: 0 }),
        getSavedPositions: () => [],
        restoreSavedPositions: vi.fn(),
        set: vi.fn(),
      },
      cursors: {
        getAll: () => [],
        getSavedSnapshots: () => [],
        restoreAll: vi.fn(),
        restoreSavedSnapshots: vi.fn(),
      },
      document: {
        getRoot: () => root,
        validatePosition: (position: { node: Node; offset: number }) =>
          root.contains(position.node) &&
          position.offset >= 0 &&
          position.offset <=
            (position.node.nodeType === Node.TEXT_NODE
              ? (position.node.nodeValue?.length ?? 0)
              : position.node.childNodes.length),
      },
    } as unknown as EditorStateContext;

    return { context, root };
  }

  it('starts with empty history', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.getUndoCount()).toBe(0);
    expect(history.getRedoCount()).toBe(0);
  });

  it('records an entry and clears redo history', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    const before = captureEditorState(context);
    const after = captureEditorState(context);

    history.record(before, after);

    expect(history.getUndoCount()).toBe(1);
    expect(history.getRedoCount()).toBe(0);
  });

  it('enforces the history limit', () => {
    const { context } = createContext();
    const history = new HistoryManager(context, 2);

    const snapshot = captureEditorState(context);

    history.record(snapshot, snapshot);
    history.record(snapshot, snapshot);
    history.record(snapshot, snapshot);

    expect(history.getUndoCount()).toBe(2);
  });

  it('rejects invalid history limits', () => {
    const { context } = createContext();

    expect(() => new HistoryManager(context, 0)).toThrow();
    expect(() => new HistoryManager(context, -1)).toThrow();
    expect(() => new HistoryManager(context, 1.5)).toThrow();
    expect(() => new HistoryManager(context, Number.MAX_SAFE_INTEGER + 1)).toThrow();
  });

  it('rejects undo during an active transaction', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    history.setTransactionGuard(() => true);

    expect(() => history.undo()).toThrow('Cannot navigate history during an active transaction.');
  });

  it('rejects redo during an active transaction', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    history.setTransactionGuard(() => true);

    expect(() => history.redo()).toThrow('Cannot navigate history during an active transaction.');
  });

  it('rejects clearing history during an active transaction', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    const snapshot = captureEditorState(context);

    history.record(snapshot, snapshot);
    history.setTransactionGuard(() => true);

    expect(() => history.clear()).toThrow();

    expect(history.getUndoCount()).toBe(1);
  });

  it('does not remove an undo entry when restoration fails', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    const snapshot = captureEditorState(context);

    history.record(snapshot, snapshot);

    // Invalid position causes restoration to fail.
    const invalidSnapshot = {
      ...snapshot,
      caret: {
        offset: 0,
        path: [999],
      },
    };

    const failingHistory = new HistoryManager(context);

    failingHistory.record(invalidSnapshot, snapshot);

    expect(() => failingHistory.undo()).toThrow();

    expect(failingHistory.getUndoCount()).toBe(1);
    expect(failingHistory.getRedoCount()).toBe(0);
  });

  it('rejects invalid snapshots', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    const snapshot = captureEditorState(context);

    expect(() => history.record(null as never, snapshot)).toThrow();
    expect(() => history.record(snapshot, null as never)).toThrow();
  });

  it('records a history entry', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    history.record(createSnapshot('A'), createSnapshot('B'));

    expect(history.canUndo()).toBe(true);
    expect(history.getUndoCount()).toBe(1);
  });

  it('undoes to the previous snapshot', () => {
    const restore = vi.spyOn(StateSnapshot, 'restoreEditorState').mockImplementation(() => {});

    const { context } = createContext();
    const history = new HistoryManager(context);

    const before = createSnapshot('A');
    const after = createSnapshot('B');

    history.record(before, after);

    expect(history.undo()).toBe(true);

    expect(restore).toHaveBeenCalledWith(expect.anything(), before);

    expect(history.canRedo()).toBe(true);

    restore.mockRestore();
  });

  it('redoes to the next snapshot', () => {
    const restore = vi.spyOn(StateSnapshot, 'restoreEditorState').mockImplementation(() => {});

    const { context } = createContext();
    const history = new HistoryManager(context);

    const before = createSnapshot('A');
    const after = createSnapshot('B');

    history.record(before, after);
    history.undo();

    expect(history.redo()).toBe(true);

    expect(restore).toHaveBeenLastCalledWith(expect.anything(), after);

    restore.mockRestore();
  });

  it('clears redo history after a new change', () => {
    const restore = vi.spyOn(StateSnapshot, 'restoreEditorState').mockImplementation(() => {});

    const { context } = createContext();
    const history = new HistoryManager(context);

    history.record(createSnapshot('A'), createSnapshot('B'));

    history.undo();

    history.record(createSnapshot('A'), createSnapshot('C'));

    expect(history.canRedo()).toBe(false);

    restore.mockRestore();
  });

  it('respects the history limit', () => {
    const { context } = createContext();
    const history = new HistoryManager(context, 2);

    history.record(createSnapshot('A'), createSnapshot('B'));
    history.record(createSnapshot('B'), createSnapshot('C'));
    history.record(createSnapshot('C'), createSnapshot('D'));

    expect(history.getUndoCount()).toBe(2);
  });

  it('returns false when there is nothing to undo', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    expect(history.undo()).toBe(false);
  });

  it('returns false when there is nothing to redo', () => {
    const { context } = createContext();
    const history = new HistoryManager(context);

    expect(history.redo()).toBe(false);
  });

  it('does not move an entry when restoration fails', () => {
    const restore = vi.spyOn(StateSnapshot, 'restoreEditorState').mockImplementation(() => {
      throw new Error('Restoration failed');
    });

    const { context } = createContext();
    const history = new HistoryManager(context);

    history.record(createSnapshot('A'), createSnapshot('B'));

    expect(() => history.undo()).toThrow('Restoration failed');

    expect(history.getUndoCount()).toBe(1);
    expect(history.getRedoCount()).toBe(0);

    restore.mockRestore();
  });

  describe('construction', () => {
    it('uses the default history limit', () => {
      const fixture = createFixture();

      expect(fixture.history.getLimit()).toBe(100);
    });

    it('accepts a custom history limit', () => {
      const fixture = createFixture(5);

      expect(fixture.history.getLimit()).toBe(5);
    });

    it('rejects a zero history limit', () => {
      expect(() => createFixture(0)).toThrow('History limit must be a positive safe integer.');
    });

    it('rejects a negative history limit', () => {
      expect(() => createFixture(-1)).toThrow('History limit must be a positive safe integer.');
    });

    it('rejects a fractional history limit', () => {
      expect(() => createFixture(1.5)).toThrow('History limit must be a positive safe integer.');
    });
  });

  describe('recording', () => {
    it('records a history entry', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      expect(history.canUndo()).toBe(true);
      expect(history.getUndoCount()).toBe(1);
      expect(history.getRedoCount()).toBe(0);
    });

    it('clears redo history when recording a new entry', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>First</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      expect(history.undo()).toBe(true);
      expect(history.canRedo()).toBe(true);

      transactions.begin();
      root.innerHTML = '<p>Second</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      expect(history.canRedo()).toBe(false);
      expect(history.getRedoCount()).toBe(0);
      expect(history.getUndoCount()).toBe(1);
    });

    it('respects the configured history limit', () => {
      const { history, root, transactions, caret } = createFixture(2);

      for (let i = 1; i <= 3; i++) {
        transactions.begin();
        root.innerHTML = `<p>Version ${i}</p>`;
        setCaretToDocumentStart(root, caret);
        transactions.commit();
      }

      expect(history.getUndoCount()).toBe(2);
    });

    it('retains the newest entries when the history limit is reached', () => {
      const { history, root, transactions, caret } = createFixture(2);

      for (let i = 1; i <= 3; i++) {
        transactions.begin();
        root.innerHTML = `<p>Version ${i}</p>`;
        setCaretToDocumentStart(root, caret);
        transactions.commit();
      }

      expect(history.undo()).toBe(true);
      expect(root.textContent).toBe('Version 2');
      expect(history.undo()).toBe(true);
      expect(root.textContent).toBe('Version 1');
      expect(history.undo()).toBe(false);
    });
  });

  describe('undo', () => {
    it('restores the previous document state', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      expect(history.undo()).toBe(true);
      expect(root.innerHTML).toBe('<p>Original</p>');
    });

    it('returns false when undo history is empty', () => {
      const { history } = createFixture();

      expect(history.undo()).toBe(false);
    });

    it('moves the entry to the redo stack', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      history.undo();

      expect(history.getUndoCount()).toBe(0);
      expect(history.getRedoCount()).toBe(1);
    });

    it('preserves undo history when restoration fails', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      const spy = vi.spyOn(StateSnapshot, 'restoreEditorState').mockImplementation(() => {
        throw new Error('Restoration failed');
      });

      try {
        expect(() => history.undo()).toThrow('Restoration failed');
        expect(history.getUndoCount()).toBe(1);
        expect(history.getRedoCount()).toBe(0);
      } finally {
        spy.mockRestore();
      }

      expect(root.textContent).toBe('Modified');
    });
  });

  describe('redo', () => {
    it('restores the modified document state', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      history.undo();

      expect(history.redo()).toBe(true);
      expect(root.innerHTML).toBe('<p>Modified</p>');
    });

    it('returns false when redo history is empty', () => {
      const { history } = createFixture();

      expect(history.redo()).toBe(false);
    });

    it('moves the entry back to the undo stack', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      history.undo();
      history.redo();

      expect(history.getUndoCount()).toBe(1);
      expect(history.getRedoCount()).toBe(0);
    });

    it('preserves redo history when restoration fails', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      history.undo();

      const spy = vi.spyOn(StateSnapshot, 'restoreEditorState').mockImplementation(() => {
        throw new Error('Restoration failed');
      });

      try {
        expect(() => history.redo()).toThrow('Restoration failed');

        expect(history.getUndoCount()).toBe(0);
        expect(history.getRedoCount()).toBe(1);
      } finally {
        spy.mockRestore();
      }

      expect(root.textContent).toBe('Original');
    });
  });

  describe('history navigation', () => {
    it('supports multiple undo operations', () => {
      const { history, root, transactions, caret } = createFixture();

      for (const value of ['First', 'Second', 'Third']) {
        transactions.begin();
        root.innerHTML = `<p>${value}</p>`;
        setCaretToDocumentStart(root, caret);
        transactions.commit();
      }

      expect(history.undo()).toBe(true);
      expect(root.textContent).toBe('Second');
      expect(history.undo()).toBe(true);
      expect(root.textContent).toBe('First');
      expect(history.undo()).toBe(true);
      expect(root.textContent).toBe('Original');
    });

    it('supports multiple redo operations', () => {
      const { history, root, transactions, caret } = createFixture();

      for (const value of ['First', 'Second', 'Third']) {
        transactions.begin();
        root.innerHTML = `<p>${value}</p>`;
        setCaretToDocumentStart(root, caret);
        transactions.commit();
      }

      history.undo();
      history.undo();
      history.undo();

      expect(history.redo()).toBe(true);
      expect(root.textContent).toBe('First');
      expect(history.redo()).toBe(true);
      expect(root.textContent).toBe('Second');
      expect(history.redo()).toBe(true);
      expect(root.textContent).toBe('Third');
    });

    it('clears both stacks', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      history.undo();

      history.clear();

      expect(history.canUndo()).toBe(false);
      expect(history.canRedo()).toBe(false);
      expect(history.getUndoCount()).toBe(0);
      expect(history.getRedoCount()).toBe(0);
    });
  });

  describe('transaction protection', () => {
    it('rejects undo during an active transaction', () => {
      const { history, transactions } = createFixture();

      transactions.begin();

      expect(() => history.undo()).toThrow('Cannot navigate history during an active transaction.');

      transactions.rollback();
    });

    it('rejects redo during an active transaction', () => {
      const { history, transactions } = createFixture();

      transactions.begin();

      expect(() => history.redo()).toThrow('Cannot navigate history during an active transaction.');

      transactions.rollback();
    });

    it('allows undo after a transaction commits', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      expect(history.undo()).toBe(true);
    });

    it('allows redo after a transaction commits', () => {
      const { history, root, transactions, caret } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      history.undo();

      expect(history.redo()).toBe(true);
    });
  });

  describe('logical editor state', () => {
    it('restores the caret position on undo', () => {
      const { caret, history, root, transactions } = createFixture();

      transactions.begin();
      root.innerHTML = '<p>Modified</p>';
      setCaretToDocumentStart(root, caret);
      transactions.commit();

      history.undo();

      const restored = caret.get();

      expect(restored.node.textContent).toBe('Original');
      expect(restored.offset).toBe(2);
    });

    it('restores cursor positions on undo', () => {
      const { caret, cursors, history, root, text, transactions } = createFixture();

      cursors.add(createPosition(text, 3));

      transactions.begin();

      root.innerHTML = '<p>Modified</p>';

      const modifiedText = root.querySelector('p')!.firstChild!;

      // Update the caret to reference the new document.
      caret.set(createPosition(modifiedText, 2));

      // Update the cursor to reference the new document.
      cursors.setAll([createPosition(modifiedText, 3)]);

      transactions.commit();

      history.undo();

      const restored = cursors.getAll();

      expect(restored).toHaveLength(1);
      expect(restored[0]!.position.node.textContent).toBe('Original');
      expect(restored[0]!.position.offset).toBe(3);
      expect(caret.get().node.textContent).toBe('Original');
      expect(caret.get().offset).toBe(2);
    });
  });

  describe('transaction guard', () => {
    it('allows navigation when no transaction is active', () => {
      const { history } = createFixture();

      expect(() => history.undo()).not.toThrow();
      expect(() => history.redo()).not.toThrow();
    });

    it('uses the configured transaction guard', () => {
      const { history } = createFixture();

      history.setTransactionGuard(() => true);

      expect(() => history.undo()).toThrow('Cannot navigate history during an active transaction.');
      expect(() => history.redo()).toThrow('Cannot navigate history during an active transaction.');
    });
  });
});
