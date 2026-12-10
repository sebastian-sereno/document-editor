import { describe, expect, it } from 'vitest';
import { createPosition } from '../../../../src/editor/core/DocumentPosition';
import { DeleteRangeOperation } from '../../../../src/editor/operations/structural/DeleteRangeOperation';

describe('DeleteRangeOperation', () => {
  it('deletes text within one text node', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello world';

    const text = root.firstChild as Text;

    const operation = new DeleteRangeOperation(createPosition(text, 2), createPosition(text, 5));

    operation.getModifications()[0]!.execute();

    expect(root.textContent).toBe('He world');
  });

  it('deletes content across multiple text nodes', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>Hello <strong>beautiful</strong> world</p>';

    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const end = paragraph.lastChild as Text;

    const operation = new DeleteRangeOperation(createPosition(start, 4), createPosition(end, 3));

    operation.getModifications()[0]!.execute();

    expect(root.textContent).toBe('Hellrld');
  });

  it('preserves content before the range', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello world';

    const text = root.firstChild as Text;

    new DeleteRangeOperation(createPosition(text, 2), createPosition(text, 5))
      .getModifications()[0]!
      .execute();

    expect(root.textContent).toBe('He world');
  });

  it('supports deleting the entire text node', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello';

    const text = root.firstChild as Text;

    new DeleteRangeOperation(createPosition(text, 0), createPosition(text, 5))
      .getModifications()[0]!
      .execute();

    expect(root.textContent).toBe('');
  });

  it('rejects non-text boundaries', () => {
    const root = document.createElement('div');

    expect(
      () => new DeleteRangeOperation(createPosition(root, 0), createPosition(root, 0)),
    ).toThrow('Range boundaries must be text nodes.');
  });

  it('rejects reversed positions', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello';

    const text = root.firstChild as Text;

    expect(
      () => new DeleteRangeOperation(createPosition(text, 4), createPosition(text, 1)),
    ).toThrow();
  });

  it('maps positions inside a deleted range to its start', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello world';

    const text = root.firstChild as Text;

    const modification = new DeleteRangeOperation(
      createPosition(text, 2),
      createPosition(text, 5),
    ).getModifications()[0]!;

    modification.execute();

    const mapped = modification.mapPosition!(createPosition(text, 4));

    expect(mapped.node).toBe(text);
    expect(mapped.offset).toBe(2);
  });

  it('shifts positions after a deletion', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello world';

    const text = root.firstChild as Text;

    const modification = new DeleteRangeOperation(
      createPosition(text, 2),
      createPosition(text, 5),
    ).getModifications()[0]!;

    modification.execute();

    const mapped = modification.mapPosition!(createPosition(text, 8));

    expect(mapped.offset).toBe(5);
  });

  it('preserves positions before a deletion', () => {
    const root = document.createElement('div');
    root.textContent = 'Hello world';

    const text = root.firstChild as Text;

    const modification = new DeleteRangeOperation(
      createPosition(text, 3),
      createPosition(text, 6),
    ).getModifications()[0]!;

    modification.execute();

    const mapped = modification.mapPosition!(createPosition(text, 1));

    expect(mapped.offset).toBe(1);
  });
});
