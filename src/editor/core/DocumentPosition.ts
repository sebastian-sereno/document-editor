export interface DocumentPosition {
  readonly node: Node;
  readonly offset: number;
}

export function createPosition(node: Node, offset: number): DocumentPosition {
  if (!node || typeof node !== 'object' || typeof node.nodeType !== 'number') {
    throw new TypeError('Position node must be a valid DOM node.');
  }

  if (!Number.isInteger(offset)) {
    throw new RangeError('Position offset must be an integer.');
  }

  if (offset < 0 || offset > getNodeLength(node)) {
    throw new RangeError('Position offset is outside the node.');
  }

  return Object.freeze({ node, offset });
}

export function getNodeLength(node: Node): number {
  if (!node || typeof node !== 'object' || typeof node.nodeType !== 'number') {
    throw new TypeError('Cannot determine the length of an invalid DOM node.');
  }

  switch (node.nodeType) {
    case 3: // TEXT_NODE
    case 4: // CDATA_SECTION_NODE
    case 7: // PROCESSING_INSTRUCTION_NODE
    case 8: // COMMENT_NODE
      return node.nodeValue?.length ?? 0;

    default:
      return node.childNodes.length;
  }
}
