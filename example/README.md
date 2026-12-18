# Browser editor example

This is a small browser integration playground for the DOM editing engine. It deliberately focuses on Phase 5 structural editing rather than rich-text formatting.

## Run

From the repository root:

```bash
npm install
npm run example:dev
```

Then open <http://127.0.0.1:5173>.

## Verify

```bash
npm run typecheck:example
npm run example:build
```

## Included interactions

- Native browser selection is synchronized into the engine's caret and selection managers.
- Text input, backward/forward deletion, line breaks, and paste are intercepted through `beforeinput`/clipboard events and routed through editor operations.
- HTML paste and the callout action use the built-in HTML sanitization and structural insertion pipeline.
- Undo/redo uses the transaction-backed history manager.
- The emoji action provides a quick surrogate-pair deletion check.

This demo is intentionally not a full rich-text editor. Formatting commands, toolbar formatting state, and advanced block behaviors belong to Phase 6 and later.


## Markdown lists and multi-cursor demo

- Type `- ` at the beginning of a paragraph to convert it into a bullet list item.
- Press Enter in a non-empty list item to split its text at the caret and create the next item.
- Press Enter in a normal paragraph to split it into two paragraphs at the caret.
- Press Enter in an empty list item to leave the list and continue in a paragraph.
- Press Backspace at the beginning of a list item to merge it into the previous item; press Delete at the end to merge the next item into it.
- Enable **Add cursors**, then Command-click (Mac) or Control-click (Windows/Linux) in the document to add another cursor. The cursor at the clicked location becomes the real/native browser caret; the previous native caret is retained as a simulated pink cursor. Every additional modifier-click adds another simulated cursor and moves the native caret to the new location. Hold the same modifier and drag to create a selection at the newly active cursor; existing simulated selections remain independent. With multi-cursor mode enabled, **Shift + Arrow Left/Right/Up/Down** extends every selection together. Typing replaces each selected range, while Backspace and Delete remove each selected range (or the adjacent character at a collapsed cursor), grouped into one undoable transaction. Overlapping non-empty selections are rejected rather than risking destructive edits. Undo restores deleted text and all original multi-selections; redo reapplies the deletion. Use **Clear cursors** to remove all simulated cursors while keeping the native caret.

The sample HTML is kept as a readable indented template in `main.ts`; the demo strips template indentation/newline whitespace before assigning `innerHTML` so those characters do not become editable text nodes.
