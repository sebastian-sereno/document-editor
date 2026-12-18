import { describe, expect, it, vi } from 'vitest';
import { CaretManager } from '../../../src/editor/caret/CaretManager.js';
import { EditorDocument } from '../../../src/editor/core/Document.js';
import { CursorManager } from '../../../src/editor/cursors/CursorManager.js';
import { SelectionManager } from '../../../src/editor/selection/SelectionManager.js';
import {
  captureEditorState,
  restoreEditorState,
} from '../../../src/editor/transactions/EditorStateSnapshot.js';

function createEditorContext() {
  const root = document.createElement('div');
  root.innerHTML = '<p>Hello</p>';

  const doc = new EditorDocument(root);
  const caret = new CaretManager(doc);
  const cursors = new CursorManager(doc);
  const selection = new SelectionManager(doc);

  const text = root.querySelector('p')!.firstChild!;

  caret.set({
    node: text,
    offset: 2,
  });

  return {
    caret,
    context: {
      caret,
      cursors,
      document: doc,
      selection,
    },
    cursors,
    doc,
    root,
    selection,
  };
}

describe('EditorStateSnapshot', () => {
  it('restores document and caret', () => {
    const editor = createEditorContext();

    const snapshot = captureEditorState(editor.context);

    editor.root.innerHTML = '<p>Changed</p>';

    restoreEditorState(editor.context, snapshot);

    expect(editor.root.innerHTML).toBe('<p>Hello</p>');
    expect(editor.caret.get()?.offset).toBe(2);
    expect(editor.caret.get()?.node.textContent).toBe('Hello');
  });

  it('restores cursor positions', () => {
    const editor = createEditorContext();

    const text = editor.root.querySelector('p')!.firstChild!;

    editor.cursors.add({
      node: text,
      offset: 3,
    });

    const snapshot = captureEditorState(editor.context);

    editor.root.innerHTML = '<p>Changed</p>';

    restoreEditorState(editor.context, snapshot);

    const restored = editor.cursors.getAll();

    expect(restored).toHaveLength(1);
    expect(restored[0].position.offset).toBe(3);
    expect(restored[0].position.node.textContent).toBe('Hello');
  });

  it('clears caret when snapshot has no caret', () => {
    const editor = createEditorContext();

    editor.caret.clear();
    const snapshot = captureEditorState(editor.context);
    const text = editor.root.querySelector('p')!.firstChild!;
    editor.caret.set({ node: text, offset: 1 });
    restoreEditorState(editor.context, snapshot);

    expect(editor.caret.get()).toStrictEqual({ node: editor.root, offset: 0 });
  });

  it('rejects invalid cursor paths without changing live DOM', () => {
    const editor = createEditorContext();

    const snapshot = captureEditorState(editor.context);

    const invalidSnapshot = {
      ...snapshot,
      cursors: [
        {
          id: 'invalid',
          position: {
            offset: 0,
            path: [99, 99],
          },
        },
      ],
    };

    const originalHTML = editor.root.innerHTML;
    const originalCaret = editor.caret.get();

    expect(() => restoreEditorState(editor.context, invalidSnapshot)).toThrow();

    expect(editor.root.innerHTML).toBe(originalHTML);
    expect(editor.caret.get()).toStrictEqual(originalCaret);
  });

  it('rejects duplicate cursor IDs before DOM replacement', () => {
    const editor = createEditorContext();

    const text = editor.root.querySelector('p')!.firstChild!;

    editor.cursors.add({ node: text, offset: 1 });
    editor.cursors.add({ node: text, offset: 2 });

    const snapshot = captureEditorState(editor.context);

    const duplicateSnapshot = {
      ...snapshot,
      cursors: [
        snapshot.cursors[0],
        {
          ...snapshot.cursors[1],
          id: snapshot.cursors[0].id,
        },
      ],
    };

    const originalHTML = editor.root.innerHTML;

    expect(() => restoreEditorState(editor.context, duplicateSnapshot)).toThrow(
      'Duplicate cursor IDs',
    );

    expect(editor.root.innerHTML).toBe(originalHTML);
  });
});

it('restores selection anchor and focus', () => {
  const editor = createEditorContext();

  const text = editor.root.querySelector('p')!.firstChild!;

  editor.selection.set({ node: text, offset: 1 }, { node: text, offset: 4 });

  const snapshot = captureEditorState(editor.context);

  editor.root.innerHTML = '<p>Changed</p>';

  restoreEditorState(editor.context, snapshot);

  const selection = editor.selection.get();

  expect(selection).not.toBeNull();
  expect(selection!.anchor.offset).toBe(1);
  expect(selection!.focus.offset).toBe(4);
  expect(selection!.anchor.node.textContent).toBe('Hello');
});

