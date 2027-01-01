import { z } from 'zod';

import { readStored, type TextStorage } from '../lib/storage.ts';

const DRAFTS = 'rms:draft:';

/** An empty field, a switch that is off and a list without anything say nothing. Neither does the name of a line, which nobody sees. */
function withoutNothing(value: unknown): unknown {
  if (value === '' || value === null || value === undefined || value === false) return undefined;
  if (Array.isArray(value)) {
    const kept = value.map(withoutNothing).filter((one) => one !== undefined);
    return kept.length > 0 ? kept : undefined;
  }
  if (typeof value !== 'object') return value;
  const kept = Object.entries(value).flatMap(([name, one]) => {
    const rest = name === 'key' ? undefined : withoutNothing(one);
    return rest === undefined ? [] : [[name, rest] as const];
  });
  return kept.length > 0 ? Object.fromEntries(kept.toSorted(([one], [other]) => one.localeCompare(other))) : undefined;
}

/** Whether there is more in a form than in an empty one. */
export function hasMore(entered: unknown, empty: unknown): boolean {
  return JSON.stringify(withoutNothing(entered)) !== JSON.stringify(withoutNothing(empty));
}

/** Where the draft of a person lies. Without a person it is the place that every draft had before there was signing in. */
export function draftKey(storageKey: string, owner: string | undefined): string {
  return owner === undefined ? storageKey : `${storageKey}:${owner}`;
}

const draftSchema = z.object({ isWritten: z.boolean().optional(), sent: z.unknown().optional() });

/** Kinds of the forms in which something of the person waits, for example `goods_receipt`. */
export function findUnsent(storage: (TextStorage & Pick<Storage, 'key' | 'length'>) | undefined, owner: string): string[] {
  if (!storage) return [];
  const keys = Array.from({ length: storage.length }, (_, place) => storage.key(place) ?? '');
  const own = keys.filter((key) => key.startsWith(DRAFTS) && key.endsWith(`:${owner}`));
  const waiting = own.filter((key) => {
    const draft = readStored(storage, key, draftSchema);
    return draft !== undefined && (draft.isWritten === true || draft.sent !== undefined);
  });
  return [...new Set(waiting.map((key) => key.slice(DRAFTS.length).split(':')[0] ?? ''))].toSorted();
}
