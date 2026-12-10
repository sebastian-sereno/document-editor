export function reconcileChildren(target: Node, source: Node): void {
  const targetChildren = Array.from(target.childNodes);
  const sourceChildren = Array.from(source.childNodes);

  const sharedLength = Math.min(targetChildren.length, sourceChildren.length);

  // Reconcile existing nodes where possible.
  for (let i = 0; i < sharedLength; i++) {
    reconcileNode(targetChildren[i]!, sourceChildren[i]!);
  }

  // Remove excess existing nodes.
  while (target.childNodes.length > sourceChildren.length) {
    target.removeChild(target.lastChild!);
  }

  // Append additional nodes.
  for (let i = targetChildren.length; i < sourceChildren.length; i++) {
    target.appendChild(sourceChildren[i]!);
  }
}

function reconcileNode(target: Node, source: Node): void {
  if (target.nodeType !== source.nodeType) {
    target.parentNode?.replaceChild(source.cloneNode(true), target);
    return;
  }

  if (target.nodeType === Node.TEXT_NODE) {
    if (target.textContent !== source.textContent) {
      target.textContent = source.textContent;
    }

    return;
  }

  if (target.nodeType === Node.COMMENT_NODE) {
    if (target.textContent !== source.textContent) {
      target.textContent = source.textContent;
    }

    return;
  }

  if (target.nodeType === Node.ELEMENT_NODE) {
    const targetElement = target as Element;
    const sourceElement = source as Element;

    // Synchronize attributes.
    for (const attribute of Array.from(targetElement.attributes)) {
      if (!sourceElement.hasAttribute(attribute.name)) {
        targetElement.removeAttribute(attribute.name);
      }
    }

    for (const attribute of Array.from(sourceElement.attributes)) {
      if (targetElement.getAttribute(attribute.name) !== attribute.value) {
        targetElement.setAttribute(attribute.name, attribute.value);
      }
    }
  }

  reconcileChildren(target, source);
}
