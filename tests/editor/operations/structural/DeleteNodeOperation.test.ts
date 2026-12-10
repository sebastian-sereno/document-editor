import { describe, expect, it } from 'vitest';

import { createPosition } from '../../../../src/editor/core/DocumentPosition.js';
import { DeleteNodeOperation } from '../../../../src/editor/operations/structural/DeleteNodeOperation.js';

describe('DeleteNodeOperation', () => {
  function setup() {
    const parent = document.createElement('div');
    const first = document.createElement('span');
    const target = document.createElement('p');
    const last = document.createElement('strong');

    parent.append(first, target, last);

    return { first, last, parent, target };
  }

  describe('construction', () => {
    it('creates a deletion operation', () => {
      const { target } = setup();

      expect(new DeleteNodeOperation(target).type).toBe('delete-node');
    });

    it('rejects null nodes', () => {
      expect(() => new DeleteNodeOperation(null as unknown as Node)).toThrow();
    });

    it('rejects invalid nodes', () => {
      expect(() => new DeleteNodeOperation({} as Node)).toThrow();
    });

    it('rejects detached nodes', () => {
      expect(() => new DeleteNodeOperation(document.createElement('div'))).toThrow();
    });
  });

  describe('execution', () => {
    it('removes the target node', () => {
      const { parent, target } = setup();

      new DeleteNodeOperation(target).getModifications()[0]!.execute();

      expect(parent.contains(target)).toBe(false);
    });

    it('preserves sibling nodes', () => {
      const { parent, first, target, last } = setup();

      new DeleteNodeOperation(target).getModifications()[0]!.execute();

      expect(Array.from(parent.childNodes)).toEqual([first, last]);
    });

    it('removes nested nodes together with their parent', () => {
      const { target } = setup();
      const child = document.createElement('span');

      target.append(child);

      new DeleteNodeOperation(target).getModifications()[0]!.execute();

      expect(target.parentNode).toBeNull();
      expect(child.parentNode).toBe(target);
    });

    it('rejects execution after the node changes parent', () => {
      const { target } = setup();
      const operation = new DeleteNodeOperation(target);

      const otherParent = document.createElement('div');
      otherParent.append(target);

      expect(() => operation.getModifications()[0]!.execute()).toThrow();
    });
  });

  describe('modification boundaries', () => {
    it('uses the original child index as the start position', () => {
      const { parent, target } = setup();

      const modification = new DeleteNodeOperation(target).getModifications()[0]!;

      expect(modification.from).toEqual(createPosition(parent, 1));
    });

    it('uses the position after the deleted node as the end position', () => {
      const { parent, target } = setup();

      const modification = new DeleteNodeOperation(target).getModifications()[0]!;

      expect(modification.to).toEqual(createPosition(parent, 2));
    });
  });

  describe('position mapping', () => {
    it('preserves positions before the deleted node', () => {
      const { parent, target } = setup();
      const modification = new DeleteNodeOperation(target).getModifications()[0]!;

      modification.execute();

      expect(modification.mapPosition!(createPosition(parent, 0)).offset).toBe(0);
    });

    it('moves positions after the deleted node backward', () => {
      const { parent, target } = setup();

      const modification = new DeleteNodeOperation(target).getModifications()[0]!;
      const position = createPosition(parent, 3);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(2);
    });

    it('maps positions inside the deleted node to its former index', () => {
      const { parent, target } = setup();
      const child = document.createTextNode('Hello');

      target.append(child);

      const modification = new DeleteNodeOperation(target).getModifications()[0]!;

      modification.execute();

      expect(modification.mapPosition!(createPosition(child, 2))).toEqual({
        node: parent,
        offset: 1,
      });
    });

    it('preserves positions in unrelated nodes', () => {
      const { target } = setup();
      const other = document.createTextNode('Other');

      const modification = new DeleteNodeOperation(target).getModifications()[0]!;

      modification.execute();

      const position = createPosition(other, 2);

      expect(modification.mapPosition!(position)).toEqual(position);
    });
  });
});
