import { describe, expect, it } from 'vitest';
import { createPosition } from '../../src/editor/core/DocumentPosition.js';
import { Editor } from '../../src/editor/Editor.js';

describe('Phase 5 editor integration', () => {
  it('groups multiple structural edits in one explicit transaction for undo', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>First</p><p>Second</p>';
    const originalHTML = root.innerHTML;
    const editor = new Editor({ root });
    const firstParagraph = root.children[0]!;
    const secondParagraph = root.children[1]!;

    editor.beginTransaction();
    const inserted = editor.insertNodeAt(createPosition(root, 1), document.createElement('hr'), {
      mode: 'move',
    });
    expect(inserted.status).toBe('success');

    const text = secondParagraph.firstChild as Text;
    const replaced = editor.insertTextAt(createPosition(text, 0), 'Updated ');
    expect(replaced.status).toBe('success');
    editor.commitTransaction();

    expect(root.querySelector('hr')).not.toBeNull();
    expect(root.textContent).toBe('FirstUpdated Second');
    expect(editor.history.getUndoCount()).toBe(1);
    expect(editor.undo()).toBe(true);
    expect(root.innerHTML).toBe(originalHTML);
    expect(editor.redo()).toBe(true);
    expect(root.querySelector('hr')).not.toBeNull();
    expect(root.textContent).toBe('FirstUpdated Second');
    expect(firstParagraph.textContent).toBe('First');
  });

  it('replaces a selected range as one undoable edit', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello';
    const editor = new Editor({ root });
    const text = root.firstChild as Text;

    editor.selection.set(createPosition(text, 1), createPosition(text, 4));
    const result = editor.insertText('i');

    expect(result.status).toBe('success');
    expect(root.textContent).toBe('Hio');
    expect(editor.undo()).toBe(true);
    expect(root.textContent).toBe('Hello');
    expect(editor.redo()).toBe(true);
    expect(root.textContent).toBe('Hio');
  });

  it('sanitizes HTML insertion and supports undo/redo', () => {
    const root = document.createElement('div');
    const editor = new Editor({ root });

    const result = editor.insertHTML(
      '<p onclick="alert(1)">Safe <strong>content</strong><script>alert(2)</script></p>',
    );

    expect(result.status).toBe('success');
    expect(root.textContent).toBe('Safe content');
    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('[onclick]')).toBeNull();
    expect(editor.undo()).toBe(true);
    expect(root.childNodes).toHaveLength(0);
    expect(editor.redo()).toBe(true);
    expect(root.textContent).toBe('Safe content');
  });

  it('deletes a surrogate pair through the public editor API', () => {
    const root = document.createElement('div');
    root.textContent = 'A🌍B';
    const editor = new Editor({ root });
    const text = root.firstChild as Text;
    editor.caret.set(createPosition(text, 3));

    const result = editor.deleteBackward();

    expect(result.status).toBe('success');
    expect(text.data).toBe('AB');
    expect(editor.caret.get()).toEqual({ node: text, offset: 1 });
  });
});
