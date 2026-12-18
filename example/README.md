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
