export { createPosition, type DocumentPosition, getNodeLength } from './core/DocumentPosition.js';
export { createDocumentRange, type DocumentRange } from './core/DocumentRange.js';
export { Editor, type EditorOptions } from './Editor.js';
export { EditingManager } from './editing/EditingManager.js';
export { type HTMLInsertionOptions, InsertionManager } from './insertion/InsertionManager.js';
export type { OperationResult, OperationStatus } from './operations/OperationResult.js';
export { DeleteNodeOperation } from './operations/structural/DeleteNodeOperation.js';
export { DeleteRangeOperation } from './operations/structural/DeleteRangeOperation.js';
export {
  InsertNodeOperation,
  type NodeInsertionMode,
  type NodeInsertionOptions,
} from './operations/structural/InsertNodeOperation.js';
export { MergeTextOperation } from './operations/structural/MergeTextOperation.js';
export { ReplaceRangeOperation } from './operations/structural/ReplaceRangeOperation.js';
export { SplitTextOperation } from './operations/structural/SplitTextOperation.js';
export type { Selection, SelectionDirection } from './selection/Selection.js';
