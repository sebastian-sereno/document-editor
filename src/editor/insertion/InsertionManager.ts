import type { CaretManager } from '../caret/CaretManager.js';
import type { DocumentPosition } from '../core/DocumentPosition.js';
import type { CursorManager } from '../cursors/CursorManager.js';
import type { Operation, OperationModification } from '../operations/Operation.js';
import type { OperationManager } from '../operations/OperationManager.js';
import type { OperationResult } from '../operations/OperationResult.js';

import { InsertNodeOperation } from '../operations/structural/InsertNodeOperation.js';
import { InsertTextOperation } from '../operations/text/InsertTextOperation.js';

class MultipleInsertTextOperation implements Operation {
  readonly type = 'insert-text-multiple';

  constructor(
    private readonly positions: readonly DocumentPosition[],
    private readonly text: string,
  ) {}

  getModifications(): readonly OperationModification[] {
    if (typeof this.text !== 'string' || this.text.length === 0) {
      throw new TypeError('Inserted text must be a non-empty string.');
    }

    if (this.positions.length === 0) {
      throw new Error('At least one insertion position is required.');
    }

    const modifications = this.positions.flatMap((position) =>
      new InsertTextOperation(position, this.text).getModifications(),
    );

    const seen = new Map<Node, Set<number>>();

    for (const modification of modifications) {
      const { node, offset } = modification.from;

      let offsets = seen.get(node);

      if (!offsets) {
        offsets = new Set<number>();
        seen.set(node, offsets);
      }

      if (offsets.has(offset)) {
        throw new Error('Duplicate cursor positions are not allowed.');
      }

      offsets.add(offset);
    }

    return modifications;
  }
}

export class InsertionManager {
  constructor(
    private readonly operations: OperationManager,
    private readonly caret: CaretManager,
    private readonly cursors: CursorManager,
  ) {}

  private createFailure(error: unknown): OperationResult {
    const startedAt = Date.now();
    const id = `operation-failed-${startedAt.toString(16).slice(-8)}`;

    return this.operations.createFailedResult(id, 'insertion', startedAt, error);
  }

  insertText(text: string): OperationResult {
    return this.insertTextAt(this.caret.get(), text);
  }

  insertTextAt(position: DocumentPosition, text: string): OperationResult {
    try {
      return this.operations.execute(new InsertTextOperation(position, text));
    } catch (error) {
      return this.createFailure(error);
    }
  }

  insertTextAtCursors(text: string): OperationResult {
    try {
      this.assertValidText(text);

      const cursors = this.cursors.getAll();

      if (cursors.length === 0) {
        return this.createFailure(new Error('No active cursors available for insertion.'));
      }

      const positions = cursors.map((cursor) => cursor.position);

      return this.operations.execute(new MultipleInsertTextOperation(positions, text));
    } catch (error) {
      return this.createFailure(error);
    }
  }

  insertNodeAt(position: DocumentPosition, node: Node): OperationResult {
    try {
      return this.operations.execute(new InsertNodeOperation(position, node));
    } catch (error) {
      return this.createFailure(error);
    }
  }

  insertNode(node: Node): OperationResult {
    return this.insertNodeAt(this.caret.get(), node);
  }

  private assertValidText(text: string): void {
    if (typeof text !== 'string' || text.length === 0) {
      throw new TypeError('Inserted text must be a non-empty string.');
    }
  }
}
