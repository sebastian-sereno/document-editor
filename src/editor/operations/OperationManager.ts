import type { CaretManager } from '../caret/CaretManager.js';
import type { EditorDocument } from '../core/Document.js';
import type { DocumentPosition } from '../core/DocumentPosition.js';
import type { CursorManager } from '../cursors/CursorManager.js';
import type { SelectionManager } from '../selection/SelectionManager.js';
import type { TransactionManager } from '../transactions/TransactionManager.js';
import type { Operation, OperationContext, OperationModification } from './Operation.js';
import type { OperationResult } from './OperationResult.js';

export interface OperationManagerOptions {
  readonly allowNestedTransactions?: boolean;
  readonly caret?: CaretManager;
  readonly cursors?: CursorManager;
  readonly selection?: SelectionManager;
}

interface PreparedModification {
  readonly modification: OperationModification;
  readonly originalIndex: number;
  readonly start: DocumentPosition;
  readonly end: DocumentPosition;
}

export class OperationManager {
  private nextId = 1;

  constructor(
    private readonly document: EditorDocument,
    private readonly transactions: TransactionManager,
    private readonly options: OperationManagerOptions = {},
  ) {}

  execute(operation: Operation): OperationResult {
    const startedAt = Date.now();
    const id = `operation-${this.nextId++}`;
    const context: OperationContext = { id };

    let transactionStarted = false;
    let modificationsExecuted = 0;

    try {
      this.assertValidOperation(operation);

      if (
        this.transactions.hasActiveTransaction() &&
        this.options.allowNestedTransactions === false
      ) {
        throw new Error('Executing operations inside an active transaction is disabled.');
      }

      if (operation.validate && !operation.validate(context)) {
        throw new Error('Operation validation failed.');
      }

      const modifications = this.sortModifications(
        this.prepareModifications(operation.getModifications()),
      );

      this.assertNoOverlaps(modifications);

      this.transactions.begin();
      transactionStarted = true;

      operation.beforeExecute?.(context);

      for (const item of modifications) {
        // Earlier modifications must not invalidate later
        // modifications in descending document order.
        this.assertValidPosition(item.start);
        this.assertValidPosition(item.end);

        item.modification.execute();
        modificationsExecuted++;

        const mapper = item.modification.mapPosition ?? ((position: DocumentPosition) => position);

        // Each manager validates mapped positions before committing
        // its own logical state.
        this.options.caret?.reconcile(mapper);
        this.options.cursors?.reconcile(mapper);
        this.options.selection?.reconcile(mapper);
      }

      operation.afterExecute?.(context);

      if (operation.validateResult && !operation.validateResult(context)) {
        throw new Error('Operation result validation failed.');
      }

      this.transactions.commit();

      return this.createResult(id, operation.type, startedAt, modificationsExecuted, 'success');
    } catch (cause) {
      const error = this.toError(cause);

      if (transactionStarted) {
        if (!this.transactions.hasActiveTransaction()) {
          // A nested operation or commit failure may already have rolled back
          // the joined transaction before control returns to this operation.
          return this.createResult(
            id,
            operation?.type ?? 'unknown',
            startedAt,
            modificationsExecuted,
            'rolled-back',
            error,
          );
        }

        try {
          this.transactions.rollback();

          return this.createResult(
            id,
            operation?.type ?? 'unknown',
            startedAt,
            modificationsExecuted,
            'rolled-back',
            error,
          );
        } catch (rollbackCause) {
          const rollbackError = this.toError(rollbackCause);

          return this.createResult(
            id,
            operation?.type ?? 'unknown',
            startedAt,
            modificationsExecuted,
            'failed',
            new AggregateError([error, rollbackError], 'Operation failed and rollback failed.'),
          );
        }
      }

      return this.createResult(
        id,
        operation?.type ?? 'unknown',
        startedAt,
        modificationsExecuted,
        'failed',
        error,
      );
    }
  }

  private assertValidOperation(operation: Operation): void {
    if (!operation || typeof operation !== 'object') {
      throw new TypeError('Invalid operation.');
    }

    if (typeof operation.type !== 'string' || operation.type.trim().length === 0) {
      throw new TypeError('Operation type must be a non-empty string.');
    }

    if (typeof operation.getModifications !== 'function') {
      throw new TypeError('Operation must implement getModifications().');
    }
  }

