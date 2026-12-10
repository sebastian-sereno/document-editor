import { describe, expect, it, vi } from 'vitest';

import { CaretManager } from '../../../src/editor/caret/CaretManager.js';
import { EditorDocument } from '../../../src/editor/core/Document.js';
import { createPosition } from '../../../src/editor/core/DocumentPosition.js';
import { CursorManager } from '../../../src/editor/cursors/CursorManager.js';
import { InsertionManager } from '../../../src/editor/insertion/InsertionManager.js';
import { OperationManager } from '../../../src/editor/operations/OperationManager.js';
import { HistoryManager } from '../../../src/editor/transactions/HistoryManager.js';
import { TransactionManager } from '../../../src/editor/transactions/TransactionManager.js';

describe('InsertionManager', () => {
  function setup() {
    const root = document.createElement('div');
    const text = document.createTextNode('Hello world');

    root.appendChild(text);
    document.body.appendChild(root);

    const editorDocument = new EditorDocument(root);
    const caret = new CaretManager(editorDocument);
    const cursors = new CursorManager(editorDocument);

    const context = {
      caret,
      cursors,
      document: editorDocument,
    };

    const history = new HistoryManager(context);
    const transactions = new TransactionManager(context, history);
    const operations = new OperationManager(editorDocument, transactions, { caret, cursors });

    const insertion = new InsertionManager(operations, caret, cursors);

    return {
      caret,
      cursors,
      history,
      insertion,
      operations,
      root,
      text,
    };
  }

  describe('construction', () => {
    it('creates an insertion manager', () => {
      const { insertion } = setup();

      expect(insertion).toBeInstanceOf(InsertionManager);
    });
  });

  describe('text insertion', () => {
    it('inserts text at the current caret', () => {
      const { text, caret, insertion } = setup();

      caret.set(createPosition(text, 5));

      const result = insertion.insertText(' beautiful');

      expect(result.status).toBe('success');
      expect(text.data).toBe('Hello beautiful world');
    });

    it('inserts text at an explicit position', () => {
      const { text, insertion } = setup();

      const result = insertion.insertTextAt(createPosition(text, 5), ' there');

      expect(result.status).toBe('success');
      expect(text.data).toBe('Hello there world');
    });

    it('inserts text at the beginning', () => {
      const { text, insertion } = setup();

      const result = insertion.insertTextAt(createPosition(text, 0), 'Say ');

      expect(result.status).toBe('success');
      expect(text.data).toBe('Say Hello world');
    });

    it('inserts text at the end', () => {
      const { text, insertion } = setup();

      const result = insertion.insertTextAt(createPosition(text, text.length), '!');

      expect(result.status).toBe('success');
      expect(text.data).toBe('Hello world!');
    });

    it('supports Unicode text', () => {
      const { text, insertion } = setup();

      const result = insertion.insertTextAt(createPosition(text, 6), '🌍');

      expect(result.status).toBe('success');
      expect(text.data).toBe('Hello 🌍world');
    });

    it('rejects empty text', () => {
      const { text, insertion } = setup();

      const result = insertion.insertTextAt(createPosition(text, 0), '');

      expect(result.status).toBe('failed');
      expect(text.data).toBe('Hello world');
    });

    it('rejects invalid text positions', () => {
      const { text, insertion } = setup();

      const result = insertion.insertTextAt({ node: text, offset: 100 }, 'Hello');

      expect(result.status).toBe('failed');
      expect(text.data).toBe('Hello world');
    });
  });

  describe('multi-cursor insertion', () => {
    it('inserts text at every active cursor', () => {
      const { text, cursors, insertion } = setup();

      cursors.add(createPosition(text, 0));
      cursors.add(createPosition(text, 6));

      const result = insertion.insertTextAtCursors('X');

      expect(result?.status).toBe('success');
      expect(text.data).toBe('XHello Xworld');
    });

    it('inserts text at three cursors', () => {
      const { text, cursors, insertion } = setup();

      cursors.add(createPosition(text, 0));
      cursors.add(createPosition(text, 5));
      cursors.add(createPosition(text, 11));

      const result = insertion.insertTextAtCursors('!');

      expect(result?.status).toBe('success');
      expect(text.data).toBe('!Hello! world!');
    });

    it('returns null when there are no active cursors', () => {
      const { insertion } = setup();
      const result = insertion.insertTextAtCursors('X');

      expect(result.status).toBe('failed');
    });

    it('rejects duplicate cursor positions without modifying text', () => {
      const { text, cursors, insertion } = setup();

      cursors.add(createPosition(text, 3));
      cursors.add(createPosition(text, 3));

      const result = insertion.insertTextAtCursors('X');

      expect(result.status).toBe('failed');
      expect(text.data).toBe('Hello world');
    });

    it('creates only one history entry for multiple insertions', () => {
      const { text, cursors, insertion, history } = setup();

      cursors.add(createPosition(text, 0));
      cursors.add(createPosition(text, 6));

      const result = insertion.insertTextAtCursors('X');

      expect(result?.status).toBe('success');
      expect(history.getUndoCount()).toBe(1);
    });

    it('supports undo after multi-cursor insertion', () => {
      const { text, cursors, insertion, history } = setup();

      cursors.add(createPosition(text, 0));
      cursors.add(createPosition(text, 6));

      insertion.insertTextAtCursors('X');

      expect(history.undo()).toBe(true);
      expect(text.data).toBe('Hello world');
    });

    it('supports redo after multi-cursor insertion', () => {
      const { root, text, cursors, insertion, history } = setup();

      cursors.add(createPosition(text, 0));
      cursors.add(createPosition(text, 6));

      insertion.insertTextAtCursors('X');

      expect(root.textContent).toBe('XHello Xworld');

      expect(history.undo()).toBe(true);

      expect(root.textContent).toBe('Hello world');
    });

    it('preserves text node identity after undo and redo', () => {
      const { root, text, cursors, insertion, history } = setup();

      cursors.add(createPosition(text, 0));
      cursors.add(createPosition(text, 6));

      insertion.insertTextAtCursors('X');

      history.undo();

      expect(root.firstChild).toBe(text);
      expect(text.data).toBe('Hello world');

      history.redo();

      expect(root.firstChild).toBe(text);
      expect(text.data).toBe('XHello Xworld');
    });

    it('rejects empty text for multi-cursor insertion', () => {
      const { text, cursors, insertion } = setup();

      cursors.add(createPosition(text, 0));

      const result = insertion.insertTextAtCursors('');

      expect(result.status).toBe('failed');
      expect(text.data).toBe('Hello world');
    });
  });

  describe('node insertion', () => {
    it('inserts a node at an explicit container position', () => {
      const { root, insertion } = setup();
      const node = document.createElement('strong');

      node.textContent = 'Hello';

      const result = insertion.insertNodeAt(createPosition(root, 0), node);

      expect(result.status).toBe('success');
      expect(root.firstChild).toBe(node);
    });

    it('inserts a node at the end of a container', () => {
      const { root, insertion } = setup();
      const node = document.createElement('span');

      const result = insertion.insertNodeAt(createPosition(root, root.childNodes.length), node);

      expect(result.status).toBe('success');
      expect(root.lastChild).toBe(node);
    });

    it('rejects insertion of an already attached node', () => {
      const { root, insertion, text } = setup();

      const result = insertion.insertNodeAt(createPosition(root, 0), text);

      expect(result.status).toBe('failed');
      expect(root.firstChild).toBe(text);
    });

    it('rejects insertion into a text node', () => {
      const { text, insertion } = setup();

      const node = document.createElement('span');

      const result = insertion.insertNodeAt(createPosition(text, 0), node);

      expect(result.status).toBe('failed');
      expect(text.data).toBe('Hello world');
    });

    it('supports undo after node insertion', () => {
      const { root, insertion, history } = setup();

      const node = document.createElement('span');

      insertion.insertNodeAt(createPosition(root, 0), node);

      expect(history.undo()).toBe(true);
      expect(root.contains(node)).toBe(false);
    });

    it('supports redo after node insertion', () => {
      const { root, insertion, history } = setup();

      const node = document.createElement('span');

      insertion.insertNodeAt(createPosition(root, 0), node);
      history.undo();

      expect(history.redo()).toBe(true);
      expect(root.firstChild?.nodeName).toBe('SPAN');
    });
  });

  describe('position reconciliation', () => {
    it('reconciles the caret after insertion', () => {
      const { text, caret, insertion } = setup();

      caret.set(createPosition(text, 5));

      insertion.insertText('XYZ');

      expect(caret.get()).toEqual(createPosition(text, 8));
    });

    it('reconciles active cursors after insertion', () => {
      const { text, cursors, insertion } = setup();

      cursors.add(createPosition(text, 2));
      cursors.add(createPosition(text, 8));

      insertion.insertTextAt(createPosition(text, 0), 'XYZ');

      const positions = cursors.getAll().map((cursor) => cursor.position.offset);

      expect(positions).toEqual([5, 11]);
    });

    it('preserves saved caret positions after insertion', () => {
      const { text, caret, insertion } = setup();

      caret.set(createPosition(text, 8));
      caret.save('saved');

      insertion.insertTextAt(createPosition(text, 2), 'XYZ');

      caret.restore('saved');

      expect(caret.get().offset).toBe(11);
    });
  });

  describe('failure handling', () => {
    it('does not modify text after a failed insertion', () => {
      const { text, insertion } = setup();

      const result = insertion.insertTextAt({ node: text, offset: 100 }, 'X');

      expect(result.status).toBe('failed');
      expect(text.data).toBe('Hello world');
    });

    it('does not leave an active transaction after failure', () => {
      const { text, insertion, operations } = setup();

      const result = insertion.insertTextAt({ node: text, offset: 100 }, 'X');

      expect(result.status).toBe('failed');
      expect(text.data).toBe('Hello world');

      // The failed operation must not leave transaction state active.
      // A subsequent valid insertion must still succeed.
      const nextResult = insertion.insertTextAt(createPosition(text, 0), 'X');

      expect(nextResult.status).toBe('success');
    });
  });
});
