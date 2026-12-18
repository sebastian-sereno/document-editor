import { createPosition } from '../../src/editor/core/DocumentPosition.js';
import { Editor } from '../../src/editor/Editor.js';
import type { OperationResult } from '../../src/editor/operations/OperationResult.js';
import './styles.css';

const root = document.querySelector<HTMLElement>('#editor');
const status = document.querySelector<HTMLElement>('#status-message');
const undoButton = document.querySelector<HTMLButtonElement>('#undo-button');
const redoButton = document.querySelector<HTMLButtonElement>('#redo-button');
const calloutButton = document.querySelector<HTMLButtonElement>('#insert-callout-button');
const emojiButton = document.querySelector<HTMLButtonElement>('#insert-emoji-button');
const resetButton = document.querySelector<HTMLButtonElement>('#reset-button');

if (
  !root ||
  !status ||
  !undoButton ||
  !redoButton ||
  !calloutButton ||
  !emojiButton ||
  !resetButton
) {
  throw new Error('The editor demo could not find all required page elements.');
}

const editorRoot = root!;
const statusElement = status!;
const undoControl = undoButton!;
const redoControl = redoButton!;
const calloutControl = calloutButton!;
const emojiControl = emojiButton!;
const resetControl = resetButton!;

const initialHTML = `
  <h1>Welcome to your workspace.</h1>
  <p>This page is a small, hands-on demonstration of the <strong>TypeScript DOM Editing Engine</strong>. The editor manages document changes through operations and transactions instead of letting each feature mutate the DOM independently.</p>
  <h2>Things to try</h2>
  <ul>
    <li>Place the caret in this list and type a few words.</li>
    <li>Select a sentence and replace it with new text.</li>
    <li>Delete a word, then use Undo to bring it back.</li>
    <li>Insert the emoji from the toolbar, then delete it with Backspace.</li>
  </ul>
  <p>Changes in this demo are local to the current page session. Reloading restores this sample document.</p>
`;

editorRoot.innerHTML = initialHTML;
const editor = new Editor({ root: editorRoot });

function setStatus(message: string): void {
  statusElement.textContent = message;
}

function updateHistoryButtons(): void {
  undoControl.disabled = !editor.canUndo();
  redoControl.disabled = !editor.canRedo();
}

function isInsideEditor(node: Node | null): node is Node {
  return node !== null && (node === editorRoot || editorRoot.contains(node));
}

/** Copy the browser's current selection into the editor's logical position managers. */
function syncEditorSelectionFromDOM(): void {
  const native = window.getSelection();
  if (!native || !isInsideEditor(native.anchorNode) || !isInsideEditor(native.focusNode)) return;

  try {
    const anchor = createPosition(native.anchorNode, native.anchorOffset);
    const focus = createPosition(native.focusNode, native.focusOffset);
    editor.caret.set(focus);

    if (native.isCollapsed) {
      editor.selection.clear();
    } else {
      editor.selection.set(anchor, focus);
    }
  } catch {
    // Ignore transient browser selections that point outside a valid editor position.
  }
}

/** Restore the browser selection from the editor's logical selection/caret state. */
function syncDOMSelectionFromEditor(): void {
  const native = window.getSelection();
  if (!native) return;

  try {
    const selection = editor.selection.get();
    const anchor = selection?.anchor ?? editor.caret.get();
    const focus = selection?.focus ?? anchor;

    native.removeAllRanges();
    if (typeof native.setBaseAndExtent === 'function') {
      native.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
    } else {
      const range = document.createRange();
      const probe = document.createRange();
      probe.setStart(anchor.node, anchor.offset);
      probe.collapse(true);
      const target = document.createRange();
      target.setStart(focus.node, focus.offset);
      target.collapse(true);
      if (probe.compareBoundaryPoints(Range.START_TO_START, target) <= 0) {
        range.setStart(anchor.node, anchor.offset);
        range.setEnd(focus.node, focus.offset);
      } else {
        range.setStart(focus.node, focus.offset);
        range.setEnd(anchor.node, anchor.offset);
      }
      native.addRange(range);
    }
  } catch {
    setStatus(
      'The browser selection could not be restored. Click inside the document to continue.',
    );
  }
}

function finishEdit(result: OperationResult, description: string): void {
  if (result.status === 'success') {
    // EditingManager intentionally retains a collapsed selection after replacement;
    // the demo clears it so subsequent keystrokes behave like a normal text editor.
    editor.selection.clear();
    syncDOMSelectionFromEditor();
    setStatus(`${description} · ${result.modificationsExecuted} modification(s)`);
  } else {
    setStatus(`${description} failed: ${result.error?.message ?? result.status}`);
  }
  updateHistoryButtons();
}