  private prepareModifications(
    modifications: readonly OperationModification[],
  ): PreparedModification[] {
    if (!Array.isArray(modifications)) {
      throw new TypeError('Operation modifications must be an array.');
    }

    return modifications.map((modification, originalIndex) => {
      if (
        !modification ||
        typeof modification !== 'object' ||
        typeof modification.execute !== 'function'
      ) {
        throw new TypeError('Invalid operation modification.');
      }

      this.assertValidPosition(modification.from);
      this.assertValidPosition(modification.to);

      if (
        modification.mapPosition !== undefined &&
        typeof modification.mapPosition !== 'function'
      ) {
        throw new TypeError('Invalid position mapper.');
      }

      if (this.comparePositions(modification.from, modification.to) > 0) {
        throw new RangeError('Modification start cannot be after its end.');
      }

      return {
        end: modification.to,
        modification,
        originalIndex,
        start: modification.from,
      };
    });
  }

  private assertValidPosition(position: DocumentPosition): void {
    if (!this.document.validatePosition(position)) {
      throw new RangeError('Operation position is outside the editor document or invalid.');
    }
  }

  private comparePositions(left: DocumentPosition, right: DocumentPosition): number {
    const root = this.document.getRoot();
    const ownerDocument = root.ownerDocument;

    if (!ownerDocument) {
      throw new Error('Unable to resolve the document owning the editor root.');
    }

    const leftRange = ownerDocument.createRange();
    const rightRange = ownerDocument.createRange();

    leftRange.setStart(left.node, left.offset);
    leftRange.collapse(true);

    rightRange.setStart(right.node, right.offset);
    rightRange.collapse(true);

    return leftRange.compareBoundaryPoints(0, rightRange);
  }

  private rangesOverlap(first: PreparedModification, second: PreparedModification): boolean {
    const compare = this.comparePositions.bind(this);

    const firstZeroWidth = compare(first.start, first.end) === 0;

    const secondZeroWidth = compare(second.start, second.end) === 0;

    const startsEqual = compare(first.start, second.start) === 0;

    if (firstZeroWidth && secondZeroWidth && startsEqual) {
      return true;
    }

    if (firstZeroWidth) {
      return compare(first.start, second.start) > 0 && compare(first.start, second.end) < 0;
    }

    if (secondZeroWidth) {
      return compare(second.start, first.start) > 0 && compare(second.start, first.end) < 0;
    }

    return compare(first.start, second.end) < 0 && compare(second.start, first.end) < 0;
  }

  private assertNoOverlaps(modifications: readonly PreparedModification[]): void {
    for (let i = 0; i < modifications.length; i++) {
      for (let j = i + 1; j < modifications.length; j++) {
        if (this.rangesOverlap(modifications[i]!, modifications[j]!)) {
          throw new Error('Overlapping operation modifications detected.');
        }
      }
    }
  }

  private sortModifications(modifications: PreparedModification[]): PreparedModification[] {
    return [...modifications].sort((a, b) => {
      const startOrder = this.comparePositions(b.start, a.start);

      if (startOrder !== 0) {
        return startOrder;
      }

      const endOrder = this.comparePositions(b.end, a.end);

      if (endOrder !== 0) {
        return endOrder;
      }

      return a.originalIndex - b.originalIndex;
    });
  }

  private toError(cause: unknown): Error {
    return cause instanceof Error ? cause : new Error(String(cause));
  }

  private createResult(
    id: string,
    type: string,
    startedAt: number,
    modificationsExecuted: number,
    status: OperationResult['status'],
    error?: Error,
  ): OperationResult {
    const completedAt = Date.now();

    return {
      completedAt,
      duration: completedAt - startedAt,
      error,
      id,
      modificationsExecuted,
      startedAt,
      status,
      type,
    };
  }

  createFailedResult(
    id: string,
    type: string,
    startedAt: number,
    error: unknown,
    modificationsExecuted = 0,
    status: OperationResult['status'] = 'failed',
  ): OperationResult {
    return this.createResult(
      id,
      type,
      startedAt,
      modificationsExecuted,
      status,
      this.toError(error),
    );
  }
}
