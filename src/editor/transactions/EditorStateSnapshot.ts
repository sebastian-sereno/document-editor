import type { CaretManager } from '../caret/CaretManager.js';
import type { EditorDocument } from '../core/Document.js';
import type { DocumentPosition } from '../core/DocumentPosition.js';
import { replaceChildren } from '../core/replaceChildren.js';
import type { Cursor } from '../cursors/Cursor.js';
import type { CursorManager } from '../cursors/CursorManager.js';
import type { SelectionManager } from '../selection/SelectionManager.js';
import type { DocumentSnapshot } from './DocumentSnapshot.js';
import { captureDocument, restoreDocument, validateDocumentSnapshot } from './DocumentSnapshot.js';
import { capturePosition, type PositionSnapshot, restorePosition } from './PositionSnapshot.js';

export interface CursorPositionSnapshot {
  readonly id: string;
  readonly position: PositionSnapshot;
  readonly selectionAnchor?: PositionSnapshot;
}

export interface EditorStateContext {
  readonly document: EditorDocument;
  readonly caret: CaretManager;
  readonly cursors: CursorManager;
  readonly selection?: SelectionManager;
}

export interface SelectionSnapshot {
  readonly anchor: PositionSnapshot;
  readonly focus: PositionSnapshot;
}

export interface EditorStateSnapshot {
  readonly document: DocumentSnapshot;
  readonly caret: PositionSnapshot;
  readonly cursors: readonly CursorPositionSnapshot[];

  readonly savedCaretPositions?: readonly SavedCaretPositionSnapshot[];
  readonly savedCursorSnapshots?: readonly SavedCursorSnapshot[];

  readonly selection?: SelectionSnapshot | null;
}

export interface SavedCaretPositionSnapshot {
  readonly id: string;
  readonly position: PositionSnapshot;
}

export interface SavedCursorSnapshot {
  readonly id: string;
  readonly cursors: readonly CursorPositionSnapshot[];
}

export function captureEditorState(context: EditorStateContext): EditorStateSnapshot {
  const root = context.document.getRoot();

  const caret = context.caret.get();
  const cursors = context.cursors.getAll();
  const savedCaretPositions = context.caret.getSavedPositions();
  const savedCursorSnapshots = context.cursors.getSavedSnapshots();
  const selection = context.selection?.get();

  return {
    caret: capturePosition(root, caret),

    cursors: cursors.map(({ id, position, selectionAnchor }) => ({
      id,
      position: capturePosition(root, position),
      ...(selectionAnchor ? { selectionAnchor: capturePosition(root, selectionAnchor) } : {}),
    })),

    document: captureDocument(root),

    savedCaretPositions: savedCaretPositions.map(({ id, position }) => ({
      id,
      position: capturePosition(root, position),
    })),

    savedCursorSnapshots: savedCursorSnapshots.map(({ id, snapshot }) => ({
      cursors: snapshot.cursors.map(({ id, position, selectionAnchor }) => ({
        id,
        position: capturePosition(root, position),
        ...(selectionAnchor ? { selectionAnchor: capturePosition(root, selectionAnchor) } : {}),
      })),
      id,
    })),

    ...(context.selection
      ? {
          selection: selection
            ? {
                anchor: capturePosition(root, selection.anchor),
                focus: capturePosition(root, selection.focus),
              }
            : null,
        }
      : {}),
  };
}

function createStagedRoot(root: Node, snapshot: DocumentSnapshot): Node {
  validateDocumentSnapshot(snapshot);

  const stagedRoot = root.cloneNode(false);

  const stagedChildren = snapshot.children.map((child) => child.cloneNode(true));

  replaceChildren(stagedRoot, stagedChildren);

  return stagedRoot;
}

