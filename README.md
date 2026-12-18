# TypeScript DOM Editing Engine

A modular, transaction-aware TypeScript DOM editing engine built around logical document positions, centralized operations, structural editing, and reversible transactions.

The engine is intended to be the editing foundation beneath a browser-based document editor. It owns document mutations and position reconciliation; the UI layer is responsible for translating browser input and native selections into engine operations.

## Core capabilities

- Logical caret, selection, saved-position, and multi-cursor management.
- Centralized operation execution with modification ordering and overlap validation.
- Text insertion, deletion, and replacement.
- Structural range deletion and replacement across text nodes and nested elements.
- Text splitting/merging and node insertion/deletion.
- Explicit node clone/move behavior and `DocumentFragment` insertion.
- Sanitized HTML insertion.
- Transactional commit, rollback, undo, and redo.
- Position reconciliation after mutations, including UTF-16 surrogate-pair deletion.
- Public `Editor` facade for common editing operations.

## Quick start

```ts
import { Editor, createPosition } from '@sebastian-sereno/emmet-dom-reconciler';

const root = document.querySelector<HTMLElement>('#document')!;
const editor = new Editor({ root });

// Put the logical caret at the end of the first text node.
const text = root.firstChild as Text;
editor.caret.set(createPosition(text, text.length));

const result = editor.insertText('Hello');
if (result.status !== 'success') {
  console.error(result.error);
}

editor.undo();
editor.redo();
```

## Browser example

A small interactive browser integration example lives in [`example/`](./example/README.md). It demonstrates native selection synchronization, text input, deletion, paste, structural HTML insertion, and undo/redo.

```bash
npm install
npm run example:dev
```

Open <http://127.0.0.1:5173>.

## Development commands

```bash
npm install
npm run typecheck
npm test
npm run build
npm run typecheck:example
npm run example:build
```

## Architecture

- `Editor` composes the document, caret, cursor, selection, insertion, editing, operation, transaction, and history managers.
- `OperationManager` is the mutation boundary. Operations prepare ordered modifications; the manager executes them inside a transaction and reconciles logical positions.
- `TransactionManager` owns transaction boundaries and snapshots; `HistoryManager` owns committed undo/redo history.
- `InsertionManager` provides convenience methods for text, nodes, fragments, and sanitized HTML.
- `EditingManager` implements user-facing text editing behaviors such as selection replacement and backward/forward deletion.
- `example/` is an integration playground, not part of the published package output.

## Roadmap

- [x] Phase 1 — Core document and logical position model.
- [x] Phase 2 — Caret, cursor, and selection managers.
- [x] Phase 3 — Transaction and history infrastructure.
- [x] Phase 4 — Centralized operation execution and text operations.
- [x] Phase 5 — InsertionManager and structural operations (implementation and regression coverage).
- [ ] Phase 6 — FormattingManager and formatting operations.

Formatting operations are intentionally outside Phase 5. They should be implemented on top of the same operation and transaction infrastructure rather than mutating the DOM independently.

### Text-node normalization during typing

Typing at an element child boundary reuses an adjacent text node where possible. If the insertion point is between two text nodes, the operation inserts into the preceding node and merges the following node into it. This keeps the document from accumulating adjacent text nodes and preserves caret/position mapping, with the change recorded as one undoable operation.


### Browser example interactions

The example supports markdown-style bullet list creation (`- ` at a paragraph start), Enter-to-split list items, Enter-to-exit an empty list item, and multi-cursor insertion. Enable **Add cursors**, Alt-click positions in the editor, then type to insert at all cursors.
