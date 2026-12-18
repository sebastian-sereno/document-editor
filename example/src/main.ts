import { createPosition, type DocumentPosition } from '../../src/editor/core/DocumentPosition.js';
import { Editor } from '../../src/editor/Editor.js';
import type { OperationResult } from '../../src/editor/operations/OperationResult.js';
import { DeleteNodeOperation } from '../../src/editor/operations/structural/DeleteNodeOperation.js';
import './styles.css';

const root = document.querySelector<HTMLElement>('#editor');
const status = document.querySelector<HTMLElement>('#status-message');
const undoButton = document.querySelector<HTMLButtonElement>('#undo-button');
const redoButton = document.querySelector<HTMLButtonElement>('#redo-button');
const calloutButton = document.querySelector<HTMLButtonElement>('#insert-callout-button');
const emojiButton = document.querySelector<HTMLButtonElement>('#insert-emoji-button');
const resetButton = document.querySelector<HTMLButtonElement>('#reset-button');
const multiCursorButton = document.querySelector<HTMLButtonElement>('#multi-cursor-button');
const clearCursorsButton = document.querySelector<HTMLButtonElement>('#clear-cursors-button');

if (
  !root ||
  !status ||
  !undoButton ||
  !redoButton ||
  !calloutButton ||
  !emojiButton ||
  !resetButton ||
  !multiCursorButton ||
  !clearCursorsButton
) {
  throw new Error('The editor demo could not find all required page elements.');
}

const editorRoot = root;
const statusElement = status;
const undoControl = undoButton;
const redoControl = redoButton;
const calloutControl = calloutButton;
const emojiControl = emojiButton;
const resetControl = resetButton;
const multiCursorControl = multiCursorButton;
const clearCursorsControl = clearCursorsButton;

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
  <p>Try typing <code>- </code> at the beginning of a paragraph to start a list. Command-click (Mac) or Control-click (Windows/Linux) to add cursors. The newest cursor is the native caret; earlier cursors remain visible as simulated cursors. Shift + Arrow keys or modifier-drag create independent selections. Arrow keys move every cursor and collapse selections; Option + Left/Right (Mac) skips words; Command + Left/Right moves to the visual line start/end, with Shift extending the selection. Typing, Backspace, and Delete apply to every cursor/selection.</p>
  <p>Changes in this demo are local to the current page session. Reloading restores this sample document.</p>
