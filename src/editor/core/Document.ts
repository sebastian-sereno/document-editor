import { type DocumentPosition, getNodeLength } from './DocumentPosition.js';

export class EditorDocument {
  constructor(public readonly root: HTMLElement) {}

  contains(node: Node): boolean {
    return node === this.root || this.root.contains(node);
  }

  validatePosition(position: DocumentPosition): boolean {
    if (!position || typeof position !== 'object') return false;
    const { node, offset } = position;

    if (!node || typeof node !== 'object' || typeof node.nodeType !== 'number') {
      return false;
    }

    if (!Number.isInteger(offset) || offset < 0) return false;

    try {
      if (!this.contains(node)) return false;
      return offset <= getNodeLength(node);
    } catch {
      return false;
    }
  }

  getRoot(): HTMLElement {
    return this.root;
  }
}
