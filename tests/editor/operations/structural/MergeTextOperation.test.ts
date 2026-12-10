import { describe, expect, it } from 'vitest';
import { createPosition } from '../../../../src/editor/core/DocumentPosition.js';
import { MergeTextOperation } from '../../../../src/editor/operations/structural/MergeTextOperation.js';

describe('MergeTextOperation', () => {
  function setup() {
    const parent = document.createElement('div');
    const first = document.createTextNode('Hello ');
    const second = document.createTextNode('world');

    parent.append(first, second);

    return { first, parent, second };
  }

  it('creates a merge operation', () => {
    const { first, second } = setup();

    expect(new MergeTextOperation(first, second).type).toBe('merge-text');
  });

  it('rejects non-text nodes', () => {
    const element = document.createElement('div');
    const text = document.createTextNode('Hello');

    expect(() => new MergeTextOperation(element as unknown as Text, text)).toThrow();
  });

  it('rejects nodes with different parents', () => {
    const first = document.createTextNode('Hello');
    const second = document.createTextNode('world');
    document.createElement('div').append(first);
    document.createElement('div').append(second);

    expect(() => new MergeTextOperation(first, second)).toThrow();
  });

  it('rejects non-adjacent nodes', () => {
    const parent = document.createElement('div');
    const first = document.createTextNode('Hello');
    const second = document.createTextNode('world');

    parent.append(first, document.createElement('br'), second);

    expect(() => new MergeTextOperation(first, second)).toThrow();
  });

  it('merges adjacent text nodes', () => {
    const { parent, first, second } = setup();

    new MergeTextOperation(first, second).getModifications()[0]!.execute();

    expect(parent.childNodes).toHaveLength(1);
    expect(first.data).toBe('Hello world');
  });

  it('preserves the first node reference', () => {
    const { parent, first, second } = setup();

    new MergeTextOperation(first, second).getModifications()[0]!.execute();

    expect(parent.firstChild).toBe(first);
  });

  it('removes the second node', () => {
    const { parent, first, second } = setup();

    new MergeTextOperation(first, second).getModifications()[0]!.execute();

    expect(second.parentNode).toBeNull();
    expect(parent.firstChild).toBe(first);
  });

  it('maps positions from the second node', () => {
    const { first, second } = setup();

    const modification = new MergeTextOperation(first, second).getModifications()[0]!;

    modification.execute();

    expect(modification.mapPosition!({ node: second, offset: 3 })).toEqual({
      node: first,
      offset: 9,
    });
  });

  it('preserves positions in the first node', () => {
    const { first, second } = setup();

    const modification = new MergeTextOperation(first, second).getModifications()[0]!;

    modification.execute();

    expect(modification.mapPosition!(createPosition(first, 2))).toEqual({ node: first, offset: 2 });
  });

  it('preserves unrelated positions', () => {
    const { first, second } = setup();
    const other = document.createTextNode('Other');
    const position = createPosition(other, 2);

    const modification = new MergeTextOperation(first, second).getModifications()[0]!;

    modification.execute();

    expect(modification.mapPosition!(position)).toEqual(position);
  });
});
