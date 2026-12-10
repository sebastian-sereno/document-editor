import { describe, expect, it } from 'vitest';

import { createPosition, getNodeLength } from '../../src/editor/core/DocumentPosition.js';
import {
  captureDocument,
  restoreDocument,
} from '../../src/editor/transactions/DocumentSnapshot.js';

describe('DocumentSnapshot', () => {
  it('rejects invalid nodes', () => {
    expect(() => createPosition(null as never, 0)).toThrow(TypeError);
  });

  it('rejects negative offsets', () => {
    const text = document.createTextNode('Hello');

    expect(() => createPosition(text, -1)).toThrow(RangeError);
  });

  it('rejects offsets beyond node length', () => {
    const text = document.createTextNode('Hello');

    expect(() => createPosition(text, 6)).toThrow(RangeError);
  });

  it('supports comment node offsets', () => {
    const comment = document.createComment('Hello');

    expect(getNodeLength(comment)).toBe(5);
  });

  it('supports CDATA section offsets', () => {
    const xml = document.implementation.createDocument(null, 'root');
    const cdata = xml.createCDATASection('Hello');

    expect(getNodeLength(cdata)).toBe(5);
  });

  it('creates immutable position objects', () => {
    const text = document.createTextNode('Hello');
    const position = createPosition(text, 2);

    expect(Object.isFrozen(position)).toBe(true);
  });
});

describe('DocumentSnapshot reconciliation', () => {
  it('preserves existing compatible node identities', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>Hello</p><strong>World</strong>';

    const paragraph = root.firstChild;
    const strong = root.lastChild;

    const snapshot = captureDocument(root);

    root.innerHTML = '<p>Changed</p><strong>Changed</strong>';

    restoreDocument(root, snapshot);

    expect(root.firstChild).toStrictEqual(paragraph);
    expect(root.lastChild).toStrictEqual(strong);
    expect(root.textContent).toBe('HelloWorld');
  });

  it('preserves existing siblings when inserting an incompatible node', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>A</p><p>B</p>';

    const first = root.childNodes[0];
    const second = root.childNodes[1];

    const snapshot = {
      children: [
        document.createElement('strong'),
        ...Array.from(root.childNodes).map((node) => node.cloneNode(true)),
      ],
    };

    restoreDocument(root, snapshot);

    expect(root.childNodes[1]).toBe(first);
    expect(root.childNodes[2]).toBe(second);
  });

  it('handles insertion before existing nodes', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>A</p><p>B</p>';

    const originalFirst = root.firstChild;
    const originalSecond = root.lastChild;

    const snapshot = {
      children: [
        document.createElement('strong'),
        ...Array.from(root.childNodes).map((node) => node.cloneNode(true)),
      ],
    };

    restoreDocument(root, snapshot);

    expect(root.childNodes.length).toBe(3);
    expect(root.childNodes[0]!.nodeName).toBe('STRONG');
    expect(root.childNodes[1]).toBe(originalFirst);
    expect(root.childNodes[2]).toBe(originalSecond);
  });

  it('handles removal of existing nodes', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>A</p><p>B</p><p>C</p>';

    const snapshot = captureDocument(root);

    root.innerHTML = '<p>X</p>';

    restoreDocument(root, snapshot);

    expect(root.textContent).toBe('ABC');
    expect(root.children.length).toBe(3);
  });

  it('restores namespaced attributes', () => {
    const root = document.createElement('div');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

    svg.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#original');

    root.appendChild(svg);

    const snapshot = captureDocument(root);

    svg.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', '#changed');

    restoreDocument(root, snapshot);

    expect(svg.getAttributeNS('http://www.w3.org/1999/xlink', 'href')).toBe('#original');
  });
});