`;

// Keep the readable, indented template above, but do not turn its formatting
// whitespace into text nodes in the actual editable document.
editorRoot.innerHTML = initialHTML.split(/\n\s+/gi).join('');
const editor = new Editor({ root: editorRoot });
const editorCard = editorRoot.closest<HTMLElement>('.editor-card');
if (!editorCard) throw new Error('The editor card container was not found.');
const cursorOverlay = editorCard as HTMLElement;
let multiCursorMode = false;
let cursorMarkers: HTMLElement[] = [];
let selectionMarkers: HTMLElement[] = [];
let cursorRenderTimer: ReturnType<typeof setTimeout> | null = null;
let dragSelection: { pointerId: number; anchor: DocumentPosition } | null = null;

function setStatus(message: string): void {
  statusElement.textContent = message;
}

function updateHistoryButtons(): void {
  undoControl.disabled = !editor.canUndo();
  redoControl.disabled = !editor.canRedo();
  clearCursorsControl.disabled = editor.cursors.getAll().length === 0;
}

function isInsideEditor(node: Node | null): node is Node {
  return node !== null && (node === editorRoot || editorRoot.contains(node));
}

function syncEditorSelectionFromDOM(): void {
  const native = window.getSelection();
  if (!native || !isInsideEditor(native.anchorNode) || !isInsideEditor(native.focusNode)) return;
  try {
    const anchor = createPosition(native.anchorNode, native.anchorOffset);
    const focus = createPosition(native.focusNode, native.focusOffset);
    editor.caret.set(focus);
    if (native.isCollapsed) editor.selection.clear();
    else editor.selection.set(anchor, focus);
  } catch {
    // Ignore transient browser selections outside valid editor positions.
  }
}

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
    } else if (typeof native.extend === 'function') {
      // collapse() establishes the anchor; extend() preserves backward as
      // well as forward selection direction (Range.setEnd() does not).
      native.collapse(anchor.node, anchor.offset);
      native.extend(focus.node, focus.offset);
    } else {
      const range = document.createRange();
      if (comparePositions(anchor, focus) <= 0) {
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

/**
 * Coalesce secondary carets/selections that occupy overlapping document space.
 * The native caret remains the active representative when it intersects a
 * simulated range; otherwise the first simulated cursor represents the union.
 */
function normalizeOverlappingCursorRanges(): void {
  const nativeSelection = editor.selection.get();
  const nativeAnchor = nativeSelection?.anchor ?? editor.caret.get();
  const nativeFocus = nativeSelection?.focus ?? editor.caret.get();
  const nativeBackward = comparePositions(nativeAnchor, nativeFocus) > 0;
  let [nativeStart, nativeEnd] =
    comparePositions(nativeAnchor, nativeFocus) <= 0
      ? [nativeAnchor, nativeFocus]
      : [nativeFocus, nativeAnchor];
  let nativeChanged = false;

  const overlaps = (
    leftStart: DocumentPosition,
    leftEnd: DocumentPosition,
    rightStart: DocumentPosition,
    rightEnd: DocumentPosition,
  ): boolean =>
    comparePositions(leftStart, rightEnd) <= 0 && comparePositions(rightStart, leftEnd) <= 0;

  const cursors = editor.cursors.getAll().map((cursor) => {
    const anchor = cursor.selectionAnchor ?? cursor.position;
    const focus = cursor.position;
    const backward = comparePositions(anchor, focus) > 0;
    const [start, end] = backward ? [focus, anchor] : [anchor, focus];
    return { backward, end, id: cursor.id, start };
  });
  const removed = new Set<string>();

  // Repeat because merging one range can make it overlap another range that
  // appeared earlier in cursor insertion order.
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const cursor of cursors) {
      if (removed.has(cursor.id) || !overlaps(nativeStart, nativeEnd, cursor.start, cursor.end))
        continue;
      if (comparePositions(cursor.start, nativeStart) < 0) nativeStart = cursor.start;
      if (comparePositions(cursor.end, nativeEnd) > 0) nativeEnd = cursor.end;
      removed.add(cursor.id);
      nativeChanged = true;
      expanded = true;
    }
  }

  const remaining = cursors
    .filter((cursor) => !removed.has(cursor.id))
    .sort((left, right) => comparePositions(left.start, right.start));
  const groups: Array<{
    id: string;
    start: DocumentPosition;
    end: DocumentPosition;
    backward: boolean;
  }> = [];
  for (const cursor of remaining) {
    const previous = groups[groups.length - 1];
    if (previous && overlaps(previous.start, previous.end, cursor.start, cursor.end)) {
      if (comparePositions(cursor.start, previous.start) < 0) previous.start = cursor.start;
      if (comparePositions(cursor.end, previous.end) > 0) previous.end = cursor.end;
      removed.add(cursor.id);
    } else {
      groups.push({ ...cursor });
    }
  }

  for (const group of groups) {
    // Keep the representative cursor's original direction. Sorting ranges is
    // useful for overlap detection, but must not turn a backward selection
    // into a forward one or Shift+Left will shrink it on the next keypress.
    const focus = group.backward ? group.start : group.end;
    const anchor = group.backward ? group.end : group.start;
    editor.cursors.move(group.id, focus);
    editor.cursors.setSelectionAnchor(
      group.id,
      comparePositions(anchor, focus) === 0 ? null : anchor,
    );
  }
  for (const id of removed) editor.cursors.remove(id);

  if (nativeChanged) {
    const focus = nativeBackward ? nativeStart : nativeEnd;
    const anchor = nativeBackward ? nativeEnd : nativeStart;
    editor.caret.set(focus);
    if (comparePositions(anchor, focus) === 0) editor.selection.clear();
    else editor.selection.set(anchor, focus);
    syncDOMSelectionFromEditor();
  }
}

function removeCursorMarkers(): void {
  for (const marker of cursorMarkers) marker.remove();
  for (const marker of selectionMarkers) marker.remove();
  cursorMarkers = [];
  selectionMarkers = [];
}

function renderCursorMarkers(): void {
  normalizeOverlappingCursorRanges();
  removeCursorMarkers();
  const cardRect = cursorOverlay.getBoundingClientRect();
  for (const cursor of editor.cursors.getAll()) {
    try {
      const anchor = cursor.selectionAnchor;
      if (anchor && comparePositions(anchor, cursor.position) !== 0) {
        const selectionRange = document.createRange();
        const [start, end] =
          comparePositions(anchor, cursor.position) < 0
            ? [anchor, cursor.position]
            : [cursor.position, anchor];
        selectionRange.setStart(start.node, start.offset);
        selectionRange.setEnd(end.node, end.offset);
        for (const rect of Array.from(selectionRange.getClientRects())) {
          const highlight = document.createElement('div');
          highlight.className = 'simulated-selection';
          highlight.style.left = `${rect.left - cardRect.left}px`;
          highlight.style.top = `${rect.top - cardRect.top}px`;
          highlight.style.width = `${rect.width}px`;
          highlight.style.height = `${rect.height}px`;
          highlight.contentEditable = 'false';
          highlight.setAttribute('aria-hidden', 'true');
          cursorOverlay.append(highlight);
          selectionMarkers.push(highlight);
        }
      }

      const range = document.createRange();
      range.setStart(cursor.position.node, cursor.position.offset);
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      const marker = document.createElement('div');
      marker.className = 'secondary-cursor';
      marker.setAttribute('aria-label', `Secondary cursor ${cursor.id}`);
      marker.style.left = `${rect.left - cardRect.left}px`;
      marker.style.top = `${rect.top - cardRect.top}px`;
      marker.contentEditable = 'false';
      marker.setAttribute('aria-hidden', 'true');
      cursorOverlay.append(marker);
      cursorMarkers.push(marker);
    } catch {
      // A cursor can briefly be unmappable while the browser is changing selection.
    }
  }
  updateHistoryButtons();
}

/**
 * Repaint simulated carets after the browser has completed DOM/layout work.
 * Structural edits can briefly detach/reinsert nodes; an immediate Range
 * measurement during that window may return an empty rectangle. Render now,
 * on the next frame, and once more after a short settling delay.
 */
function scheduleCursorMarkerRender(): void {
  requestAnimationFrame(() => renderCursorMarkers());
  if (cursorRenderTimer !== null) clearTimeout(cursorRenderTimer);
  cursorRenderTimer = setTimeout(() => {
    cursorRenderTimer = null;
    renderCursorMarkers();
  }, 40);
}

function finishEdit(result: OperationResult, description: string): void {
  if (result.status === 'success') {
    editor.selection.clear();
    syncDOMSelectionFromEditor();
    setStatus(`${description} · ${result.modificationsExecuted} modification(s)`);
  } else {
    setStatus(`${description} failed: ${result.error?.message ?? result.status}`);
  }
  renderCursorMarkers();
  scheduleCursorMarkerRender();
  updateHistoryButtons();
}

function createMultiCursorResult(
  status: OperationResult['status'],
  modificationsExecuted: number,
  startedAt: number,
  error?: Error,
): OperationResult {
  const completedAt = Date.now();
  return {
    id: `multi-cursor-${startedAt.toString(16)}-${completedAt.toString(16)}`,
    modificationsExecuted,
    status,
    type: 'multi-cursor-delete',
    ...(error ? { error } : {}),
    completedAt,
    duration: completedAt - startedAt,
    startedAt,
  };
}

function comparePositions(left: DocumentPosition, right: DocumentPosition): number {
  const leftRange = document.createRange();
  leftRange.setStart(left.node, left.offset);
  leftRange.collapse(true);
  const rightRange = document.createRange();
  rightRange.setStart(right.node, right.offset);
  rightRange.collapse(true);
  return leftRange.compareBoundaryPoints(Range.START_TO_START, rightRange);
}

interface EditTarget {
  readonly id: string;
  readonly anchor: DocumentPosition;
  readonly focus: DocumentPosition;
  readonly start: DocumentPosition;
  readonly end: DocumentPosition;
  readonly isSelection: boolean;
}

function getEditTargets(): EditTarget[] {
  normalizeOverlappingCursorRanges();
  const targets: EditTarget[] = [];
  for (const cursor of editor.cursors.getAll()) {
    const anchor = cursor.selectionAnchor ?? cursor.position;
    const isSelection = comparePositions(anchor, cursor.position) !== 0;
    const [start, end] =
      comparePositions(anchor, cursor.position) <= 0
        ? [anchor, cursor.position]
        : [cursor.position, anchor];
    targets.push({ anchor, end, focus: cursor.position, id: cursor.id, isSelection, start });
  }

  const activeSelection = editor.selection.get();
  const activeFocus = editor.caret.get();
  const activeAnchor = activeSelection?.anchor ?? activeFocus;
  const activeIsSelection = comparePositions(activeAnchor, activeFocus) !== 0;
  const [activeStart, activeEnd] =
    comparePositions(activeAnchor, activeFocus) <= 0
      ? [activeAnchor, activeFocus]
      : [activeFocus, activeAnchor];
  targets.push({
    anchor: activeAnchor,
    end: activeEnd,
    focus: activeFocus,
    id: '__native__',
    isSelection: activeIsSelection,
    start: activeStart,
  });
  return targets;
}

function previousCodePointOffset(value: string, offset: number): number | null {
  if (offset <= 0) return null;
  const last = value.charCodeAt(offset - 1);
  if (last >= 0xdc00 && last <= 0xdfff && offset >= 2) {
    const first = value.charCodeAt(offset - 2);
    if (first >= 0xd800 && first <= 0xdbff) return offset - 2;
  }
  return offset - 1;
}

function nextCodePointOffset(value: string, offset: number): number | null {
  if (offset >= value.length) return null;
  const first = value.charCodeAt(offset);
  if (first >= 0xd800 && first <= 0xdbff && offset + 1 < value.length) {
    const second = value.charCodeAt(offset + 1);
    if (second >= 0xdc00 && second <= 0xdfff) return offset + 2;
  }
  return offset + 1;
}

function adjacentRange(
  position: DocumentPosition,
  direction: 'backward' | 'forward',
): { start: DocumentPosition; end: DocumentPosition } | null {
  const walker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }

  if (direction === 'backward') {
    for (let index = nodes.length - 1; index >= 0; index--) {
      const node = nodes[index]!;
      const nodeStart = createPosition(node, 0);
      if (comparePositions(nodeStart, position) >= 0) continue;
      const offset = node === position.node ? position.offset : node.length;
      const startOffset = previousCodePointOffset(node.data, offset);
      if (startOffset !== null)
        return { end: createPosition(node, offset), start: createPosition(node, startOffset) };
    }
    return null;
  }

  for (const node of nodes) {
    const nodeEnd = createPosition(node, node.length);
    if (comparePositions(nodeEnd, position) <= 0) continue;
    const offset = node === position.node ? position.offset : 0;
    const endOffset = nextCodePointOffset(node.data, offset);
    if (endOffset !== null)
      return { end: createPosition(node, endOffset), start: createPosition(node, offset) };
  }
  return null;
}

function validateNonOverlappingTargets(targets: EditTarget[]): void {
  const ranges = targets
    .filter((target) => target.isSelection)
    .sort((left, right) => comparePositions(left.start, right.start));
  for (let index = 1; index < ranges.length; index++) {
    const previous = ranges[index - 1]!;
    const current = ranges[index]!;
    if (comparePositions(previous.end, current.start) > 0) {
      throw new Error('Multi-selections cannot overlap. Adjust the selections before editing.');
    }
  }

  for (const target of targets) {
    if (target.isSelection) continue;
    if (
      ranges.some(
        (range) =>
          comparePositions(target.focus, range.start) >= 0 &&
          comparePositions(target.focus, range.end) <= 0,
      )
    ) {
      throw new Error(
        'A cursor cannot sit inside another cursor selection. Adjust the selections before editing.',
      );
    }
  }
}

function getListItemBoundary(
  item: HTMLLIElement,
  position: DocumentPosition,
): 'start' | 'end' | null {
  const textNodes = getListItemTextNodes(item);
  if (textNodes.length === 0) return item.contains(position.node) ? 'start' : null;
  const normalized = normalizeListItemTextPosition(item, position);
  const first = textNodes[0]!;
  const last = textNodes[textNodes.length - 1]!;
  if (comparePositions(normalized, createPosition(first, 0)) === 0) return 'start';
  if (comparePositions(normalized, createPosition(last, last.length)) === 0) return 'end';
  return null;
}

function runMultiCursorDeletion(direction: 'backward' | 'forward'): void {
  syncEditorSelectionFromDOM();
  const hasSimulatedCursors = editor.cursors.getAll().length > 0;
  if (!hasSimulatedCursors && !editor.selection.hasSelection()) {
    finishEdit(
      direction === 'backward' ? editor.deleteBackward() : editor.deleteForward(),
      direction === 'backward' ? 'Backward deletion' : 'Forward deletion',
    );
    return;
  }

  const startedAt = Date.now();
  let modificationsExecuted = 0;
  try {
    const targets = getEditTargets()
      .map((target) => {
        if (target.isSelection) return target;
        const item = findClosestListItem(target.focus.node);
        if (item) {
          const boundary = getListItemBoundary(item, target.focus);
          if (
            (direction === 'backward' && boundary === 'start') ||
            (direction === 'forward' && boundary === 'end')
          ) {
            // Keep a boundary caret as a structural edit target. Do not let the
            // generic character-deletion path consume text from another item.
            return { ...target, end: target.focus, isSelection: false, start: target.focus };
          }
        }
        const paragraph = findClosestParagraph(target.focus.node);
        if (paragraph) {
          const boundary = getParagraphBoundary(paragraph, target.focus);
          if (
            (direction === 'backward' && boundary === 'start') ||
            (direction === 'forward' && boundary === 'end')
          ) {
            return { ...target, end: target.focus, isSelection: false, start: target.focus };
          }
        }
        const range = adjacentRange(target.focus, direction);
        return range ? { ...target, end: range.end, isSelection: true, start: range.start } : null;
      })
      .filter((target): target is EditTarget => target !== null);
    validateNonOverlappingTargets(targets);
    editor.beginTransaction();

    for (const target of targets.sort((left, right) => comparePositions(right.start, left.start))) {
      const itemAtCaret = !target.isSelection ? findClosestListItem(target.focus.node) : null;
      if (itemAtCaret) {
        const boundary = getListItemBoundary(itemAtCaret, target.focus);
        if (
          (direction === 'backward' && boundary === 'start') ||
          (direction === 'forward' && boundary === 'end')
        ) {
          const merged = mergeAdjacentListItem(
            itemAtCaret,
            direction,
            target.focus,
            target.id === '__native__' ? undefined : target.id,
            false,
          );
          if (merged) modificationsExecuted++;
          // At a list boundary, never fall through to deleting a character
          // from the preceding/following block when there is no list sibling.
          continue;
        }
      }

      const paragraphAtCaret = !target.isSelection ? findClosestParagraph(target.focus.node) : null;
      if (paragraphAtCaret) {
        const boundary = getParagraphBoundary(paragraphAtCaret, target.focus);
        if (
          (direction === 'backward' && boundary === 'start') ||
          (direction === 'forward' && boundary === 'end')
        ) {
          const merged = mergeAdjacentParagraph(
            paragraphAtCaret,
            direction,
            target.focus,
            target.id === '__native__' ? undefined : target.id,
            false,
          );
          if (merged) modificationsExecuted++;
          continue;
        }
      }

      const normalizedStart = normalizeRangeBoundary(target.start, 'start');
      const normalizedEnd = normalizeRangeBoundary(target.end, 'end');
      const selectedListItem = target.isSelection
        ? findClosestListItem(normalizedStart.node)
        : null;
      const selectionStartsAtItemStart = selectedListItem
        ? getListItemBoundary(selectedListItem, normalizedStart) === 'start'
        : false;
      const selectionEndListItem = target.isSelection
        ? findClosestListItem(normalizedEnd.node)
        : null;
      const selectionEndsAtItemEnd = selectionEndListItem
        ? getListItemBoundary(selectionEndListItem, normalizedEnd) === 'end'
        : false;
      const selectedParagraph = target.isSelection
        ? findClosestParagraph(normalizedStart.node)
        : null;
      const selectionStartsAtParagraphStart = selectedParagraph
        ? getParagraphBoundary(selectedParagraph, normalizedStart) === 'start'
        : false;
      const selectionEndParagraph = target.isSelection
        ? findClosestParagraph(normalizedEnd.node)
        : null;
      const selectionEndsAtParagraphEnd = selectionEndParagraph
        ? getParagraphBoundary(selectionEndParagraph, normalizedEnd) === 'end'
        : false;

      const result = editor.deleteText(normalizedStart, normalizedEnd);
      if (result.status !== 'success')
        throw result.error ?? new Error(`Multi-cursor ${direction} deletion failed.`);
      modificationsExecuted += result.modificationsExecuted;

      if (
        selectedListItem?.isConnected &&
        direction === 'backward' &&
        selectionStartsAtItemStart &&
        selectedListItem !== selectionEndListItem
      ) {
        const firstRemainingText = getListItemTextNodes(selectedListItem)[0];
        const mergePosition = firstRemainingText
          ? createPosition(firstRemainingText, 0)
          : createPosition(selectedListItem, 0);
        if (
          mergeAdjacentListItem(
            selectedListItem,
            'backward',
            mergePosition,
            target.id === '__native__' ? undefined : target.id,
            false,
          )
        )
          modificationsExecuted++;
      } else if (
        direction === 'forward' &&
        selectionEndsAtItemEnd &&
        selectionEndListItem?.isConnected &&
        selectedListItem !== selectionEndListItem
      ) {
        const remaining = getListItemTextNodes(selectionEndListItem);
        const last = remaining[remaining.length - 1];
        const mergePosition = last
          ? createPosition(last, last.length)
          : createPosition(selectionEndListItem, 0);
        if (
          mergeAdjacentListItem(
            selectionEndListItem,
            'forward',
            mergePosition,
            target.id === '__native__' ? undefined : target.id,
            false,
          )
        )
          modificationsExecuted++;
      }

      if (
        selectedParagraph?.isConnected &&
        direction === 'backward' &&
        selectionStartsAtParagraphStart &&
        selectedParagraph !== selectionEndParagraph
      ) {
        const firstRemainingText = getListItemTextNodes(
          selectedParagraph as unknown as HTMLLIElement,
        )[0];
        const mergePosition = firstRemainingText
          ? createPosition(firstRemainingText, 0)
          : createPosition(selectedParagraph, 0);
        if (
          mergeAdjacentParagraph(
            selectedParagraph,
            'backward',
            mergePosition,
            target.id === '__native__' ? undefined : target.id,
            false,
          )
        )
          modificationsExecuted++;
      } else if (
        direction === 'forward' &&
        selectionEndsAtParagraphEnd &&
        selectionEndParagraph?.isConnected &&
        selectedParagraph !== selectionEndParagraph
      ) {
        const remaining = getListItemTextNodes(selectionEndParagraph as unknown as HTMLLIElement);
        const last = remaining[remaining.length - 1];
        const mergePosition = last
          ? createPosition(last, last.length)
          : createPosition(selectionEndParagraph, 0);
        if (
          mergeAdjacentParagraph(
            selectionEndParagraph,
            'forward',
            mergePosition,
            target.id === '__native__' ? undefined : target.id,
            false,
          )
        )
          modificationsExecuted++;
      }

      if (selectedListItem?.isConnected && selectedListItem.textContent === '') {
        const emptyText = ensureListItemHasEditableText(selectedListItem);
        const emptyPosition = createPosition(emptyText, 0);
        if (target.id === '__native__') editor.caret.set(emptyPosition);
        else {
          editor.cursors.move(target.id, emptyPosition);
          editor.cursors.setSelectionAnchor(target.id, null);
        }
      }
    }

    if (modificationsExecuted > 0) {
      for (const cursor of editor.cursors.getAll())
        editor.cursors.setSelectionAnchor(cursor.id, null);
      editor.selection.clear();
      editor.commitTransaction();
    } else editor.rollbackTransaction();
    finishEdit(
      createMultiCursorResult('success', modificationsExecuted, startedAt),
      direction === 'backward'
        ? 'Backward deletion at multiple selections/cursors'
        : 'Forward deletion at multiple selections/cursors',
    );
  } catch (cause) {
    if (editor.transactions.hasActiveTransaction()) {
      try {
        editor.rollbackTransaction();
      } catch {
        /* preserve original error */
      }
    }
    const error = cause instanceof Error ? cause : new Error(String(cause));
    finishEdit(
      createMultiCursorResult('failed', modificationsExecuted, startedAt, error),
      'Multi-cursor deletion',
    );
  }
}

function runTextInsertion(text: string, description = 'Text inserted'): void {
  syncEditorSelectionFromDOM();
  const hasSimulatedCursors = editor.cursors.getAll().length > 0;
  if (!hasSimulatedCursors) {
    finishEdit(editor.insertText(text), description);
    return;
  }

  const startedAt = Date.now();
  let modificationsExecuted = 0;
  try {
    const targets = getEditTargets();
    validateNonOverlappingTargets(targets);
    editor.beginTransaction();
    for (const target of targets.sort((left, right) => comparePositions(right.start, left.start))) {
      const result = target.isSelection
        ? editor.replaceText(target.start, target.end, text)
        : editor.insertTextAt(target.focus, text);
      if (result.status !== 'success')
        throw result.error ?? new Error('Multi-cursor insertion failed.');
      modificationsExecuted += result.modificationsExecuted;
    }
    for (const cursor of editor.cursors.getAll())
      editor.cursors.setSelectionAnchor(cursor.id, null);
    editor.selection.clear();
    editor.commitTransaction();
    finishEdit(
      createMultiCursorResult('success', modificationsExecuted, startedAt),
      `${description} at multiple selections/cursors`,
    );
  } catch (cause) {
    if (editor.transactions.hasActiveTransaction()) {
      try {
        editor.rollbackTransaction();
      } catch {
        /* preserve original error */
      }
    }
    const error = cause instanceof Error ? cause : new Error(String(cause));
    finishEdit(
      createMultiCursorResult('failed', modificationsExecuted, startedAt, error),
      'Multi-cursor insertion',
    );
  }
}

function runHTMLInsertion(html: string, description = 'Content inserted'): void {
  syncEditorSelectionFromDOM();
  finishEdit(editor.insertHTML(html), description);
}

function firstTextPosition(node: Node): DocumentPosition {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const text = walker.nextNode();
  return text ? createPosition(text, 0) : createPosition(node, 0);
}

function getListItemTextNodes(item: HTMLLIElement): Text[] {
  const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  return nodes;
}

function ensureListItemHasEditableText(item: HTMLLIElement): Text {
  let existing = getListItemTextNodes(item)[0];
  if (item.textContent === '' && !item.querySelector('br')) {
    const lineBreak = document.createElement('br');
    const insertedBreak = editor.insertNodeAt(
      createPosition(item, item.childNodes.length),
      lineBreak,
      { mode: 'move' },
    );
    if (insertedBreak.status !== 'success') {
      throw new Error(insertedBreak.error?.message ?? 'Unable to preserve the empty list item.');
    }
  }
  if (existing) return existing;
  existing = document.createTextNode('');
  const insertedText = editor.insertNodeAt(createPosition(item, item.childNodes.length), existing, {
    mode: 'move',
  });
  if (insertedText.status !== 'success') {
    throw new Error(insertedText.error?.message ?? 'Unable to preserve the empty list item.');
  }
  return existing;
}

function deleteStructuralNode(node: Node): void {
  const result = editor.operations.execute(new DeleteNodeOperation(node));
  if (result.status !== 'success') {
    throw new Error(result.error?.message ?? 'Unable to remove the structural node.');
  }
}

/**
 * Keep simulated cursors attached to renderable text positions when a block is
 * merged into one of its siblings. DeleteNodeOperation correctly reconciles
 * positions that point into a removed node, but its generic fallback is an
 * element boundary. A collapsed Range at that boundary has no reliable visual
 * rectangle in every browser, so resolve those positions to text before the
 * source block is emptied and removed.
 */
function reconcileCursorsBeforeBlockMerge(source: HTMLElement, destination: HTMLElement): void {
  const destinationWalker = document.createTreeWalker(destination, NodeFilter.SHOW_TEXT);
  const destinationTexts: Text[] = [];
  let destinationText = destinationWalker.nextNode();
  while (destinationText) {
    destinationTexts.push(destinationText as Text);
    destinationText = destinationWalker.nextNode();
  }

  const sourceWalker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
  const sourceTexts: Text[] = [];
  let sourceText = sourceWalker.nextNode();
  while (sourceText) {
    sourceTexts.push(sourceText as Text);
    sourceText = sourceWalker.nextNode();
  }

  const fallback =
    destinationTexts.length > 0
      ? createPosition(
          destinationTexts[destinationTexts.length - 1]!,
          destinationTexts[destinationTexts.length - 1]!.length,
        )
      : createPosition(destination, destination.childNodes.length);

  for (const cursor of editor.cursors.getAll()) {
    if (cursor.position.node === source || source.contains(cursor.position.node)) {
      const position =
        sourceTexts.length > 0 ? normalizeContainerTextPosition(source, cursor.position) : fallback;
      editor.cursors.move(cursor.id, position);
    }

    if (
      cursor.selectionAnchor &&
      (cursor.selectionAnchor.node === source || source.contains(cursor.selectionAnchor.node))
    ) {
      const anchor =
        sourceTexts.length > 0
          ? normalizeContainerTextPosition(source, cursor.selectionAnchor)
          : fallback;
      editor.cursors.setSelectionAnchor(cursor.id, anchor);
    }
  }
}

function normalizeRangeBoundary(
  position: DocumentPosition,
  bias: 'start' | 'end',
): DocumentPosition {
  if (position.node.nodeType === Node.TEXT_NODE) {
    const text = position.node as Text;
    return createPosition(text, Math.min(position.offset, text.length));
  }

  const walker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  if (nodes.length === 0) throw new Error('The selection does not contain editable text.');

  if (bias === 'start') {
    for (const text of nodes) {
      const textStart = createPosition(text, 0);
      const textEnd = createPosition(text, text.length);
      if (comparePositions(position, textStart) <= 0) return textStart;
      if (comparePositions(position, textEnd) <= 0) return textEnd;
    }
    const last = nodes[nodes.length - 1]!;
    return createPosition(last, last.length);
  }

  for (let index = nodes.length - 1; index >= 0; index--) {
    const text = nodes[index]!;
    const textStart = createPosition(text, 0);
    const textEnd = createPosition(text, text.length);
    if (comparePositions(position, textEnd) >= 0) return textEnd;
    if (comparePositions(position, textStart) >= 0) return textStart;
  }
  return createPosition(nodes[0]!, 0);
}

function getParagraphBoundary(
  paragraph: HTMLParagraphElement,
  position: DocumentPosition,
): 'start' | 'end' | null {
  const textNodes: Text[] = [];
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    textNodes.push(current as Text);
    current = walker.nextNode();
  }
  if (textNodes.length === 0) return paragraph.contains(position.node) ? 'start' : null;
  const normalized = normalizeContainerTextPosition(paragraph, position);
  const first = textNodes[0]!;
  const last = textNodes[textNodes.length - 1]!;
  if (comparePositions(normalized, createPosition(first, 0)) === 0) return 'start';
  if (comparePositions(normalized, createPosition(last, last.length)) === 0) return 'end';
  return null;
}

function mergeAdjacentParagraph(
  paragraph: HTMLParagraphElement,
  direction: 'backward' | 'forward',
  caretOverride?: DocumentPosition,
  cursorId?: string,
  manageTransaction = true,
): boolean {
  const parent = paragraph.parentNode;
  if (!parent) return false;
  const siblings = Array.from(parent.children).filter(
    (node): node is HTMLElement => node instanceof HTMLElement,
  );
  const index = siblings.indexOf(paragraph);
  const adjacent = direction === 'backward' ? siblings[index - 1] : siblings[index + 1];
  if (!(adjacent instanceof HTMLParagraphElement)) return false;

  const boundary = getParagraphBoundary(paragraph, caretOverride ?? editor.caret.get());
  if (boundary !== (direction === 'backward' ? 'start' : 'end')) return false;

  const destination = direction === 'backward' ? adjacent : paragraph;
  const source = direction === 'backward' ? paragraph : adjacent;
  const destinationText = getListItemTextNodes(destination as unknown as HTMLLIElement);
  const lastText = destinationText[destinationText.length - 1];
  const caretTarget = lastText
    ? createPosition(lastText, lastText.length)
    : createPosition(destination, destination.childNodes.length);

  try {
    if (manageTransaction) editor.beginTransaction();
    reconcileCursorsBeforeBlockMerge(source, destination);
    while (source.firstChild) {
      const inserted = editor.insertNodeAt(
        createPosition(destination, destination.childNodes.length),
        source.firstChild,
        { mode: 'move' },
      );
      if (inserted.status !== 'success')
        throw new Error(inserted.error?.message ?? 'Unable to merge paragraph content.');
    }
    deleteStructuralNode(source);
    if (manageTransaction) editor.commitTransaction();
    if (cursorId) {
      editor.cursors.move(cursorId, caretTarget);
      editor.cursors.setSelectionAnchor(cursorId, null);
    } else {
      editor.caret.set(caretTarget);
      editor.selection.clear();
      syncDOMSelectionFromEditor();
    }
    setStatus('Merged with the adjacent paragraph');
    updateHistoryButtons();
    return true;
  } catch (error) {
    if (manageTransaction) {
      try {
        editor.rollbackTransaction();
      } catch {
        /* preserve original error */
      }
      setStatus(
        `Paragraph merge failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
    throw error;
  }
}

