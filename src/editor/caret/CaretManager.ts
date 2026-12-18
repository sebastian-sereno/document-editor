import type { EditorDocument } from '../core/Document.js';
import type { DocumentPosition } from '../core/DocumentPosition.js';
import { createPosition } from '../core/DocumentPosition.js';

export interface SavedCaretPosition {
  readonly id: string;
  readonly position: DocumentPosition;
}

export class CaretManager {
  private current: DocumentPosition;
  private readonly saved = new Map<string, DocumentPosition>();

  constructor(private readonly document: EditorDocument) {
    this.current = createPosition(document.getRoot(), 0);
  }

  get(): DocumentPosition {
    return createPosition(this.current.node, this.current.offset);
  }

  set(position: DocumentPosition): void {
    this.assertValid(position);
    this.current = createPosition(position.node, position.offset);
  }

  save(id: string, overwrite = false): void {
    this.validateId(id);

    if (this.saved.has(id) && !overwrite) {
      throw new Error(`Caret position "${id}" already exists.`);
    }

    this.assertValid(this.current);

    this.saved.set(id, this.get());
  }

  restore(id: string): void {
    this.validateId(id);

    const position = this.saved.get(id);

    if (!position) {
      throw new Error(`Caret position "${id}" does not exist.`);
    }

    this.assertValid(position);

    this.current = createPosition(position.node, position.offset);
  }

  reconcile(mapper: (position: DocumentPosition) => DocumentPosition): void {
    if (typeof mapper !== 'function') {
      throw new TypeError('Position mapper must be a function.');
    }

    // The DOM may already have changed, making the old offset invalid.
    // Pass the stored coordinates directly so the mapper can translate them
    // before validating against the updated document.
    const current = mapper({ node: this.current.node, offset: this.current.offset });
    this.assertValid(current);

    const saved = new Map<string, DocumentPosition>();

    for (const [id, position] of this.saved) {
      const mapped = mapper({ node: position.node, offset: position.offset });

      this.assertValid(mapped);

      saved.set(id, createPosition(mapped.node, mapped.offset));
    }

    // Commit only after every position has been successfully mapped.
    this.current = createPosition(current.node, current.offset);

    this.saved.clear();

    for (const [id, position] of saved) {
      this.saved.set(id, position);
    }
  }

  clear(): void {
    this.current = createPosition(this.document.getRoot(), 0);
  }

  hasSaved(id: string): boolean {
    return this.saved.has(id);
  }

  removeSaved(id: string): boolean {
    return this.saved.delete(id);
  }

  clearSaved(): void {
    this.saved.clear();
  }

  getSavedPositions(): SavedCaretPosition[] {
    return Array.from(this.saved.entries()).map(([id, position]) => ({
      id,
      position: createPosition(position.node, position.offset),
    }));
  }

  restoreSavedPositions(positions: readonly SavedCaretPosition[]): void {
    if (!Array.isArray(positions)) {
      throw new TypeError('Saved caret positions must be an array.');
    }

    const restored = new Map<string, DocumentPosition>();

    for (const item of positions) {
      if (!item || typeof item.id !== 'string' || item.id.trim().length === 0) {
        throw new TypeError('Invalid saved caret identifier.');
      }

      const id = item.id.trim();

      if (restored.has(id)) {
        throw new Error(`Duplicate saved caret identifier "${id}".`);
      }

      this.assertValid(item.position);

      restored.set(id, createPosition(item.position.node, item.position.offset));
    }

    this.saved.clear();

    for (const [id, position] of restored) {
      this.saved.set(id, position);
    }
  }

  private assertValid(position: DocumentPosition | null): void {
    if (position == null || !this.document.validatePosition(position)) {
      throw new RangeError('Caret position is outside the editor document or invalid.');
    }
  }

  private validateId(id: string): void {
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new TypeError('Caret identifier must be a non-empty string.');
    }
  }
}
