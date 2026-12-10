import { describe, expect, it } from 'vitest';

import { createPosition, getNodeLength } from '../../src/editor/core/DocumentPosition.js';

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