/**
 * The structural range operations deliberately accept text-node boundaries
 * only. Browser selections can, however, report an element boundary (for
 * example, the start of an <li>). Convert that boundary to the nearest text
 * position inside the list item before asking the editing engine to split it.
 */
function normalizeContainerTextPosition(
  container: Element,
  position: DocumentPosition,
): DocumentPosition {
  if (position.node.nodeType === Node.TEXT_NODE && container.contains(position.node)) {
    const text = position.node as Text;
    return createPosition(text, Math.min(position.offset, text.length));
  }

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  if (nodes.length === 0) throw new Error('The editable block does not contain text.');

  for (const text of nodes) {
    const start = createPosition(text, 0);
    const end = createPosition(text, text.length);
    if (comparePositions(position, start) <= 0) return start;
    // A browser element-boundary position inside this text run is normalized
    // to its end. Text-node positions are handled exactly above.
    if (comparePositions(position, end) <= 0) return end;
  }

  const last = nodes[nodes.length - 1]!;
  return createPosition(last, last.length);
}

function normalizeListItemTextPosition(
  item: HTMLLIElement,
  position: DocumentPosition,
): DocumentPosition {
  return normalizeContainerTextPosition(item, position);
}

function findClosestListItem(node: Node): HTMLLIElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest('li') ?? null;
}

