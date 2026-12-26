import {
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type QueryDocumentSnapshot,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from './firebase.ts';

export type FirestoreCursor = QueryDocumentSnapshot<DocumentData> | null;

export interface PaginatedResult<T> {
  items: T[];
  cursor: FirestoreCursor;
  hasMore: boolean;
}

const DEFAULT_MAX_BATCH_OPS = 400;

/**
 * Queues Firestore mutations and commits them in atomic writeBatch chunks
 * well below Firestore's 500-operation per-batch limit.
 */
export class BatchWriter {
  private ops: Array<(batch: WriteBatch) => void> = [];

  set(ref: DocumentReference<DocumentData>, data: DocumentData): this {
    this.ops.push((batch) => batch.set(ref, data));
    return this;
  }

  update(ref: DocumentReference<DocumentData>, data: DocumentData): this {
    this.ops.push((batch) => batch.update(ref, data));
    return this;
  }

  delete(ref: DocumentReference<unknown, DocumentData>): this {
    this.ops.push((batch) => batch.delete(ref));
    return this;
  }

  get size(): number {
    return this.ops.length;
  }

  async flush(maxChunkSize = DEFAULT_MAX_BATCH_OPS): Promise<void> {
    if (this.ops.length === 0) return;
    const queued = this.ops;
    this.ops = [];
    for (let i = 0; i < queued.length; i += maxChunkSize) {
      const batch = writeBatch(db);
      const slice = queued.slice(i, i + maxChunkSize);
      for (const op of slice) {
        op(batch);
      }
      await batch.commit();
    }
  }
}

export function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object' && val !== null) {
    if ('toMillis' in val && typeof (val as { toMillis?: unknown }).toMillis === 'function') {
      return (val as { toMillis: () => number }).toMillis();
    }
    if ('toDate' in val && typeof (val as { toDate?: unknown }).toDate === 'function') {
      return (val as { toDate: () => Date }).toDate().getTime();
    }
    if ('seconds' in val && typeof (val as { seconds?: unknown }).seconds === 'number') {
      return (val as { seconds: number }).seconds * 1000;
    }
  }
  return 0;
}

/**
 * Merges a primary list (e.g. live snapshot) with older paginated items,
 * keeping the primary version on duplicate IDs.
 */
export function mergeById<T extends { id: string }>(primary: T[], secondary: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of primary) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  for (const item of secondary) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}