it('restores saved caret positions', () => {
  const editor = createEditorContext();

  editor.caret.save('bookmark');

  const snapshot = captureEditorState(editor.context);

  editor.root.innerHTML = '<p>Changed</p>';

  restoreEditorState(editor.context, snapshot);

  const saved = editor.caret.getSavedPositions();

  expect(saved).toHaveLength(1);
  expect(saved[0].id).toBe('bookmark');
  expect(saved[0].position.offset).toBe(2);
  expect(saved[0].position.node.textContent).toBe('Hello');
});

it('restores saved cursor snapshots', () => {
  const editor = createEditorContext();

  const text = editor.root.querySelector('p')!.firstChild!;

  editor.cursors.add({ node: text, offset: 2 });
  editor.cursors.save('bookmark');

  const snapshot = captureEditorState(editor.context);

  editor.root.innerHTML = '<p>Changed</p>';

  restoreEditorState(editor.context, snapshot);

  const saved = editor.cursors.getSavedSnapshots();

  expect(saved).toHaveLength(1);
  expect(saved[0].id).toBe('bookmark');
  expect(saved[0].snapshot.cursors).toHaveLength(1);
  expect(saved[0].snapshot.cursors[0].position.offset).toBe(2);
});

it('rejects duplicate saved caret identifiers before DOM replacement', () => {
  const editor = createEditorContext();

  const snapshot = captureEditorState(editor.context);

  const invalidSnapshot = {
    ...snapshot,
    savedCaretPositions: [
      { id: 'bookmark', position: snapshot.caret! },
      { id: 'bookmark', position: snapshot.caret! },
    ],
  };

  const originalHTML = editor.root.innerHTML;

  expect(() => restoreEditorState(editor.context, invalidSnapshot)).toThrow(
    'Duplicate saved caret identifier',
  );

  expect(editor.root.innerHTML).toBe(originalHTML);
});

it('rejects duplicate saved cursor snapshot identifiers', () => {
  const editor = createEditorContext();

  const text = editor.root.querySelector('p')!.firstChild!;

  editor.cursors.add({ node: text, offset: 2 });
  editor.cursors.save('bookmark');

  const snapshot = captureEditorState(editor.context);

  const invalidSnapshot = {
    ...snapshot,
    savedCursorSnapshots: [...snapshot.savedCursorSnapshots!, snapshot.savedCursorSnapshots![0]],
  };

  const originalHTML = editor.root.innerHTML;

  expect(() => restoreEditorState(editor.context, invalidSnapshot)).toThrow(
    'Duplicate saved cursor snapshot identifier',
  );

  expect(editor.root.innerHTML).toBe(originalHTML);
});

it('rejects duplicate cursor IDs inside saved snapshots', () => {
  const editor = createEditorContext();

  const text = editor.root.querySelector('p')!.firstChild!;

  editor.cursors.add({ node: text, offset: 1 });
  editor.cursors.add({ node: text, offset: 2 });
  editor.cursors.save('bookmark');

  const snapshot = captureEditorState(editor.context);
  const saved = snapshot.savedCursorSnapshots![0]!;

  const invalidSnapshot = {
    ...snapshot,
    savedCursorSnapshots: [
      {
        ...saved,
        cursors: [
          saved.cursors[0]!,
          {
            ...saved.cursors[1]!,
            id: saved.cursors[0]!.id,
          },
        ],
      },
    ],
  };

  const originalHTML = editor.root.innerHTML;

  expect(() => restoreEditorState(editor.context, invalidSnapshot)).toThrow(
    'Duplicate saved cursor identifier',
  );

  expect(editor.root.innerHTML).toBe(originalHTML);
});

it('restores simulated cursor selections with their anchor and focus', () => {
  const editor = createEditorContext();
  const text = editor.root.querySelector('p')!.firstChild!;
  const cursorId = editor.cursors.add({ node: text, offset: 4 }, { node: text, offset: 1 });

  const snapshot = captureEditorState(editor.context);
  editor.cursors.setSelectionAnchor(cursorId, null);
  editor.root.innerHTML = '<p>Changed</p>';

  restoreEditorState(editor.context, snapshot);

  const [restored] = editor.cursors.getAll();
  expect(restored.id).toBe(cursorId);
  expect(restored.position.offset).toBe(4);
  expect(restored.selectionAnchor?.offset).toBe(1);
  expect(restored.position.node.textContent).toBe('Hello');
  expect(restored.selectionAnchor?.node.textContent).toBe('Hello');
});
