import { describe, expect, it } from 'vitest';
import { CaretManager } from '../../../src/editor/caret/CaretManager.js';
import { EditorDocument } from '../../../src/editor/core/Document.js';
import { createPosition } from '../../../src/editor/core/DocumentPosition.js';
import { CursorManager } from '../../../src/editor/cursors/CursorManager.js';
import { SelectionManager } from '../../../src/editor/selection/SelectionManager.js';

import {
  captureEditorState,
  restoreEditorState,
} from '../../../src/editor/transactions/EditorStateSnapshot.js';

describe('Saved editing-state snapshots', () => {
  function createContext() {
    const root = document.createElement('div');
    const text = document.createTextNode('Hello World');

    root.appendChild(text);

    const documentModel = new EditorDocument(root);
    const caret = new CaretManager(documentModel);
    const cursors = new CursorManager(documentModel);
    const selection = new SelectionManager(documentModel);

    return {
      caret,
      context: {
        caret,
        cursors,
        document: documentModel,
        selection,
      },
      cursors,
      root,
      text,
    };
  }

  it('captures and restores saved caret positions', () => {
    const state = createContext();

    state.caret.set(createPosition(state.text, 5));
    state.caret.save('bookmark');

    const snapshot = captureEditorState(state.context);

    state.caret.clearSaved();

    state.root.firstChild!.textContent = 'Changed';

    restoreEditorState(state.context, snapshot);

    state.caret.restore('bookmark');

    expect(state.caret.get()?.offset).toBe(5);
    expect(state.caret.get()?.node.textContent).toBe('Hello World');
  });

  it('captures and restores saved cursor snapshots', () => {
    const state = createContext();

    state.cursors.add(createPosition(state.text, 7));
    state.cursors.save('bookmark');

    const snapshot = captureEditorState(state.context);

    state.cursors.clearSaved();
    state.root.firstChild!.textContent = 'Changed';

    restoreEditorState(state.context, snapshot);

    state.cursors.clear();
    state.cursors.restore('bookmark');

    const restored = state.cursors.getAll();

    expect(restored).toHaveLength(1);
    expect(restored[0]!.position.offset).toBe(7);
    expect(restored[0]!.position.node.textContent).toBe('Hello World');
  });

  it('restores saved cursor IDs', () => {
    const state = createContext();

    const cursorId = state.cursors.add(createPosition(state.text, 4));

    state.cursors.save('bookmark');

    const snapshot = captureEditorState(state.context);

    state.cursors.clearSaved();

    restoreEditorState(state.context, snapshot);

    state.cursors.restore('bookmark');

    expect(state.cursors.getAll()[0]!.id).toBe(cursorId);
  });

  it('restores saved caret positions against new DOM nodes', () => {
    const state = createContext();

    state.caret.set(createPosition(state.text, 3));
    state.caret.save('bookmark');

    const originalNode = state.text;
    const snapshot = captureEditorState(state.context);

    restoreEditorState(state.context, snapshot);

    state.caret.restore('bookmark');

    expect(state.caret.get()?.node).toBe(originalNode);
    expect(state.caret.get()?.node.textContent).toBe('Hello World');
  });

  it('rejects duplicate saved caret IDs', () => {
    const state = createContext();

    const snapshot = captureEditorState(state.context);

    expect(() => {
      restoreEditorState(state.context, {
        ...snapshot,
        savedCaretPositions: [
          {
            id: 'duplicate',
            position: {
              offset: 1,
              path: [0],
            },
          },
          {
            id: 'duplicate',
            position: {
              offset: 2,
              path: [0],
            },
          },
        ],
      });
    }).toThrow(/Duplicate saved caret/);
  });
});
