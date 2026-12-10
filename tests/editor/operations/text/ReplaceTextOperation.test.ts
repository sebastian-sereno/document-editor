import { describe, expect, it } from 'vitest';

import { createPosition } from '../../../../src/editor/core/DocumentPosition.js';
import { ReplaceTextOperation } from '../../../../src/editor/operations/text/ReplaceTextOperation.js';

describe('ReplaceTextOperation', () => {
  function setup(value = 'Hello world') {
    const node = document.createTextNode(value);

    return {
      node,
      operation: (start: number, end: number, replacement: string) =>
        new ReplaceTextOperation(
          createPosition(node, start),
          createPosition(node, end),
          replacement,
        ),
    };
  }

  describe('construction', () => {
    it('creates a replacement operation', () => {
      const { operation } = setup();

      expect(operation(0, 5, 'Hi').type).toBe('replace-text');
    });

    it('rejects non-string replacements', () => {
      const { node } = setup();

      expect(
        () =>
          new ReplaceTextOperation(
            createPosition(node, 0),
            createPosition(node, 5),
            null as unknown as string,
          ),
      ).toThrow();
    });

    it('rejects positions in different nodes', () => {
      const first = document.createTextNode('Hello');
      const second = document.createTextNode('World');

      expect(
        () => new ReplaceTextOperation(createPosition(first, 0), createPosition(second, 2), 'Hi'),
      ).toThrow();
    });

    it('rejects non-text nodes', () => {
      const element = document.createElement('div');

      expect(
        () =>
          new ReplaceTextOperation(createPosition(element, 0), createPosition(element, 0), 'Hi'),
      ).toThrow();
    });

    it('rejects invalid positions', () => {
      const node = document.createTextNode('Hello');

      expect(
        () => new ReplaceTextOperation({ node, offset: 10 }, { node, offset: 12 }, 'Hi'),
      ).toThrow();
    });

    it('rejects reversed ranges', () => {
      const { operation } = setup();

      expect(() => operation(5, 2, 'Hi')).toThrow();
    });

    it('allows an empty replacement', () => {
      const { operation } = setup();

      expect(() => operation(0, 5, '')).not.toThrow();
    });
  });

  describe('execution', () => {
    it('replaces text at the beginning', () => {
      const { node, operation } = setup();

      operation(0, 5, 'Hi').getModifications()[0]!.execute();

      expect(node.data).toBe('Hi world');
    });

    it('replaces text in the middle', () => {
      const { node, operation } = setup();

      operation(6, 11, 'there').getModifications()[0]!.execute();

      expect(node.data).toBe('Hello there');
    });

    it('replaces text at the end', () => {
      const { node, operation } = setup();

      operation(6, 11, '!').getModifications()[0]!.execute();

      expect(node.data).toBe('Hello !');
    });

    it('replaces the entire text', () => {
      const { node, operation } = setup();

      operation(0, 11, 'Goodbye').getModifications()[0]!.execute();

      expect(node.data).toBe('Goodbye');
    });

    it('supports empty replacement strings', () => {
      const { node, operation } = setup();

      operation(5, 11, '').getModifications()[0]!.execute();

      expect(node.data).toBe('Hello');
    });

    it('supports Unicode characters', () => {
      const { node, operation } = setup('Hello world');

      operation(6, 11, '🌍').getModifications()[0]!.execute();

      expect(node.data).toBe('Hello 🌍');
    });

    it('supports insertion through an empty range', () => {
      const { node, operation } = setup();

      operation(5, 5, ' beautiful').getModifications()[0]!.execute();

      expect(node.data).toBe('Hello beautiful world');
    });
  });

  describe('position mapping', () => {
    it('preserves positions before replacement', () => {
      const { node, operation } = setup();

      const modification = operation(3, 7, 'X').getModifications()[0]!;
      const position = createPosition(node, 1);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(1);
    });

    it('maps positions inside replacement to its end', () => {
      const { node, operation } = setup();

      const modification = operation(2, 7, 'XYZ').getModifications()[0]!;
      const position = createPosition(node, 4);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(5);
    });

    it('maps the replacement end to the replacement end', () => {
      const { node, operation } = setup();

      const modification = operation(2, 7, 'XYZ').getModifications()[0]!;
      const position = createPosition(node, 7);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(5);
    });

    it('adjusts positions after replacement', () => {
      const node = document.createTextNode('Hello World');

      const start = createPosition(node, 2);
      const end = createPosition(node, 5);
      const current = createPosition(node, 8);

      const modification = new ReplaceTextOperation(start, end, 'i').getModifications()[0]!;

      modification.execute();

      expect(modification.mapPosition!(current)).toEqual({ node, offset: 6 });
    });

    it('preserves positions in unrelated nodes', () => {
      const { operation } = setup();
      const other = document.createTextNode('Other');

      const modification = operation(2, 5, 'XYZ').getModifications()[0]!;
      const position = createPosition(other, 2);

      modification.execute();

      expect(modification.mapPosition!(position)).toEqual(position);
    });

    it('handles replacement at offset zero', () => {
      const { node, operation } = setup();

      const modification = operation(0, 3, 'XYZ').getModifications()[0]!;
      const position = createPosition(node, 5);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(5);
    });

    it('handles replacement at the end of a text node', () => {
      const { node, operation } = setup();

      const modification = operation(6, 11, 'XYZ').getModifications()[0]!;
      const position = createPosition(node, 11);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(9);
    });

    it('handles replacement with an empty string', () => {
      const { node, operation } = setup();

      const modification = operation(2, 7, '').getModifications()[0]!;
      const position = createPosition(node, 8);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(3);
    });

    it('handles insertion through an empty range', () => {
      const { node, operation } = setup();

      const modification = operation(5, 5, 'XYZ').getModifications()[0]!;
      const position = createPosition(node, 8);

      modification.execute();

      expect(modification.mapPosition!(position).offset).toBe(11);
    });
  });
});