function findClosestParagraph(node: Node): HTMLParagraphElement | null {
  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return element?.closest('p') ?? null;
}

function convertMarkdownListTrigger(textNode: Text): boolean {
  const caret = editor.caret.get();
  if (caret.node !== textNode || caret.offset !== 1 || textNode.data !== '-') return false;
  const paragraph = findClosestParagraph(textNode);
  const parent = paragraph?.parentNode;
  if (
    !paragraph ||
    !parent ||
    (paragraph.parentNode !== editorRoot && !editorRoot.contains(paragraph))
  )
    return false;

  const list = document.createElement('ul');
  const item = document.createElement('li');
  const content = paragraph.cloneNode(true) as HTMLParagraphElement;
  const clonedText = content.firstChild;
  if (clonedText?.nodeType === Node.TEXT_NODE && (clonedText.textContent ?? '').startsWith('-')) {
    clonedText.textContent = (clonedText.textContent ?? '').slice(1);
  }
  while (content.firstChild) item.append(content.firstChild);
  list.append(item);
  const parentIndex = Array.prototype.indexOf.call(parent.childNodes, paragraph) as number;

  try {
    editor.beginTransaction();
    const inserted = editor.insertNodeAt(createPosition(parent, parentIndex), list, {
      mode: 'move',
    });
    if (inserted.status !== 'success')
      throw new Error(inserted.error?.message ?? 'Unable to create list.');
    deleteStructuralNode(paragraph);
    editor.commitTransaction();
    editor.caret.set(firstTextPosition(item));
    syncDOMSelectionFromEditor();
    setStatus('Started a bullet list');
    updateHistoryButtons();
    return true;
  } catch (error) {
    try {
      editor.rollbackTransaction();
    } catch {
      /* transaction already closed */
    }
    setStatus(`List conversion failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

function splitListItem(
  item: HTMLLIElement,
  caret: DocumentPosition,
  manageTransaction = true,
): DocumentPosition | null {
  const list = item.parentElement;
  const outerParent = list?.parentNode;
  if (!list || !outerParent) return null;

  try {
    const start = normalizeListItemTextPosition(item, caret);
    const textNodes = getListItemTextNodes(item);
    const lastText = textNodes[textNodes.length - 1];
    if (!lastText) throw new Error('The list item does not contain editable text.');
    const end = createPosition(lastText, lastText.length);
    const itemIndex = Array.prototype.indexOf.call(list.childNodes, item) as number;
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    const remainder = range.cloneContents();
    const nextItem = document.createElement('li');
    nextItem.append(remainder);

    if (manageTransaction) editor.beginTransaction();
    const inserted = editor.insertNodeAt(createPosition(list, itemIndex + 1), nextItem, {
      mode: 'move',
    });
    if (inserted.status !== 'success')
      throw new Error(inserted.error?.message ?? 'Unable to create the next list item.');
    const removed = editor.deleteRange(start, end);
    if (removed.status !== 'success')
      throw new Error(removed.error?.message ?? 'Unable to split the list item.');
    if (manageTransaction) editor.commitTransaction();
    const nextPosition = firstTextPosition(nextItem);
    editor.caret.set(nextPosition);
    editor.selection.clear();
    syncDOMSelectionFromEditor();
    setStatus('Created a new list item');
    updateHistoryButtons();
    return nextPosition;
  } catch (error) {
    if (manageTransaction) {
      try {
        editor.rollbackTransaction();
      } catch {
        /* transaction already closed */
      }
    } else {
      throw error;
    }
    setStatus(`List item split failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function splitParagraph(
  paragraph: HTMLParagraphElement,
  caret: DocumentPosition,
  manageTransaction = true,
): DocumentPosition | null {
  const parent = paragraph.parentNode;
  if (!parent) return null;

  try {
    const start = normalizeContainerTextPosition(paragraph, caret);
    const textNodes = getListItemTextNodes(paragraph as unknown as HTMLLIElement);
    const lastText = textNodes[textNodes.length - 1];
    if (!lastText) throw new Error('The paragraph does not contain editable text.');
    const end = createPosition(lastText, lastText.length);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);

    const nextParagraph = paragraph.cloneNode(false) as HTMLParagraphElement;
    nextParagraph.append(range.cloneContents());
    const paragraphIndex = Array.prototype.indexOf.call(parent.childNodes, paragraph) as number;

    if (manageTransaction) editor.beginTransaction();
    const inserted = editor.insertNodeAt(
      createPosition(parent, paragraphIndex + 1),
      nextParagraph,
      { mode: 'move' },
    );
    if (inserted.status !== 'success')
      throw new Error(inserted.error?.message ?? 'Unable to create the next paragraph.');
    const removed = editor.deleteRange(start, end);
    if (removed.status !== 'success')
      throw new Error(removed.error?.message ?? 'Unable to split the paragraph.');
    if (manageTransaction) editor.commitTransaction();

    const nextPosition = firstTextPosition(nextParagraph);
    editor.caret.set(nextPosition);
    editor.selection.clear();
    syncDOMSelectionFromEditor();
    setStatus('Split the paragraph');
    updateHistoryButtons();
    return nextPosition;
  } catch (error) {
    if (manageTransaction) {
      try {
        editor.rollbackTransaction();
      } catch {
        /* transaction already closed */
      }
    } else {
      throw error;
    }
    setStatus(`Paragraph split failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Apply Enter independently at every native/simulated caret. Process targets
 * from right to left so a later split cannot invalidate an earlier DOM point.
 * Structural helpers join this transaction; only this function commits it, so
 * the complete multi-cursor edit is represented by one history entry.
 */
function splitAtAllCursors(): void {
  const targets = getEditTargets();
  validateNonOverlappingTargets(targets);
  const nextPositions = new Map<string, DocumentPosition>();

  try {
    editor.beginTransaction();
    for (const target of [...targets].sort((left, right) =>
      comparePositions(right.focus, left.focus),
    )) {
      const item = findClosestListItem(target.focus.node);
      const paragraph = findClosestParagraph(target.focus.node);
      let nextPosition: DocumentPosition | null = null;

      if (item && item.textContent?.trim() === '' && !target.isSelection) {
        exitEmptyListItem(item, false);
        nextPosition = editor.caret.get();
      } else if (item) {
        nextPosition = splitListItem(item, target.focus, false);
      } else if (paragraph) {
        nextPosition = splitParagraph(paragraph, target.focus, false);
      } else {
        const inserted = editor.insertTextAt(target.focus, '\n');
        if (inserted.status !== 'success')
          throw inserted.error ?? new Error('Unable to insert a line break.');
        nextPosition = target.focus;
      }

      if (!nextPosition) throw new Error('Unable to split the block at one of the cursors.');
      nextPositions.set(target.id, nextPosition);
    }

    for (const cursor of editor.cursors.getAll()) {
      const position = nextPositions.get(cursor.id);
      if (position) editor.cursors.move(cursor.id, position);
      editor.cursors.setSelectionAnchor(cursor.id, null);
    }
    const activePosition = nextPositions.get('__native__');
    if (activePosition) editor.caret.set(activePosition);
    editor.selection.clear();
    editor.commitTransaction();
    syncDOMSelectionFromEditor();
    renderCursorMarkers();
    scheduleCursorMarkerRender();
    setStatus(`Split ${targets.length} block(s) at multiple cursors`);
    updateHistoryButtons();
  } catch (cause) {
    if (editor.transactions.hasActiveTransaction()) {
      try {
        editor.rollbackTransaction();
      } catch {
        /* preserve original error */
      }
    }
    const error = cause instanceof Error ? cause : new Error(String(cause));
    setStatus(`Multi-cursor Enter failed: ${error.message}`);
    renderCursorMarkers();
  }
}

function mergeAdjacentListItem(
  item: HTMLLIElement,
  direction: 'backward' | 'forward',
  caretOverride?: DocumentPosition,
  cursorId?: string,
  manageTransaction = true,
): boolean {
  const list = item.parentElement;
  if (!list || (list.tagName !== 'UL' && list.tagName !== 'OL')) return false;
  const itemIndex = Array.prototype.indexOf.call(list.children, item) as number;
  const adjacent =
    direction === 'backward'
      ? list.children.item(itemIndex - 1)
      : list.children.item(itemIndex + 1);
  if (!(adjacent instanceof HTMLLIElement)) return false;

  const currentTextNodes = getListItemTextNodes(item);
  const rawCaret = caretOverride ?? editor.caret.get();
  const caret =
    currentTextNodes.length > 0 ? normalizeListItemTextPosition(item, rawCaret) : rawCaret;
  if (direction === 'backward') {
    const first = currentTextNodes[0];
    if (first && comparePositions(caret, createPosition(first, 0)) !== 0) return false;
    if (!first && (item.textContent?.length || !item.contains(caret.node))) return false;
  } else {
    const last = currentTextNodes[currentTextNodes.length - 1];
    if (last && comparePositions(caret, createPosition(last, last.length)) !== 0) return false;
    if (!last && (item.textContent?.length || !item.contains(caret.node))) return false;
  }

  const destination = direction === 'backward' ? adjacent : item;
  const source = direction === 'backward' ? item : adjacent;
  const destinationTextNodes = getListItemTextNodes(destination);
  const originalLastText = destinationTextNodes[destinationTextNodes.length - 1];
  const originalCaret = originalLastText
    ? createPosition(originalLastText, originalLastText.length)
    : null;

  try {
    if (manageTransaction) editor.beginTransaction();
    reconcileCursorsBeforeBlockMerge(source, destination);
    while (source.firstChild) {
      const child = source.firstChild;
      const inserted = editor.insertNodeAt(
        createPosition(destination, destination.childNodes.length),
        child,
        { mode: 'move' },
      );
      if (inserted.status !== 'success')
        throw new Error(inserted.error?.message ?? 'Unable to merge list item content.');
    }

    deleteStructuralNode(source);
    if (manageTransaction) editor.commitTransaction();

    const destinationNodesAfter = getListItemTextNodes(destination);
    const firstTextAfterMerge = destinationNodesAfter[0];
    const target =
      originalCaret ??
      (firstTextAfterMerge
        ? createPosition(firstTextAfterMerge, 0)
        : createPosition(destination, destination.childNodes.length));
    if (cursorId) {
      editor.cursors.move(cursorId, target);
      editor.cursors.setSelectionAnchor(cursorId, null);
    } else {
      editor.caret.set(target);
      editor.selection.clear();
      syncDOMSelectionFromEditor();
    }
    renderCursorMarkers();
    scheduleCursorMarkerRender();
    setStatus(
      direction === 'backward'
        ? 'Merged with the previous list item'
        : 'Merged with the next list item',
    );
    updateHistoryButtons();
    return true;
  } catch (error) {
    if (manageTransaction) {
      try {
        editor.rollbackTransaction();
      } catch {
        /* transaction already closed */
      }
      setStatus(
        `List item merge failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
    throw error;
  }
}

function exitEmptyListItem(item: HTMLLIElement, manageTransaction = true): void {
  const list = item.parentElement;
  const outerParent = list?.parentNode;
  if (!list || !outerParent) return;
  const listIndex = Array.prototype.indexOf.call(outerParent.childNodes, list) as number;
  const paragraph = document.createElement('p');
  try {
    if (manageTransaction) editor.beginTransaction();
    const inserted = editor.insertNodeAt(createPosition(outerParent, listIndex + 1), paragraph, {
      mode: 'move',
    });
    if (inserted.status !== 'success')
      throw new Error(inserted.error?.message ?? 'Unable to exit the list.');
    deleteStructuralNode(item);
    if (list.childNodes.length === 0) {
      deleteStructuralNode(list);
    }
    if (manageTransaction) editor.commitTransaction();
    editor.caret.set(createPosition(paragraph, 0));
    editor.selection.clear();
    syncDOMSelectionFromEditor();
    setStatus('Exited the bullet list');
    updateHistoryButtons();
  } catch (error) {
    if (manageTransaction) {
      try {
        editor.rollbackTransaction();
      } catch {
        /* transaction already closed */
      }
    } else {
      throw error;
    }
    setStatus(`Could not exit the list: ${error instanceof Error ? error.message : String(error)}`);
  }
}

editorRoot.addEventListener('beforeinput', (event: InputEvent) => {
  syncEditorSelectionFromDOM();
  const caret = editor.caret.get();

  if (
    event.inputType === 'insertText' &&
    event.data === ' ' &&
    caret.node.nodeType === Node.TEXT_NODE
  ) {
    const text = caret.node as Text;
    if (text.data === '-' && caret.offset === 1 && findClosestParagraph(text)) {
      event.preventDefault();
      convertMarkdownListTrigger(text);
      return;
    }
  }

  if (event.inputType === 'insertParagraph' || event.inputType === 'insertLineBreak') {
    if (event.inputType === 'insertParagraph' && editor.cursors.getAll().length > 0) {
      event.preventDefault();
      splitAtAllCursors();
      return;
    }
    const item = findClosestListItem(caret.node);
    if (item && event.inputType === 'insertParagraph') {
      event.preventDefault();
      if (item.textContent?.trim() === '') exitEmptyListItem(item);
      else splitListItem(item, caret);
      return;
    }
    const paragraph = findClosestParagraph(caret.node);
    if (paragraph && event.inputType === 'insertParagraph') {
      event.preventDefault();
      splitParagraph(paragraph, caret);
      return;
    }
    event.preventDefault();
    runTextInsertion('\n', 'Line break inserted');
    return;
  }

  switch (event.inputType) {
    case 'insertText':
      if (event.data !== null) {
        event.preventDefault();
        runTextInsertion(event.data);
      }
      break;
    case 'deleteContentBackward':
      event.preventDefault();
      if (editor.cursors.getAll().length > 0 || editor.selection.hasSelection())
        runMultiCursorDeletion('backward');
      else finishEdit(editor.deleteBackward(), 'Backward deletion');
      break;
    case 'deleteContentForward':
      event.preventDefault();
      if (editor.cursors.getAll().length > 0 || editor.selection.hasSelection())
        runMultiCursorDeletion('forward');
      else finishEdit(editor.deleteForward(), 'Forward deletion');
      break;
    case 'deleteByCut':
    case 'deleteContent':
      event.preventDefault();
      if (editor.cursors.getAll().length > 0 || editor.selection.hasSelection())
        runMultiCursorDeletion('backward');
      else finishEdit(editor.deleteSelection(), 'Selection deleted');
      break;
    case 'insertFromPaste':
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
  if (editor.selection.hasSelection() && text) runTextInsertion(text, 'Pasted text inserted');
  else if (html) runHTMLInsertion(html, 'Pasted HTML inserted');
  else if (text) runTextInsertion(text, 'Pasted text inserted');
});

interface VisualCaretStop {
  readonly position: DocumentPosition;
  readonly x: number;
  readonly y: number;
}

function getVisualCaretStops(): VisualCaretStop[] {
  const stops: VisualCaretStop[] = [];
  for (const text of getTextNodes()) {
    for (let offset = 0; offset < text.length; ) {
      const nextOffset = nextCodePointOffset(text.data, offset);
      if (nextOffset === null) break;
      const range = document.createRange();
      range.setStart(text, offset);
      range.setEnd(text, nextOffset);
      for (const rect of Array.from(range.getClientRects())) {
        if (rect.height <= 0) continue;
        stops.push({ position: createPosition(text, offset), x: rect.left, y: rect.top });
        stops.push({ position: createPosition(text, nextOffset), x: rect.right, y: rect.top });
      }
      offset = nextOffset;
    }
  }

  // Empty blocks (especially empty list items) still need a vertical caret stop.
  for (const block of Array.from(
    editorRoot.querySelectorAll<HTMLElement>('p, li, h1, h2, h3, h4, h5, h6, blockquote, pre'),
  )) {
    if (block.textContent !== '') continue;
    const rect = block.getBoundingClientRect();
    if (rect.height > 0)
      stops.push({ position: createPosition(block, 0), x: rect.left, y: rect.top });
  }
  return stops;
}

function getCollapsedCaretRect(position: DocumentPosition): DOMRect | null {
  const range = document.createRange();
  range.setStart(position.node, position.offset);
  range.collapse(true);
  const rects = Array.from(range.getClientRects());
  const rect = rects[0] ?? range.getBoundingClientRect();
  return rect && rect.height > 0 ? rect : null;
}

function movePosition(
  position: DocumentPosition,
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown',
): DocumentPosition {
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const stops = getVisualCaretStops();
    if (stops.length === 0) return position;
    const caretRect = getCollapsedCaretRect(position);
    let currentStop: VisualCaretStop | undefined;
    if (caretRect) {
      currentStop = stops.reduce((best, candidate) => {
        const bestDistance =
          Math.abs(best.y - caretRect.top) * 4 + Math.abs(best.x - caretRect.left);
        const candidateDistance =
          Math.abs(candidate.y - caretRect.top) * 4 + Math.abs(candidate.x - caretRect.left);
        return candidateDistance < bestDistance ? candidate : best;
      });
    } else {
      const exact = stops.find((stop) => comparePositions(stop.position, position) === 0);
      currentStop =
        exact ??
        stops.reduce(
          (best, candidate) =>
            comparePositions(candidate.position, position) <= 0 &&
            comparePositions(candidate.position, best.position) > 0
              ? candidate
              : best,
          stops[0]!,
        );
    }

    const lines: Array<{ y: number; stops: VisualCaretStop[] }> = [];
    for (const stop of [...stops].sort((left, right) => left.y - right.y || left.x - right.x)) {
      let line = lines.find((candidate) => Math.abs(candidate.y - stop.y) <= 2);
      if (!line) {
        line = { stops: [], y: stop.y };
        lines.push(line);
      }
      line.stops.push(stop);
    }
    lines.sort((left, right) => left.y - right.y);
    const currentLineIndex = lines.findIndex((line) => line.stops.includes(currentStop!));
    if (currentLineIndex < 0) return position;
    const targetLine = lines[currentLineIndex + (key === 'ArrowUp' ? -1 : 1)];
    if (!targetLine) return position;
    const desiredX = caretRect?.left ?? currentStop.x;
    const nearest = targetLine.stops.reduce(
      (best, candidate) =>
        Math.abs(candidate.x - desiredX) < Math.abs(best.x - desiredX) ? candidate : best,
      targetLine.stops[0]!,
    );
    return nearest.position;
  }

  // Navigate by rendered caret stops rather than raw UTF-16 offsets. At a
  // wrapped-line boundary, the DOM offset is shared by the end of one visual
  // line and the start of the next; stepping a character offset here skips a
  // visible character. The measured stops preserve that visual distinction.
  const visualStops = getVisualCaretStops();
  if (visualStops.length > 0) {
    const ordered = [...visualStops].sort((left, right) => left.y - right.y || left.x - right.x);
    const caretRect = getCollapsedCaretRect(position);
    let currentIndex = -1;
    if (caretRect) {
      let bestDistance = Number.POSITIVE_INFINITY;
      for (let index = 0; index < ordered.length; index++) {
        const stop = ordered[index]!;
        const distance = Math.abs(stop.y - caretRect.top) * 4 + Math.abs(stop.x - caretRect.left);
        if (distance < bestDistance) {
          bestDistance = distance;
          currentIndex = index;
        }
      }
    } else {
      currentIndex = ordered.findIndex((stop) => comparePositions(stop.position, position) === 0);
    }

    if (currentIndex >= 0) {
      const step = key === 'ArrowLeft' ? -1 : 1;
      for (let index = currentIndex + step; index >= 0 && index < ordered.length; index += step) {
        const candidate = ordered[index]!;
        if (comparePositions(candidate.position, position) !== 0) return candidate.position;
      }
      return position;
    }
  }

  const walker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }

  if (key === 'ArrowLeft') {
    for (let index = nodes.length - 1; index >= 0; index--) {
      const node = nodes[index]!;
      if (comparePositions(createPosition(node, 0), position) > 0) continue;
      const offset = node === position.node ? position.offset : node.length;
      const previous = previousCodePointOffset(node.data, offset);
      if (previous !== null) return createPosition(node, previous);
    }
    return position;
  }

  for (const node of nodes) {
    if (comparePositions(createPosition(node, node.length), position) < 0) continue;
    const offset = node === position.node ? position.offset : 0;
    const next = nextCodePointOffset(node.data, offset);
    if (next !== null) return createPosition(node, next);
  }
  return position;
}

type NavigationKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

function getTextNodes(): Text[] {
  const walker = document.createTreeWalker(editorRoot, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  return nodes;
}

function getLinearTextOffset(position: DocumentPosition, nodes: Text[]): number {
  let total = 0;
  for (const node of nodes) {
    if (node === position.node) return total + Math.min(position.offset, node.length);
    const start = createPosition(node, 0);
    const end = createPosition(node, node.length);
    if (comparePositions(position, start) <= 0) return total;
    if (comparePositions(position, end) < 0) return total;
    total += node.length;
  }
  return total;
}

function getPositionAtLinearOffset(
  offset: number,
  nodes: Text[],
  bias: 'left' | 'right',
): DocumentPosition {
  let total = 0;
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index]!;
    const end = total + node.length;
    if (offset < end || (offset === end && (bias === 'left' || index === nodes.length - 1))) {
      return createPosition(node, Math.max(0, Math.min(node.length, offset - total)));
    }
    total = end;
  }
  const last = nodes[nodes.length - 1];
  return last ? createPosition(last, last.length) : editor.caret.get();
}

function moveByWord(
  position: DocumentPosition,
  direction: 'backward' | 'forward',
): DocumentPosition {
  const nodes = getTextNodes();
  if (nodes.length === 0) return position;
  const value = nodes.map((node) => node.data).join('');
  let offset = getLinearTextOffset(position, nodes);
  const isWordCharacter = (character: string | undefined): boolean =>
    character !== undefined && /[\p{L}\p{N}_]/u.test(character);
  const isWhitespace = (character: string | undefined): boolean =>
    character !== undefined && /\s/u.test(character);

  if (direction === 'backward') {
    const previousCharacters = Array.from(value.slice(0, offset));
    while (previousCharacters.length > 0 && isWhitespace(previousCharacters.at(-1))) {
      offset -= previousCharacters.pop()!.length;
    }
    const previousIsWord = isWordCharacter(previousCharacters.at(-1));
    while (previousCharacters.length > 0) {
      const character = previousCharacters.at(-1)!;
      if (previousIsWord ? !isWordCharacter(character) : isWhitespace(character)) break;
      offset -= previousCharacters.pop()!.length;
    }
  } else {
    const characters = Array.from(value);
    // Convert the UTF-16 DOM offset to a code-point index before scanning.
    let index = 0;
    let consumed = 0;
    while (index < characters.length && consumed < offset) {
      consumed += characters[index]!.length;
      index++;
    }
    while (index < characters.length && isWhitespace(characters[index])) index++;
    if (isWordCharacter(characters[index])) {
      while (index < characters.length && isWordCharacter(characters[index])) index++;
    } else {
      while (index < characters.length && !isWhitespace(characters[index])) index++;
    }
    offset = characters.slice(0, index).reduce((length, character) => length + character.length, 0);
  }

  return getPositionAtLinearOffset(offset, nodes, direction === 'backward' ? 'left' : 'right');
}

function moveByKey(
  position: DocumentPosition,
  key: NavigationKey,
  byWord: boolean,
): DocumentPosition {
  if (byWord && key === 'ArrowLeft') return moveByWord(position, 'backward');
  if (byWord && key === 'ArrowRight') return moveByWord(position, 'forward');
  return movePosition(position, key);
}

function collapseSelection(
  anchor: DocumentPosition,
  focus: DocumentPosition,
  key: NavigationKey,
): DocumentPosition {
  const order = comparePositions(anchor, focus);
  if (order === 0) return focus;
  return key === 'ArrowLeft' || key === 'ArrowUp'
    ? order < 0
      ? anchor
      : focus
    : order > 0
      ? anchor
      : focus;
}

function extendAllSelections(key: NavigationKey, byWord: boolean): void {
  // Preserve the browser selection's directional anchor/focus pair. A DOM
  // Range is always normalized into start/end order, which loses the active
  // edge of a backward selection. Move only the focus from its current
  // position; keep the anchor fixed. This also makes Shift+Left move left
  // consistently instead of relying on Selection.modify(), whose behavior
  // differs between browser engines and selection directions.
  const native = window.getSelection();
  const hasLiveSelection =
    !!native && isInsideEditor(native.anchorNode) && isInsideEditor(native.focusNode);
  const mirrored = editor.selection.get();
  const active = editor.caret.get();
  const anchor = hasLiveSelection
    ? createPosition(native!.anchorNode!, native!.anchorOffset)
    : (mirrored?.anchor ?? active);
  const focus = hasLiveSelection
    ? createPosition(native!.focusNode!, native!.focusOffset)
    : (mirrored?.focus ?? active);
  const nextFocus = moveByKey(focus, key, byWord);

  editor.caret.set(nextFocus);
  if (comparePositions(anchor, nextFocus) === 0) editor.selection.clear();
  else editor.selection.set(anchor, nextFocus);

  for (const cursor of editor.cursors.getAll()) {
    const cursorAnchor = cursor.selectionAnchor ?? cursor.position;
    const cursorFocus = moveByKey(cursor.position, key, byWord);
    editor.cursors.move(cursor.id, cursorFocus);
    editor.cursors.setSelectionAnchor(
      cursor.id,
      comparePositions(cursorAnchor, cursorFocus) === 0 ? null : cursorAnchor,
    );
  }

  normalizeOverlappingCursorRanges();
  syncDOMSelectionFromEditor();
  renderCursorMarkers();
  scheduleCursorMarkerRender();
  setStatus(byWord ? 'Extended all selections by word' : 'Extended all selections');
}

function moveAllCursors(key: NavigationKey, byWord: boolean): void {
  const active = editor.caret.get();
  const nativeSelection = editor.selection.get();
  const activeFocus = nativeSelection
    ? collapseSelection(nativeSelection.anchor, nativeSelection.focus, key)
    : moveByKey(active, key, byWord);
  editor.caret.set(activeFocus);
  editor.selection.clear();

  for (const cursor of editor.cursors.getAll()) {
    const focus = cursor.selectionAnchor
      ? collapseSelection(cursor.selectionAnchor, cursor.position, key)
      : moveByKey(cursor.position, key, byWord);
    editor.cursors.move(cursor.id, focus);
    editor.cursors.setSelectionAnchor(cursor.id, null);
  }

  normalizeOverlappingCursorRanges();
  syncDOMSelectionFromEditor();
  renderCursorMarkers();
  scheduleCursorMarkerRender();
  setStatus(byWord ? 'Moved all cursors by word' : 'Moved all cursors');
}

function getVisualLineBoundary(
  position: DocumentPosition,
  edge: 'start' | 'end',
): DocumentPosition {
  const element =
    position.node.nodeType === Node.ELEMENT_NODE
      ? (position.node as Element)
      : position.node.parentElement;
  const block = element?.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, pre') ?? editorRoot;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    textNodes.push(current as Text);
    current = walker.nextNode();
  }
  if (textNodes.length === 0) return position;

  const caretRange = document.createRange();
  caretRange.setStart(position.node, position.offset);
  caretRange.collapse(true);
  const caretRect = caretRange.getBoundingClientRect();
  let caretLineTop = caretRect.top;
  if (caretRect.height === 0 && caretRect.width === 0) {
    const nearby =
      position.node.nodeType === Node.TEXT_NODE ? (position.node as Text) : textNodes[0]!;
    const offset = position.node === nearby ? Math.min(position.offset, nearby.length) : 0;
    const probe = document.createRange();
    if (nearby.length > 0) {
      const probeOffset = Math.max(
        0,
        Math.min(nearby.length - 1, offset === nearby.length ? offset - 1 : offset),
      );
      probe.setStart(nearby, probeOffset);
      probe.setEnd(nearby, Math.min(nearby.length, probeOffset + 1));
    }
    const probeRect = probe.getBoundingClientRect();
    if (probeRect.height > 0) caretLineTop = probeRect.top;
  }

  const lineCandidates: Array<{
    start: DocumentPosition;
    end: DocumentPosition;
    top: number;
    distance: number;
  }> = [];
  for (const text of textNodes) {
    for (let offset = 0; offset < text.length; ) {
      const codePoint = text.data.codePointAt(offset);
      const length = codePoint !== undefined && codePoint > 0xffff ? 2 : 1;
      const range = document.createRange();
      range.setStart(text, offset);
      range.setEnd(text, Math.min(text.length, offset + length));
      const rect = range.getBoundingClientRect();
      if (rect.height > 0) {
        lineCandidates.push({
          distance: Math.abs(rect.top - caretLineTop),
          end: createPosition(text, Math.min(text.length, offset + length)),
          start: createPosition(text, offset),
          top: rect.top,
        });
      }
      offset += length;
    }
  }
  if (lineCandidates.length === 0) return position;
  const nearest = lineCandidates.reduce((best, candidate) =>
    candidate.distance < best.distance ? candidate : best,
  );
  const sameLine = lineCandidates.filter((candidate) => Math.abs(candidate.top - nearest.top) <= 2);
  if (sameLine.length === 0) return position;
  return edge === 'start' ? sameLine[0]!.start : sameLine[sameLine.length - 1]!.end;
}

