import { describe, expect, it } from 'vitest';
import { Editor } from '../../src/editor/Editor.js';

describe('Editor public API', () => {
  it('supports typing from the initial root caret', () => {
    const root = document.createElement('div');
    const editor = new Editor({ root });

    const result = editor.insertText('Hello');

    expect(result.status).toBe('success');
    expect(root.textContent).toBe('Hello');
    expect(editor.undo()).toBe(true);
    expect(root.textContent).toBe('');
    expect(editor.redo()).toBe(true);
    expect(root.textContent).toBe('Hello');
  });

  it('continues typing after deleting the entire document', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello';
    const editor = new Editor({ root });
    const originalText = root.firstChild as Text;

    editor.selection.set(
      { node: originalText, offset: 0 },
      { node: originalText, offset: originalText.length },
    );
    const deletion = editor.deleteSelection();
    expect(deletion.status).toBe('success');
    expect(root.textContent).toBe('');
    expect(editor.selection.hasSelection()).toBe(false);

    const insertion = editor.insertText('World');
    const insertedText = root.firstChild as Text;

    expect(insertion.status).toBe('success');
    expect(root.textContent).toBe('World');
    expect(editor.caret.get()).toEqual({ node: insertedText, offset: 5 });

    const continuedTyping = editor.insertText('!');
    expect(continuedTyping.status).toBe('success');
    expect(root.textContent).toBe('World!');
    expect(editor.caret.get()).toEqual({ node: insertedText, offset: 6 });
  });

  it('supports forward deletion from an element-boundary caret', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello';
    const editor = new Editor({ root });

    const result = editor.deleteForward();

    expect(result.status).toBe('success');
    expect(root.textContent).toBe('ello');
  });

  it('supports backward deletion from an element-boundary caret', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello';
    const editor = new Editor({ root });
    editor.caret.set({ node: root, offset: 1 });

    const result = editor.deleteBackward();

    expect(result.status).toBe('success');
    expect(root.textContent).toBe('Hell');
  });

  it('supports HTML insertion and structural range deletion', () => {
    const root = document.createElement('div');
    const editor = new Editor({ root });
    const inserted = editor.insertHTML('<p>Hello <strong>world</strong></p>');

    expect(inserted.status).toBe('success');
    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const end = paragraph.querySelector('strong')!.firstChild as Text;

    const result = editor.deleteRange({ node: start, offset: 3 }, { node: end, offset: 2 });
    expect(result.status).toBe('success');
    expect(root.textContent).toBe('Helrld');
  });
});