function runTextInsertion(text: string, description = 'Text inserted'): void {
  syncEditorSelectionFromDOM();
  finishEdit(editor.insertText(text), description);
}

function runHTMLInsertion(html: string, description = 'Content inserted'): void {
  syncEditorSelectionFromDOM();
  finishEdit(editor.insertHTML(html), description);
}

editorRoot.addEventListener('beforeinput', (event: InputEvent) => {
  syncEditorSelectionFromDOM();

  switch (event.inputType) {
    case 'insertText':
      if (event.data !== null) {
        event.preventDefault();
        runTextInsertion(event.data);
      }
      break;
    case 'insertParagraph':
    case 'insertLineBreak':
      event.preventDefault();
      // A newline is text content here, so replacing an active selection stays atomic.
      runTextInsertion('\n', 'Line break inserted');
      break;
    case 'deleteContentBackward':
      event.preventDefault();
      finishEdit(editor.deleteBackward(), 'Backward deletion');
      break;
    case 'deleteContentForward':
      event.preventDefault();
      finishEdit(editor.deleteForward(), 'Forward deletion');
      break;
    case 'deleteByCut':
    case 'deleteContent':
      event.preventDefault();
      finishEdit(editor.deleteSelection(), 'Selection deleted');
      break;
    case 'insertFromPaste':
      // The clipboard event handler below owns paste so the same payload cannot be inserted twice.
      break;
    case 'historyUndo':
      event.preventDefault();
      undo();
      break;
    case 'historyRedo':
      event.preventDefault();
      redo();
      break;
    default:
      if (/^(insert|delete)/.test(event.inputType)) {
        event.preventDefault();
        setStatus(`Input type “${event.inputType}” is not implemented in this Phase 5 demo.`);
      }
      break;
  }
});

editorRoot.addEventListener('paste', (event: ClipboardEvent) => {
  event.preventDefault();
  syncEditorSelectionFromDOM();
  const html = event.clipboardData?.getData('text/html');
  const text = event.clipboardData?.getData('text/plain');
  if (editor.selection.hasSelection() && text) {
    runTextInsertion(text, 'Pasted text inserted');
  } else if (html) {
    runHTMLInsertion(html, 'Pasted HTML inserted');
  } else if (text) {
    runTextInsertion(text, 'Pasted text inserted');
  }
});

editorRoot.addEventListener('keydown', (event: KeyboardEvent) => {
  const modifier = event.metaKey || event.ctrlKey;
  if (!modifier || event.key.toLowerCase() !== 'z') return;
  event.preventDefault();
  if (event.shiftKey) redo();
  else undo();
});

document.addEventListener('selectionchange', () => {
  if (document.activeElement === editorRoot || editorRoot.contains(document.activeElement)) {
    syncEditorSelectionFromDOM();
  }
});

function undo(): void {
  const changed = editor.undo();
  editor.selection.clear();
  syncDOMSelectionFromEditor();
  setStatus(changed ? 'Last change undone' : 'Nothing to undo');
  updateHistoryButtons();
}

function redo(): void {
  const changed = editor.redo();
  editor.selection.clear();
  syncDOMSelectionFromEditor();
  setStatus(changed ? 'Change restored' : 'Nothing to redo');
  updateHistoryButtons();
}

undoControl.addEventListener('pointerdown', (event) => event.preventDefault());
redoControl.addEventListener('pointerdown', (event) => event.preventDefault());
calloutControl.addEventListener('pointerdown', (event) => event.preventDefault());
emojiControl.addEventListener('pointerdown', (event) => event.preventDefault());
resetControl.addEventListener('pointerdown', (event) => event.preventDefault());

undoControl.addEventListener('click', undo);
redoControl.addEventListener('click', redo);
calloutControl.addEventListener('click', () => {
  runHTMLInsertion(
    '<blockquote><p>Callout inserted through the structural insertion pipeline.</p></blockquote>',
    'Callout inserted',
  );
});
emojiControl.addEventListener('click', () => runTextInsertion(' 🌍', 'Emoji inserted'));
resetControl.addEventListener('click', () => {
  window.location.reload();
});

editorRoot.addEventListener('focus', () => syncEditorSelectionFromDOM());
updateHistoryButtons();
setStatus('Ready · Try editing the sample document');
