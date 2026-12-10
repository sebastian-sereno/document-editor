import { describe, expect, it } from 'vitest';

import { createPosition } from '../../../../src/editor/core/DocumentPosition.js';
import { SplitTextOperation } from '../../../../src/editor/operations/structural/SplitTextOperation.js';

describe('SplitTextOperation', () => {
  function setup(value = 'Hello world') {
    const parent = document.createElement('div');
    const node = document.createTextNode(value);

    parent.append(node);

    return { node, parent };
  }

  describe('construction', () => {
    it('creates a split operation', () => {
      const { node } = setup();

      expect(new SplitTextOperation(createPosition(node, 5)).type).toBe('split-text');
    });

    it('rejects non-text nodes', () => {
      const element = document.createElement('div');

      expect(() => new SplitTextOperation(createPosition(element, 0))).toThrow();
    });

    it('rejects invalid positions', () => {
      const node = document.createTextNode('Hello');

      expect(() => new SplitTextOperation({ node, offset: 10 })).toThrow();
    });
  });

  describe('execution', () => {
    it('splits text in the middle', () => {
      const { parent, node } = setup();

      new SplitTextOperation(createPosition(node, 5)).getModifications()[0]!.execute();

      expect(node.data).toBe('Hello');
      expect(parent.childNodes[1]!.textContent).toBe(' world');
    });

    it('splits text at the beginning', () => {
      const { parent, node } = setup();

      new SplitTextOperation(createPosition(node, 0)).getModifications()[0]!.execute();

      expect(node.data).toBe('');
      expect(parent.childNodes[1]!.textContent).toBe('Hello world');
    });

    it('splits text at the end', () => {
      const { parent, node } = setup();

      new SplitTextOperation(createPosition(node, 11)).getModifications()[0]!.execute();

      expect(node.data).toBe('Hello world');
      expect(parent.childNodes).toHaveLength(2);
      expect(parent.childNodes[1]!.textContent).toBe('');
    });

    it('supports empty text nodes', () => {
      const { parent, node } = setup('');

      new SplitTextOperation(createPosition(node, 0)).getModifications()[0]!.execute();

      expect(parent.childNodes).toHaveLength(2);
      expect(node.data).toBe('');
    });

    it('rejects execution on a detached node', () => {
      const node = document.createTextNode('Hello');
      const operation = new SplitTextOperation(createPosition(node, 2));

      expect(() => operation.getModifications()[0]!.execute()).toThrow();
    });
  });

  describe('modification boundaries', () => {
    it('uses the split position as both boundaries', () => {
      const { node } = setup();
      const position = createPosition(node, 5);

      const modification = new SplitTextOperation(position).getModifications()[0]!;

      expect(modification.from).toEqual(position);
      expect(modification.to).toEqual(position);
    });
  });

  describe('position mapping', () => {
    it('preserves positions before the split', () => {
      const { node } = setup();

      const modification = new SplitTextOperation(createPosition(node, 5)).getModifications()[0]!;

      modification.execute();

      expect(modification.mapPosition!(createPosition(node, 2))).toEqual({
        node,
        offset: 2,
      });
    });

    it('preserves positions at the split boundary', () => {
      const { node } = setup();

      const modification = new SplitTextOperation(createPosition(node, 5)).getModifications()[0]!;

      modification.execute();

      expect(modification.mapPosition!(createPosition(node, 5))).toEqual({
        node,
        offset: 5,
      });
    });

    it('maps positions after the split to the new text node', () => {
      const { parent, node } = setup();

      const modification = new SplitTextOperation(createPosition(node, 5)).getModifications()[0]!;

      const position = createPosition(node, 8);

      modification.execute();

      const second = parent.childNodes[1]!;

      expect(modification.mapPosition!(position)).toEqual({
        node: second,
        offset: 3,
      });
    });

    it('preserves positions in unrelated nodes', () => {
      const { node } = setup();
      const other = document.createTextNode('Other');

      const modification = new SplitTextOperation(createPosition(node, 5)).getModifications()[0]!;

      modification.execute();

      const position = createPosition(other, 2);

      expect(modification.mapPosition!(position)).toEqual(position);
    });
  });
});