export function restoreEditorState(
  context: EditorStateContext,
  snapshot: EditorStateSnapshot,
): void {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new TypeError('Invalid editor state snapshot.');
  }

  if (!context || !context.document || !context.caret || !context.cursors) {
    throw new TypeError('Invalid editor state context.');
  }

  const root = context.document.getRoot();

  // Stage the complete document independently.
  const stagedRoot = createStagedRoot(root, snapshot.document);

  if (!Array.isArray(snapshot.cursors)) {
    throw new TypeError('Invalid cursor snapshot collection.');
  }

  // Resolve and validate the caret.
  if (snapshot.caret === undefined) {
    throw new TypeError('Invalid caret snapshot.');
  }

  const stagedCaret = restorePosition(stagedRoot, snapshot.caret);

  // Resolve and validate every cursor.
  const stagedCursors: Cursor[] = snapshot.cursors.map((cursor) => {
    if (!cursor || typeof cursor.id !== 'string' || cursor.id.trim().length === 0) {
      throw new TypeError('Invalid cursor ID in snapshot.');
    }

    return {
      id: cursor.id,
      position: restorePosition(stagedRoot, cursor.position),
      ...(cursor.selectionAnchor
        ? { selectionAnchor: restorePosition(stagedRoot, cursor.selectionAnchor) }
        : {}),
    };
  });

  // Reject duplicate IDs.
  const cursorIds = new Set(stagedCursors.map((cursor) => cursor.id));

  if (cursorIds.size !== stagedCursors.length) {
    throw new Error('Duplicate cursor IDs in snapshot.');
  }

  // Prepare live-tree positions before committing.
  // These positions will be resolved again after replacement.
  const liveCaretSnapshot = snapshot.caret;
  const liveCursorSnapshots = snapshot.cursors;

  const savedCaretPositions = snapshot.savedCaretPositions ?? [];
  const savedCursorSnapshots = snapshot.savedCursorSnapshots ?? [];

  assertUniqueIds(savedCaretPositions, 'saved caret');
  assertUniqueIds(savedCursorSnapshots, 'saved cursor snapshot');

  for (const item of savedCursorSnapshots) {
    if (!item || !Array.isArray(item.cursors)) {
      throw new TypeError('Invalid saved cursor snapshot.');
    }

    assertUniqueIds(item.cursors, 'saved cursor');

    for (const cursor of item.cursors) {
      if (!cursor.position) {
        throw new TypeError('Invalid saved cursor position.');
      }
    }
  }

  const restoredSelection = snapshot.selection
    ? {
        anchor: restorePosition(stagedRoot, snapshot.selection.anchor),
        focus: restorePosition(stagedRoot, snapshot.selection.focus),
      }
    : null;

  const stagedSavedCaretPositions = savedCaretPositions.map((item) => ({
    id: item.id,
    position: restorePosition(stagedRoot, item.position),
  }));

  const stagedSavedCursorSnapshots = savedCursorSnapshots.map((item) => ({
    id: item.id,
    snapshot: {
      cursors: item.cursors.map((cursor) => ({
        id: cursor.id,
        position: restorePosition(stagedRoot, cursor.position),
        ...(cursor.selectionAnchor
          ? { selectionAnchor: restorePosition(stagedRoot, cursor.selectionAnchor) }
          : {}),
      })),
    },
  }));

  // Serialize all staged positions before moving the staged children.
  const selectionPositionSnapshots = restoredSelection
    ? {
        anchor: capturePosition(stagedRoot, restoredSelection.anchor),
        focus: capturePosition(stagedRoot, restoredSelection.focus),
      }
    : null;

  const savedCaretPositionSnapshots = stagedSavedCaretPositions.map(({ id, position }) => ({
    id,
    position: capturePosition(stagedRoot, position),
  }));

  const savedCursorPositionSnapshots = stagedSavedCursorSnapshots.map(({ id, snapshot }) => ({
    id,
    snapshot: {
      cursors: snapshot.cursors.map(({ id, position, selectionAnchor }) => ({
        id,
        position: capturePosition(stagedRoot, position),
        ...(selectionAnchor
          ? { selectionAnchor: capturePosition(stagedRoot, selectionAnchor) }
          : {}),
      })),
    },
  }));

  // Commit the document while preserving existing compatible nodes.
  restoreDocument(root, snapshot.document);

  // Resolve positions against the committed document.
  const liveCaret = liveCaretSnapshot ? restorePosition(root, liveCaretSnapshot) : null;

  const liveCursors: Cursor[] = liveCursorSnapshots.map((cursor) => ({
    id: cursor.id,
    position: restorePosition(root, cursor.position),
    ...(cursor.selectionAnchor
      ? { selectionAnchor: restorePosition(root, cursor.selectionAnchor) }
      : {}),
  }));

  if (context.selection) {
    if (selectionPositionSnapshots) {
      context.selection.set(
        restorePosition(root, selectionPositionSnapshots.anchor),
        restorePosition(root, selectionPositionSnapshots.focus),
      );
    } else {
      context.selection.clear();
    }
  }

  // Restore logical editing state.
  if (liveCaret) {
    context.caret.set(liveCaret);
  } else {
    context.caret.clear();
  }

  context.cursors.restoreAll(liveCursors);

  context.caret.restoreSavedPositions(
    savedCaretPositionSnapshots.map(({ id, position }) => ({
      id,
      position: restorePosition(root, position),
    })),
  );

  context.cursors.restoreSavedSnapshots(
    savedCursorPositionSnapshots.map(({ id, snapshot }) => ({
      id,
      snapshot: {
        cursors: snapshot.cursors.map(({ id, position, selectionAnchor }) => ({
          id,
          position: restorePosition(root, position),
          ...(selectionAnchor ? { selectionAnchor: restorePosition(root, selectionAnchor) } : {}),
        })),
      },
    })),
  );
}

function assertUniqueIds(items: readonly { readonly id: string }[], description: string): void {
  if (!Array.isArray(items)) {
    throw new TypeError(`Invalid ${description} collection.`);
  }

  const ids = new Set<string>();

  for (const item of items) {
    if (!item || typeof item.id !== 'string' || item.id.trim().length === 0) {
      throw new TypeError(`Invalid ${description} identifier.`);
    }

    const id = item.id.trim();

    if (ids.has(id)) {
      throw new Error(`Duplicate ${description} identifier "${id}".`);
    }

    ids.add(id);
  }
}
