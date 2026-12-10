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

function namespaceCompatible(target: Node, source: Node): boolean {
  if ('namespaceURI' in target && 'namespaceURI' in source)
    return target.namespaceURI === source.namespaceURI;
  return 'namespaceURI' in target === 'namespaceURI' in source;
}

function areCompatible(target: Node, source: Node): boolean {
  return (
    target.nodeType === source.nodeType &&
    target.nodeName === source.nodeName &&
    namespaceCompatible(target, source)
  );
}

function restoreAttributes(target: Element, source: Element): void {
  const sourceAttributes = new Map<string, Attr>();

  for (const attribute of Array.from(source.attributes)) {
    sourceAttributes.set(`${attribute.namespaceURI ?? ''}:${attribute.localName}`, attribute);
  }

  for (const attribute of Array.from(target.attributes)) {
    const key = `${attribute.namespaceURI ?? ''}:${attribute.localName}`;

    if (!sourceAttributes.has(key)) {
      target.removeAttributeNS(attribute.namespaceURI, attribute.localName);
    }
  }

  for (const attribute of sourceAttributes.values()) {
    target.setAttributeNS(attribute.namespaceURI, attribute.name, attribute.value);
  }
}

function restoreNode(target: Node, source: Node): void {
  if (!areCompatible(target, source)) {
    throw new Error('Cannot restore incompatible DOM nodes.');
  }

  switch (target.nodeType) {
    case Node.TEXT_NODE:
    case Node.CDATA_SECTION_NODE:
    case Node.COMMENT_NODE:
    case Node.PROCESSING_INSTRUCTION_NODE:
      target.nodeValue = source.nodeValue;
      return;

    case Node.ELEMENT_NODE:
      restoreAttributes(target as Element, source as Element);
      break;
  }

  reconcileChildren(target, Array.from(source.childNodes));
}

function reconcileChildren(parent: Node, sourceChildren: Node[]): void {
  for (let index = 0; index < sourceChildren.length; index++) {
    const source = sourceChildren[index]!;
    const existing = parent.childNodes[index] ?? null;

    if (existing && areCompatible(existing, source)) {
      restoreNode(existing, source);
      continue;
    }

    const replacement = source.cloneNode(true);

    parent.insertBefore(replacement, existing);
  }

  while (parent.childNodes.length > sourceChildren.length) {
    parent.removeChild(parent.lastChild!);
  }
}

export function restoreDocument(root: Node, snapshot: DocumentSnapshot): void {
  validateRoot(root);
  validateDocumentSnapshot(snapshot);

  reconcileChildren(root, Array.from(snapshot.children));
}
