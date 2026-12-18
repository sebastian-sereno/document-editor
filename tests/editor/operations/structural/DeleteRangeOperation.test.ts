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

  it('maps cross-node positions after the end boundary into the surviving end node', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>Hello <strong>beautiful</strong> world</p>';
    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const end = paragraph.lastChild as Text;
    const modification = new DeleteRangeOperation(
      createPosition(start, 4),
      createPosition(end, 3),
    ).getModifications()[0]!;
    const afterEnd = createPosition(end, 5);
    const atEnd = createPosition(end, 3);

    modification.execute();

    const mappedAfter = modification.mapPosition!(afterEnd);
    const mappedBoundary = modification.mapPosition!(atEnd);
    expect(mappedAfter.node).toBe(end);
    expect(mappedAfter.offset).toBe(2);
    expect(mappedBoundary.node).toBe(start);
    expect(mappedBoundary.offset).toBe(4);
  });

  it('reconciles ancestor child offsets when intermediate elements are removed', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>abc</p><p>middle</p><p>xyz</p>';
    const first = root.children[0]!.firstChild as Text;
    const last = root.children[2]!.firstChild as Text;
    const originalAfter = createPosition(root, 3);
    const modification = new DeleteRangeOperation(
      createPosition(first, 1),
      createPosition(last, 1),
    ).getModifications()[0]!;

    modification.execute();
    const mapped = modification.mapPosition!(originalAfter);

    expect(root.childNodes).toHaveLength(2);
    expect(mapped.node).toBe(root);
    expect(mapped.offset).toBe(2);
  });

  it('maps positions in fully removed intermediate text nodes to the deletion boundary', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>a<b>middle</b>z</p>';
    const paragraph = root.querySelector('p')!;
    const start = paragraph.firstChild as Text;
    const middle = paragraph.querySelector('b')!.firstChild as Text;
    const end = paragraph.lastChild as Text;
    const modification = new DeleteRangeOperation(
      createPosition(start, 1),
      createPosition(end, 0),
    ).getModifications()[0]!;
    const original = createPosition(middle, 2);

    modification.execute();
    const mapped = modification.mapPosition!(original);

    expect(mapped.node).toBe(start);
    expect(mapped.offset).toBe(1);
  });
});