function moveAllToVisualLineBoundary(edge: 'start' | 'end', extend: boolean): void {
  // Use the browser's live selection as the source of truth for this command.
  // In particular, Command+Shift+Left must keep the original caret position
  // as the fixed anchor (the right/end side) and move only the focus to the
  // visual line start. Reading the editor mirror here can pick up a stale or
  // direction-normalized selection during rapid key repeats.
  const liveSelection = window.getSelection();
  const hasLiveSelection =
    !!liveSelection &&
    isInsideEditor(liveSelection.anchorNode) &&
    isInsideEditor(liveSelection.focusNode);
  const liveAnchor = hasLiveSelection
    ? createPosition(liveSelection!.anchorNode!, liveSelection!.anchorOffset)
    : null;
  const liveFocus = hasLiveSelection
    ? createPosition(liveSelection!.focusNode!, liveSelection!.focusOffset)
    : null;
  const mirroredSelection = editor.selection.get();
  const active = extend
    ? (liveFocus ?? mirroredSelection?.focus ?? editor.caret.get())
    : (mirroredSelection?.focus ?? editor.caret.get());
  const activeAnchor = extend ? (liveAnchor ?? mirroredSelection?.anchor ?? active) : active;
  const activeFocus = getVisualLineBoundary(active, edge);
  editor.caret.set(activeFocus);
  if (extend && comparePositions(activeAnchor, activeFocus) !== 0) {
    // Keep the original caret as anchor and move the focus toward the start.
    // This produces a backward selection for Command+Shift+Left, so another
    // Shift+Left extends its start instead of moving its fixed end.
    editor.selection.set(activeAnchor, activeFocus);
  } else {
    editor.selection.clear();
  }

  for (const cursor of editor.cursors.getAll()) {
    const anchor = cursor.selectionAnchor ?? cursor.position;
    const focus = getVisualLineBoundary(cursor.position, edge);
    editor.cursors.move(cursor.id, focus);
    editor.cursors.setSelectionAnchor(
      cursor.id,
      extend && comparePositions(anchor, focus) !== 0 ? anchor : null,
    );
  }

  syncDOMSelectionFromEditor();
  renderCursorMarkers();
  scheduleCursorMarkerRender();
  setStatus(
    extend
      ? `Extended ${edge === 'start' ? 'to' : 'through'} the visual line boundary`
      : `Moved to the ${edge} of the visual line`,
  );
}

