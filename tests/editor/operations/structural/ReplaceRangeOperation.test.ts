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
});
