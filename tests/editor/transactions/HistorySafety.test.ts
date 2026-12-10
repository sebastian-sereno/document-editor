import { describe, expect, it, vi } from 'vitest';
import { CaretManager } from '../../../src/editor/caret/CaretManager.js';
import { EditorDocument } from '../../../src/editor/core/Document.js';
import { CursorManager } from '../../../src/editor/cursors/CursorManager.js';
import { HistoryManager } from '../../../src/editor/transactions/HistoryManager.js';
import { TransactionManager } from '../../../src/editor/transactions/TransactionManager.js';

function createContext() {
  const root = document.createElement('div');
  root.innerHTML = '<p>Original</p>';

  const documentModel = new EditorDocument(root);
  const caret = new CaretManager(documentModel);
  const cursors = new CursorManager(documentModel);

  return { caret, cursors, document: documentModel, root };
}

describe('History transaction safety', () => {
  it('prevents undo during active transactions', () => {
    const context = createContext();
    const history = new HistoryManager(context);

    const manager = new TransactionManager(context, history);

    manager.begin();

    expect(() => history.undo()).toThrow('Cannot navigate history during an active transaction.');

    manager.rollback();
  });

  it('prevents redo during active transactions', () => {
    const context = createContext();
    const history = new HistoryManager(context);

    const manager = new TransactionManager(context, history);

    manager.begin();

    expect(() => history.redo()).toThrow('Cannot navigate history during an active transaction.');

    manager.rollback();
  });

  it('allows history navigation after commit', () => {
    const context = createContext();
    const history = new HistoryManager(context);

    const manager = new TransactionManager(context, history);

    manager.begin();
    manager.commit();

    expect(() => history.undo()).not.toThrow();
  });
});
