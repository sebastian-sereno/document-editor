import { describe, expect, it } from 'vitest';

import { createPosition } from '../../../../src/editor/core/DocumentPosition.js';
import { InsertNodeOperation } from '../../../../src/editor/operations/structural/InsertNodeOperation.js';

describe('InsertNodeOperation', () => {
  function setup() {
    const parent = document.createElement('div');
    const first = document.createElement('span');
    const last = document.createElement('strong');

    parent.append(first, last);

    const node = document.createElement('p');

    return { first, last, node, parent };
  }

  describe('construction', () => {
    it('creates an insertion operation', () => {
      const { parent, node } = setup();

      expect(new InsertNodeOperation(createPosition(parent, 1), node).type).toBe('insert-node');
    });

    it('rejects text node containers', () => {
      const text = document.createTextNode('Hello');
      const node = document.createElement('span');

      const operation = new InsertNodeOperation(createPosition(text, 0), node);

      expect(() => operation.getModifications()).toThrow(
        'Node insertion requires a parent container.',
      );
    });

    it('rejects invalid positions', () => {
      const { parent, node } = setup();

      const operation = new InsertNodeOperation({ node: parent, offset: 10 }, node);

      expect(() => operation.getModifications()).toThrow('Invalid insertion position.');
    });

    it('rejects invalid nodes', () => {
      const { parent } = setup();

      const operation = new InsertNodeOperation(createPosition(parent, 0), null as unknown as Node);

      expect(() => operation.getModifications()).toThrow('A valid node is required.');
    });

    it('rejects inserting a node into itself', () => {
      const { parent } = setup();

      const operation = new InsertNodeOperation(createPosition(parent, 0), parent);

      expect(() => operation.getModifications()).toThrow(
        'Cannot insert a node into itself or its descendant.',
      );
    });

    it('rejects inserting an ancestor into its descendant', () => {
      const parent = document.createElement('div');
      const child = document.createElement('span');

      parent.append(child);

      const operation = new InsertNodeOperation(createPosition(child, 0), parent);

      expect(() => operation.getModifications()).toThrow(
        'Cannot insert a node into itself or its descendant.',
      );
    });
  });

  describe('execution', () => {
    it('inserts a node at the beginning', () => {
      const { parent, node, first, last } = setup();

      const modification = new InsertNodeOperation(
        createPosition(parent, 0),
        node,
      ).getModifications()[0]!;

      modification.execute();

      expect(Array.from(parent.childNodes)).toEqual([node, first, last]);
    });

    it('inserts a node in the middle', () => {
      const { parent, node, first, last } = setup();

      const modification = new InsertNodeOperation(
        createPosition(parent, 1),
        node,
      ).getModifications()[0]!;

      modification.execute();

      expect(Array.from(parent.childNodes)).toEqual([first, node, last]);
    });

    it('inserts a node at the end', () => {
      const { parent, node, first, last } = setup();

      const modification = new InsertNodeOperation(
        createPosition(parent, 2),
        node,
      ).getModifications()[0]!;

      modification.execute();

      expect(Array.from(parent.childNodes)).toEqual([first, last, node]);
    });

    it('rejects inserting an already attached node', () => {
      const { parent, first } = setup();

      const operation = new InsertNodeOperation(createPosition(parent, 1), first);

      expect(() => operation.getModifications()).toThrow('Node is already attached to a parent.');
    });

    it('supports document fragments', () => {
      const parent = document.createElement('div');
      const fragment = document.createDocumentFragment();

      const first = document.createElement('span');
      const second = document.createElement('strong');

      fragment.append(first, second);

      const modification = new InsertNodeOperation(
        createPosition(parent, 0),
        fragment,
      ).getModifications()[0]!;

      modification.execute();

      expect(Array.from(parent.childNodes)).toEqual([first, second]);
      expect(fragment.childNodes).toHaveLength(0);
    });
  });

  describe('modification boundaries', () => {
    it('uses the insertion position as both boundaries', () => {
      const { parent, node } = setup();
      const position = createPosition(parent, 1);

      const modification = new InsertNodeOperation(position, node).getModifications()[0]!;

      expect(modification.from).toEqual(position);
      expect(modification.to).toEqual(position);
    });
  });

  describe('position mapping', () => {
    it('preserves positions before insertion', () => {
      const { parent, node } = setup();

      const modification = new InsertNodeOperation(
        createPosition(parent, 1),
        node,
      ).getModifications()[0]!;

      modification.execute();

      expect(modification.mapPosition!(createPosition(parent, 0)).offset).toBe(0);
    });

    it('moves positions after insertion forward', () => {
      const { parent, node } = setup();

      const modification = new InsertNodeOperation(
        createPosition(parent, 1),
        node,
      ).getModifications()[0]!;

      modification.execute();

      expect(modification.mapPosition!(createPosition(parent, 2)).offset).toBe(3);
    });

    it('preserves positions at the insertion boundary', () => {
      const { parent, node } = setup();

      const modification = new InsertNodeOperation(
        createPosition(parent, 1),
        node,
      ).getModifications()[0]!;

      modification.execute();

      expect(modification.mapPosition!(createPosition(parent, 1)).offset).toBe(1);
    });

    it('preserves positions in unrelated nodes', () => {
      const { parent, node } = setup();
      const other = document.createTextNode('Other');

      const modification = new InsertNodeOperation(
        createPosition(parent, 1),
        node,
      ).getModifications()[0]!;

      modification.execute();

      const position = createPosition(other, 2);

      expect(modification.mapPosition!(position)).toEqual(position);
    });
  });
});
