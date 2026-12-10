import { beforeEach, describe, expect, it } from 'vitest';

import { createPosition } from '../../../../src/editor/core/DocumentPosition.js';
import { InsertTextOperation } from '../../../../src/editor/operations/text/InsertTextOperation.js';

describe('InsertTextOperation', () => {
  let textNode: Text;

  beforeEach(() => {
    textNode = document.createTextNode('Hello World');
  });

  describe('construction', () => {
    it('creates an insertion operation', () => {
      const operation = new InsertTextOperation(createPosition(textNode, 5), ' Beautiful');

      expect(operation.type).toBe('insert-text');
      expect(operation.getModifications()).toHaveLength(1);
    });

    it('rejects an empty string', () => {
      expect(() => new InsertTextOperation(createPosition(textNode, 5), '')).toThrow(
        'Inserted text must be a non-empty string.',
      );
    });

    it('rejects non-text nodes', () => {
      const element = document.createElement('div');

      expect(() => new InsertTextOperation(createPosition(element, 0), 'Hello')).toThrow(
        'Text insertion requires a text node.',
      );
    });

    it('rejects invalid positions', () => {
      expect(() => new InsertTextOperation({ node: textNode, offset: 100 }, 'Hello')).toThrow();
    });
  });

  describe('execution', () => {
    it('inserts text at the beginning', () => {
      const operation = new InsertTextOperation(createPosition(textNode, 0), 'Beautiful ');

      operation.getModifications()[0]!.execute();

      expect(textNode.data).toBe('Beautiful Hello World');
    });

    it('inserts text in the middle', () => {
      const operation = new InsertTextOperation(createPosition(textNode, 5), ' Beautiful');

      operation.getModifications()[0]!.execute();

      expect(textNode.data).toBe('Hello Beautiful World');
    });

    it('inserts text at the end', () => {
      const operation = new InsertTextOperation(createPosition(textNode, 11), '!');

      operation.getModifications()[0]!.execute();

      expect(textNode.data).toBe('Hello World!');
    });

    it('inserts HTML characters as plain text', () => {
      const operation = new InsertTextOperation(
        createPosition(textNode, 0),
        '<strong>Hello</strong>',
      );

      operation.getModifications()[0]!.execute();

      expect(textNode.data).toBe('<strong>Hello</strong>Hello World');
      expect(textNode.parentNode).toBeNull();
    });

    it('supports Unicode characters', () => {
      const operation = new InsertTextOperation(createPosition(textNode, 5), ' 🌍');

      operation.getModifications()[0]!.execute();

      expect(textNode.data).toBe('Hello 🌍 World');
    });
  });

  describe('modification boundaries', () => {
    it('uses the insertion position as both boundaries', () => {
      const position = createPosition(textNode, 5);

      const modification = new InsertTextOperation(position, '!').getModifications()[0]!;

      expect(modification.from).toEqual(position);
      expect(modification.to).toEqual(position);
    });

    it('preserves the original text node reference', () => {
      const modification = new InsertTextOperation(
        createPosition(textNode, 5),
        '!',
      ).getModifications()[0]!;

      modification.execute();

      expect(modification.from.node).toBe(textNode);
      expect(textNode.data).toBe('Hello! World');
    });
  });

  describe('position mapping', () => {
    function mapPosition(
      insertionOffset: number,
      currentOffset: number,
      insertedText: string,
    ): number {
      const operation = new InsertTextOperation(
        createPosition(textNode, insertionOffset),
        insertedText,
      );

      const modification = operation.getModifications()[0]!;

      // Match OperationManager's execution sequence.
      modification.execute();

      // Map the original logical position against the modified DOM.
      return modification.mapPosition!(createPosition(textNode, currentOffset)).offset;
    }

    it('preserves positions before the insertion', () => {
      expect(mapPosition(5, 2, 'ABC')).toBe(2);
    });

    it('moves positions after the insertion', () => {
      expect(mapPosition(5, 8, 'ABC')).toBe(11);
    });

    it('moves positions at the insertion boundary after inserted text', () => {
      expect(mapPosition(5, 5, 'ABC')).toBe(8);
    });

    it('preserves positions in unrelated nodes', () => {
      const otherNode = document.createTextNode('Other');

      const operation = new InsertTextOperation(createPosition(textNode, 5), 'ABC');

      const modification = operation.getModifications()[0]!;

      const mapped = modification.mapPosition!(createPosition(otherNode, 2));

      expect(mapped.node).toBe(otherNode);
      expect(mapped.offset).toBe(2);
    });

    it('handles multi-character insertion correctly', () => {
      expect(mapPosition(5, 10, 'Beautiful')).toBe(19);
    });

    it('handles insertion at offset zero', () => {
      expect(mapPosition(0, 4, 'ABC')).toBe(7);
    });

    it('handles insertion at the end of a text node', () => {
      expect(mapPosition(11, 11, '!')).toBe(12);
    });
  });
});
