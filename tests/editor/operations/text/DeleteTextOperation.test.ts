import { describe, expect, it } from 'vitest';

import { createPosition } from '../../../../src/editor/core/DocumentPosition.js';
import { DeleteTextOperation } from '../../../../src/editor/operations/text/DeleteTextOperation.js';

describe('DeleteTextOperation', () => {
  function setup(value = 'Hello world') {
    const node = document.createTextNode(value);

    return {
      node,
      operation: (start: number, end: number) =>
        new DeleteTextOperation(createPosition(node, start), createPosition(node, end)),
    };
  }

  describe('construction', () => {
    it('creates a deletion operation', () => {
      const { operation } = setup();

      expect(operation(0, 5).type).toBe('delete-text');
    });

    it('rejects positions in different nodes', () => {
      const first = document.createTextNode('Hello');
      const second = document.createTextNode('World');

      expect(
        () => new DeleteTextOperation(createPosition(first, 0), createPosition(second, 2)),
      ).toThrow();
    });

    it('rejects non-text nodes', () => {
      const element = document.createElement('div');

      expect(
        () => new DeleteTextOperation(createPosition(element, 0), createPosition(element, 0)),
      ).toThrow();
    });

    it('rejects invalid positions', () => {
      const node = document.createTextNode('Hello');

      expect(() => new DeleteTextOperation({ node, offset: 10 }, { node, offset: 12 })).toThrow();
    });

    it('rejects reversed ranges', () => {
      const { operation } = setup();

      expect(() => operation(5, 2)).toThrow();
    });
  });

  describe('execution', () => {
    it('deletes text at the beginning', () => {
      const { node, operation } = setup();

      operation(0, 6).getModifications()[0]!.execute();

      expect(node.data).toBe('world');
    });

    it('deletes text in the middle', () => {
      const { node, operation } = setup();

      operation(2, 7).getModifications()[0]!.execute();

      expect(node.data).toBe('Heorld');
    });

    it('deletes text at the end', () => {
      const { node, operation } = setup();

      operation(5, 11).getModifications()[0]!.execute();

      expect(node.data).toBe('Hello');
    });

    it('deletes the entire text', () => {
      const { node, operation } = setup();

      operation(0, 11).getModifications()[0]!.execute();

      expect(node.data).toBe('');
    });

    it('supports Unicode characters', () => {
      const { node, operation } = setup('Hello 🌍');

      operation(6, 8).getModifications()[0]!.execute();

      expect(node.data).toBe('Hello ');
    });

    it('supports an empty range', () => {
      const { node, operation } = setup();

      operation(3, 3).getModifications()[0]!.execute();

      expect(node.data).toBe('Hello world');
    });
  });

  describe('modification boundaries', () => {
    it('uses the supplied start and end positions', () => {
      const { node, operation } = setup();

      const modification = operation(2, 7).getModifications()[0]!;

      expect(modification.from).toEqual(createPosition(node, 2));
      expect(modification.to).toEqual(createPosition(node, 7));
    });
  });

  describe('position mapping', () => {
    it('preserves positions before deletion', () => {
      const { node, operation } = setup();

      const modification = operation(3, 7).getModifications()[0]!;
      const position = createPosition(node, 1);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(1);
    });

    it('maps positions inside deletion to its start', () => {
      const { node, operation } = setup();

      const modification = operation(2, 7).getModifications()[0]!;
      const position = createPosition(node, 4);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(2);
    });

    it('maps the deletion end to its start', () => {
      const node = document.createTextNode('Hello World');
      const start = createPosition(node, 2);
      const end = createPosition(node, 7);
      const current = createPosition(node, 7);

      const modification = new DeleteTextOperation(start, end).getModifications()[0]!;

      modification.execute();

      expect(modification.mapPosition!(current)).toEqual({ node, offset: 2 });
    });

    it('moves positions after deletion backward', () => {
      const { node, operation } = setup();

      const modification = operation(2, 5).getModifications()[0]!;
      const position = createPosition(node, 8);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(5);
    });

    it('preserves positions in unrelated nodes', () => {
      const { operation } = setup();
      const other = document.createTextNode('Other');

      const modification = operation(2, 5).getModifications()[0]!;
      const position = createPosition(other, 2);

      modification.execute();

      expect(modification.mapPosition!(position)).toEqual(position);
    });

    it('handles deletion at offset zero', () => {
      const { node, operation } = setup();

      const modification = operation(0, 3).getModifications()[0]!;
      const position = createPosition(node, 5);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(2);
    });

    it('handles deletion at the end of a text node', () => {
      const { node, operation } = setup();

      const modification = operation(6, 11).getModifications()[0]!;
      const position = createPosition(node, 11);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(6);
    });
  });
});
