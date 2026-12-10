export interface DocumentSnapshot {
  readonly children: readonly Node[];
}

function validateRoot(root: Node): void {
  if (!root || typeof root !== 'object' || !('childNodes' in root)) {
    throw new TypeError('Invalid document root.');
  }
}

export function validateDocumentSnapshot(snapshot: DocumentSnapshot): void {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new TypeError('Invalid document snapshot.');
  }

  if (!Array.isArray(snapshot.children)) {
    throw new TypeError('Invalid document snapshot children.');
  }

  for (const node of snapshot.children) {
    if (
      !node ||
      typeof node !== 'object' ||
      typeof node.cloneNode !== 'function' ||
      typeof node.nodeType !== 'number'
    ) {
      throw new TypeError('Invalid document snapshot child.');
    }
  }
}

export function captureDocument(root: Node): DocumentSnapshot {
  validateRoot(root);

  return Object.freeze({
    children: Object.freeze(Array.from(root.childNodes).map((node) => node.cloneNode(true))),
  });
}

/**
 * Restores a node using the existing node whenever its type
 * and position in the tree are compatible.
 */
function restoreNode(target: Node, source: Node): void {
  if (target.nodeType !== source.nodeType || target.nodeName !== source.nodeName) {
    throw new Error('Cannot restore incompatible DOM nodes.');
  }

  if (target.nodeType === Node.TEXT_NODE || target.nodeType === Node.COMMENT_NODE) {
    target.nodeValue = source.nodeValue;
    return;
  }

  if (target.nodeType === Node.ELEMENT_NODE) {
    const targetElement = target as Element;
    const sourceElement = source as Element;

    // Restore attributes.
    for (const attribute of Array.from(targetElement.attributes)) {
      if (!sourceElement.hasAttribute(attribute.name)) {
        targetElement.removeAttribute(attribute.name);
      }
    }

    for (const attribute of Array.from(sourceElement.attributes)) {
      targetElement.setAttribute(attribute.name, attribute.value);
    }
  }

  // Reconcile child nodes.
  reconcileChildren(target, Array.from(source.childNodes));
}

export function restoreDocument(root: Node, snapshot: DocumentSnapshot): void {
  validateRoot(root);
  validateDocumentSnapshot(snapshot);

  reconcileChildren(root, [...snapshot.children]);
}

function reconcileChildren(parent: Node, sourceChildren: Node[]): void {
  const existingChildren = Array.from(parent.childNodes);

  for (let i = 0; i < sourceChildren.length; i++) {
    const source = sourceChildren[i]!;
    const existing = existingChildren[i];

    if (
      existing &&
      existing.nodeType === source.nodeType &&
      existing.nodeName === source.nodeName
    ) {
      restoreNode(existing, source);

      const current = parent.childNodes[i];

      if (current !== existing) {
        parent.insertBefore(existing, current ?? null);
      }
    } else {
      const replacement = source.cloneNode(true);
      const current = parent.childNodes[i];

      parent.insertBefore(replacement, current ?? null);
    }
  }

  while (parent.childNodes.length > sourceChildren.length) {
    parent.removeChild(parent.lastChild!);
  }
}