// DOM mutations can invalidate a marker's measured rectangle for one frame.
// Observe text/structure edits and repaint after the browser has laid them out.
const cursorMutationObserver = new MutationObserver(() => scheduleCursorMarkerRender());
cursorMutationObserver.observe(editorRoot, { characterData: true, childList: true, subtree: true });

editorRoot.addEventListener('keydown', (event: KeyboardEvent) => {
  // Read the live browser anchor/focus before interpreting Shift navigation.
  // selectionchange may not have fired yet for a rapid key repeat.
  if (event.key.startsWith('Arrow')) syncEditorSelectionFromDOM();

  if (
    event.metaKey &&
    !event.altKey &&
    !event.ctrlKey &&
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
  ) {
    event.preventDefault();
    moveAllToVisualLineBoundary(event.key === 'ArrowLeft' ? 'start' : 'end', event.shiftKey);
    return;
  }

  if (
    !event.shiftKey &&
    !event.altKey &&
    !event.metaKey &&
    !event.ctrlKey &&
    editor.cursors.getAll().length === 0 &&
    !editor.selection.hasSelection() &&
    (event.key === 'Backspace' || event.key === 'Delete')
  ) {
    syncEditorSelectionFromDOM();
    const caret = editor.caret.get();
    const direction = event.key === 'Backspace' ? 'backward' : 'forward';
    const item = findClosestListItem(caret.node);
    if (item) {
      const boundary = getListItemBoundary(item, caret);
      if (
        (direction === 'backward' && boundary === 'start') ||
        (direction === 'forward' && boundary === 'end')
      ) {
        mergeAdjacentListItem(item, direction);
        event.preventDefault();
        return;
      }
    }
    const paragraph = findClosestParagraph(caret.node);
    if (paragraph && mergeAdjacentParagraph(paragraph, direction, caret)) {
      event.preventDefault();
      return;
    }
  }

  const arrowKeys: NavigationKey[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  const isVerticalArrow = event.key === 'ArrowUp' || event.key === 'ArrowDown';
  if (
    multiCursorMode &&
    arrowKeys.includes(event.key as NavigationKey) &&
    (editor.cursors.getAll().length > 0 || isVerticalArrow)
  ) {
    event.preventDefault();
    const key = event.key as NavigationKey;
    const byWord = event.altKey && (key === 'ArrowLeft' || key === 'ArrowRight');
    if (event.shiftKey) extendAllSelections(key, byWord);
    else moveAllCursors(key, byWord);
    return;
  }
  const modifier = event.metaKey || event.ctrlKey;
  if (modifier && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
  }
});

type CaretPointDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

function positionFromPoint(x: number, y: number): DocumentPosition | null {
  const pointDocument = document as CaretPointDocument;
  const caret = pointDocument.caretPositionFromPoint?.(x, y);
  if (caret && isInsideEditor(caret.offsetNode)) {
    return createPosition(caret.offsetNode, caret.offset);
  }

  // Safari and older Chromium versions expose caretRangeFromPoint instead.
  const range = pointDocument.caretRangeFromPoint?.(x, y);
  if (range && isInsideEditor(range.startContainer)) {
    return createPosition(range.startContainer, range.startOffset);
  }
  return null;
}

function addSecondaryCursor(position: DocumentPosition): void {
  const active = editor.caret.get();
  const existing = editor.cursors.getAll();
  const alreadyExists =
    (active.node === position.node && active.offset === position.offset) ||
    existing.some(
      (cursor) =>
        cursor.position.node === position.node && cursor.position.offset === position.offset,
    );
  if (alreadyExists) {
    setStatus('A cursor already exists at that position.');
    return;
  }

  // The old native caret becomes simulated; the newly clicked location becomes
  // the one real browser caret. Repeating this adds another simulated cursor.
  const previousSelection = editor.selection.get();
  editor.cursors.add(
    active,
    previousSelection && comparePositions(previousSelection.anchor, previousSelection.focus) !== 0
      ? previousSelection.anchor
      : undefined,
  );
  editor.caret.set(position);
  editor.selection.clear();
  syncDOMSelectionFromEditor();
  renderCursorMarkers();
  scheduleCursorMarkerRender();
  setStatus(
    `${editor.cursors.getAll().length + 1} cursor(s) active · Newest cursor is the native caret`,
  );
}

// Capture the insertion point during pointerdown, before the browser moves its
// native caret in response to the click. Reading window.getSelection() in click
// is too late: it already contains the browser-updated position.
editorRoot.addEventListener('pointerdown', (event: PointerEvent) => {
  if (event.button !== 0) return;

  const addCursorModifier = event.metaKey || event.ctrlKey;
  const createsCursor = addCursorModifier && multiCursorMode;
  if (!createsCursor) {
    if (editor.cursors.getAll().length > 0) {
      editor.cursors.clear();
      renderCursorMarkers();
      scheduleCursorMarkerRender();
      setStatus('Secondary cursors cleared · Native caret remains active');
    }
    return;
  }

  const position = positionFromPoint(event.clientX, event.clientY);
  if (!position) return;

  event.preventDefault();
  // The old native selection is still available at pointerdown; synchronize it
  // before promoting the clicked position to the new native caret.
  syncEditorSelectionFromDOM();
  editorRoot.focus({ preventScroll: true });
  try {
    addSecondaryCursor(position);
    dragSelection = { anchor: position, pointerId: event.pointerId };
    editor.selection.clear();
    editor.caret.set(position);
    syncDOMSelectionFromEditor();
    editorRoot.setPointerCapture?.(event.pointerId);
  } catch {
    dragSelection = null;
    setStatus('Could not add a cursor at that position.');
  }
});

editorRoot.addEventListener('pointermove', (event: PointerEvent) => {
  if (!dragSelection || dragSelection.pointerId !== event.pointerId) return;
  const focus = positionFromPoint(event.clientX, event.clientY);
  if (!focus) return;
  editor.caret.set(focus);
  editor.selection.set(dragSelection.anchor, focus);
  syncDOMSelectionFromEditor();
  renderCursorMarkers();
  scheduleCursorMarkerRender();
});

function finishMultiSelectionDrag(event: PointerEvent): void {
  if (!dragSelection || dragSelection.pointerId !== event.pointerId) return;
  const focus = positionFromPoint(event.clientX, event.clientY);
  if (focus) {
    editor.caret.set(focus);
    editor.selection.set(dragSelection.anchor, focus);
    syncDOMSelectionFromEditor();
  }
  dragSelection = null;
  renderCursorMarkers();
  scheduleCursorMarkerRender();
  setStatus('Multi-selection created · Shift + Arrow keys extends every selection');
}

editorRoot.addEventListener('pointerup', finishMultiSelectionDrag);
editorRoot.addEventListener('pointercancel', finishMultiSelectionDrag);

// Control-click opens the native context menu on macOS. Suppress it while
// multi-cursor mode is active; Command-click is the preferred macOS gesture.
editorRoot.addEventListener('contextmenu', (event: MouseEvent) => {
  if (multiCursorMode && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
  }
});

document.addEventListener('selectionchange', () => {
  if (document.activeElement === editorRoot || editorRoot.contains(document.activeElement)) {
    syncEditorSelectionFromDOM();
    renderCursorMarkers();
    scheduleCursorMarkerRender();
  }
});

function undo(): void {
  const changed = editor.undo();
  syncDOMSelectionFromEditor();
  setStatus(changed ? 'Last change undone' : 'Nothing to undo');
  renderCursorMarkers();
  scheduleCursorMarkerRender();
  updateHistoryButtons();
}

function redo(): void {
  const changed = editor.redo();
  syncDOMSelectionFromEditor();
  setStatus(changed ? 'Change restored' : 'Nothing to redo');
  renderCursorMarkers();
  scheduleCursorMarkerRender();
  updateHistoryButtons();
}

undoControl.addEventListener('pointerdown', (event) => event.preventDefault());
redoControl.addEventListener('pointerdown', (event) => event.preventDefault());
calloutControl.addEventListener('pointerdown', (event) => event.preventDefault());
emojiControl.addEventListener('pointerdown', (event) => event.preventDefault());
resetControl.addEventListener('pointerdown', (event) => event.preventDefault());
multiCursorControl.addEventListener('pointerdown', (event) => event.preventDefault());
clearCursorsControl.addEventListener('pointerdown', (event) => event.preventDefault());

undoControl.addEventListener('click', undo);
redoControl.addEventListener('click', redo);
calloutControl.addEventListener('click', () =>
  runHTMLInsertion(
    '<blockquote><p>Callout inserted through the structural insertion pipeline.</p></blockquote>',
    'Callout inserted',
  ),
);
emojiControl.addEventListener('click', () => runTextInsertion(' 🌍', 'Emoji inserted'));
multiCursorControl.addEventListener('click', () => {
  multiCursorMode = !multiCursorMode;
  multiCursorControl.setAttribute('aria-pressed', String(multiCursorMode));
  multiCursorControl.classList.toggle('is-active', multiCursorMode);
  setStatus(
    multiCursorMode
      ? 'Multi-cursor mode on · Command-click (Mac) or Control-click (Windows/Linux) to add another cursor; drag while holding the modifier to select'
      : 'Multi-cursor mode off',
  );
});
clearCursorsControl.addEventListener('click', () => {
  editor.cursors.clear();
  renderCursorMarkers();
  scheduleCursorMarkerRender();
  setStatus('Simulated cursors cleared · Native caret remains active');
});
resetControl.addEventListener('click', () => window.location.reload());
editorRoot.addEventListener('scroll', () => {
  renderCursorMarkers();
  scheduleCursorMarkerRender();
});
window.addEventListener('resize', () => {
  renderCursorMarkers();
  scheduleCursorMarkerRender();
});
editorRoot.addEventListener('focus', syncEditorSelectionFromDOM);
updateHistoryButtons();
setStatus('Ready · Command/Control-click to add cursors; the newest is the native caret');
