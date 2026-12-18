import { describe, expect, it } from 'vitest';

import { createPosition } from '../../../../src/editor/core/DocumentPosition.js';
import { ReplaceRangeOperation } from '../../../../src/editor/operations/structural/ReplaceRangeOperation.js';

describe('ReplaceRangeOperation', () => {
  it('replaces text within one text node', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello world';

    const text = root.firstChild as Text;

    const operation = new ReplaceRangeOperation(
      createPosition(text, 2),
      createPosition(text, 5),
      'y',
    );

    operation.getModifications()[0]!.execute();

    expect(root.textContent).toBe('Hey world');
  });

  it('replaces content across multiple text nodes', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>Hello <strong>beautiful</strong> world</p>';

    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const end = paragraph.lastChild as Text;

    const operation = new ReplaceRangeOperation(
      createPosition(start, 5),
      createPosition(end, 3),
      'everyone',
    );

    operation.getModifications()[0]!.execute();

    expect(root.textContent).toBe('Helloeveryonerld');
  });

  it('deletes selected content when replacement is empty', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello world';

    const text = root.firstChild as Text;

    new ReplaceRangeOperation(createPosition(text, 2), createPosition(text, 5), '')
      .getModifications()[0]!
      .execute();

    expect(root.textContent).toBe('He world');
  });

  it('inserts replacement text at the selection start', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello';

    const text = root.firstChild as Text;

    const modification = new ReplaceRangeOperation(
      createPosition(text, 1),
      createPosition(text, 4),
      'XYZ',
    ).getModifications()[0]!;

    modification.execute();

    expect(root.textContent).toBe('HXYZo');
  });

  it('maps positions inside the replaced range to replacement end', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello world';

    const text = root.firstChild as Text;

    const modification = new ReplaceRangeOperation(
      createPosition(text, 2),
      createPosition(text, 5),
      'XYZ',
    ).getModifications()[0]!;

    // Capture before DOM modification.
    const originalPosition = {
      node: text,
      offset: 3,
    };

    modification.execute();

    const mapped = modification.mapPosition!(originalPosition);

    expect(mapped.node.textContent).toBe('XYZ');
    expect(mapped.offset).toBe(3);
  });

  it('preserves positions before the replaced range', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello world';

    const text = root.firstChild as Text;

    const modification = new ReplaceRangeOperation(
      createPosition(text, 2),
      createPosition(text, 5),
      'XYZ',
    ).getModifications()[0]!;

    modification.execute();

    const mapped = modification.mapPosition!(createPosition(text, 1));

    expect(mapped.node).toBe(text);
    expect(mapped.offset).toBe(1);
  });

  it('shifts positions after a cross-node replacement', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>Hello <strong>beautiful</strong> world</p>';

    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const end = paragraph.lastChild as Text;

    const modification = new ReplaceRangeOperation(
      createPosition(start, 4),
      createPosition(end, 3),
      'everyone',
    ).getModifications()[0]!;

    // Capture the original logical position before modifying the DOM.
    const originalPosition = {
      node: end,
      offset: 5,
    };

    modification.execute();

    const mapped = modification.mapPosition!(originalPosition);

    expect(mapped.node).toBe(end);
    expect(mapped.offset).toBe(2);
  });

  it('rejects non-string replacement values', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello';

    const text = root.firstChild as Text;

    expect(
      () =>
        new ReplaceRangeOperation(createPosition(text, 0), createPosition(text, 2), null as never),
    ).toThrow('Replacement must be a string.');
  });

  it('maps same-node positions after the range to the split suffix node', () => {
    const root = document.createElement('div');
    root.textContent = 'abcdefgh';
    const text = root.firstChild as Text;
    const modification = new ReplaceRangeOperation(
      createPosition(text, 2),
      createPosition(text, 5),
      'XYZ',
    ).getModifications()[0]!;
    const originalAfter = createPosition(text, 7);

    modification.execute();
    const mapped = modification.mapPosition!(originalAfter);

    expect(root.textContent).toBe('abXYZfgh');
    expect(mapped.node).not.toBe(text);
    expect(mapped.node.nodeType).toBe(Node.TEXT_NODE);
    expect(mapped.offset).toBe(2);
  });

  it('reconciles ancestor child offsets when intermediate elements are removed', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>abc</p><p>middle</p><p>xyz</p>';
    const first = root.children[0]!.firstChild as Text;
    const last = root.children[2]!.firstChild as Text;
    const originalAfter = createPosition(root, 3);
    const modification = new ReplaceRangeOperation(
      createPosition(first, 1),
      createPosition(last, 1),
      'X',
    ).getModifications()[0]!;

    modification.execute();
    const mapped = modification.mapPosition!(originalAfter);

    expect(root.childNodes).toHaveLength(3);
    expect(mapped.node).toBe(root);
    expect(mapped.offset).toBe(2);
  });

  it('maps positions in intermediate nodes to the replacement end', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>a<b>middle</b>z</p>';
    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const middle = paragraph.querySelector('b')!.firstChild as Text;
    const end = paragraph.lastChild as Text;
    const modification = new ReplaceRangeOperation(
      createPosition(start, 1),
      createPosition(end, 0),
      'X',
    ).getModifications()[0]!;
    const original = createPosition(middle, 2);

    modification.execute();
    const mapped = modification.mapPosition!(original);

    expect(root.textContent).toBe('aXz');
    expect(mapped.node).toBe(root.querySelector('p')!.childNodes[1]);
    expect(mapped.offset).toBe(1);
  });
});
