import { describe, expect, it } from 'vitest';
import { CaretManager } from '../../../src/editor/caret/CaretManager.js';
import { EditorDocument } from '../../../src/editor/core/Document.js';
import { createPosition } from '../../../src/editor/core/DocumentPosition.js';
import { CursorManager } from '../../../src/editor/cursors/CursorManager.js';
import { EditingManager } from '../../../src/editor/editing/EditingManager.js';
import { InsertionManager } from '../../../src/editor/insertion/InsertionManager.js';
import { OperationManager } from '../../../src/editor/operations/OperationManager.js';
import { SelectionManager } from '../../../src/editor/selection/SelectionManager.js';
import { HistoryManager } from '../../../src/editor/transactions/HistoryManager.js';
import { TransactionManager } from '../../../src/editor/transactions/TransactionManager.js';

function setup() {
  const root = document.createElement('div');
  root.innerHTML = '<p>Hello <strong>beautiful</strong> world</p>';
  const doc = new EditorDocument(root);
  const caret = new CaretManager(doc);
  const cursors = new CursorManager(doc);
  const selection = new SelectionManager(doc);
  const context = { caret, cursors, document: doc, selection };
  const history = new HistoryManager(context);
  const transactions = new TransactionManager(context, history);
  const operations = new OperationManager(doc, transactions, { caret, cursors, selection });
  const insertion = new InsertionManager(operations, caret, cursors);
  const editing = new EditingManager(caret, selection, insertion, operations, doc);
  return { caret, editing, history, root, selection, transactions };
}

describe('EditingManager structural editing', () => {
  it('replaces a cross-node selection', () => {
    const { editing, root, selection } = setup();
    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const end = paragraph.lastChild as Text;
    selection.set(createPosition(start, 5), createPosition(end, 3));

    const result = editing.insertText('everyone');

    expect(result.status).toBe('success');
    expect(root.textContent).toBe('Helloeveryonerld');
  });

  it('undoes a cross-node selection replacement', () => {
    const { editing, history, root, selection } = setup();
    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const end = paragraph.lastChild as Text;
    selection.set(createPosition(start, 5), createPosition(end, 3));

    editing.insertText('everyone');
    expect(history.undo()).toBe(true);
    expect(root.textContent).toBe('Hello beautiful world');
  });

  it('deletes a cross-node selection', () => {
    const { editing, root, selection } = setup();
    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const end = paragraph.lastChild as Text;
    selection.set(createPosition(start, 5), createPosition(end, 3));

    const result = editing.deleteSelection();

    expect(result.status).toBe('success');
    expect(root.textContent).toBe('Hellorld');
  });

  it('deletes backward across inline element boundaries', () => {
    const { caret, editing, root } = setup();
    const paragraph = root.querySelector('p')!;
    const first = paragraph.firstChild as Text;
    const strong = paragraph.querySelector('strong')!.firstChild as Text;
    caret.set(createPosition(strong, 0));
    const result = editing.deleteBackward();
    expect(result.status).toBe('success');
    expect(root.textContent).toBe('Hellobeautiful world');
    expect(first.data).toBe('Hello');
  });

  it('deletes forward across inline element boundaries', () => {
    const { caret, editing, root } = setup();
    const paragraph = root.querySelector('p')!;
    const first = paragraph.firstChild as Text;
    caret.set(createPosition(first, first.length));
    const result = editing.deleteForward();
    expect(result.status).toBe('success');
    expect(root.textContent).toBe('Hello eautiful world');
  });

  it('deletes a complete surrogate pair as one character', () => {
    const root = document.createElement('div');
    const text = document.createTextNode('A🌍B');
    root.append(text);
    const doc = new EditorDocument(root);
    const caret = new CaretManager(doc);
    const cursors = new CursorManager(doc);
    const selection = new SelectionManager(doc);
    const context = { caret, cursors, document: doc, selection };
    const history = new HistoryManager(context);
    const transactions = new TransactionManager(context, history);
    const operations = new OperationManager(doc, transactions, { caret, cursors, selection });
    const insertion = new InsertionManager(operations, caret, cursors);
    const editing = new EditingManager(caret, selection, insertion, operations, doc);
    caret.set(createPosition(text, 3));

    const result = editing.deleteBackward();
    expect(result.status).toBe('success');
    expect(text.data).toBe('AB');
  });

  it('returns a failed result when deleting without a selection', () => {
    const { editing } = setup();
    expect(editing.deleteSelection().status).toBe('failed');
  });
});
