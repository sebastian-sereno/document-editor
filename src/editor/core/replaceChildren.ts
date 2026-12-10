export function replaceChildren(root: Node, children: (Node | string)[]) {
  if (root instanceof HTMLElement) {
    root.replaceChildren(...children);
  } else {
    root.childNodes.forEach((child) => {
      root.removeChild(child);
    });

    children.forEach((child) => {
      typeof child === 'string' ? root.appendChild(new Text(child)) : root.appendChild(child);
    });
  }
}
