import type { ParsedItem } from '@/lib/parser/types';

/** An item with the date it is stored and sorted under. */
export interface DatedItem<T> {
  item: T;
  publishedAt: number;
}

/**
 * Sort date per item of one fetch, in feed order. Items without a date use `now`. Items that share a
 * date (undated ones, or feeds that only give the day) get a few extra milliseconds, more for the ones
 * listed first, so "newest first" keeps the order of the feed instead of a random one.
 */
export function withDates<T extends Pick<ParsedItem, 'publishedAt'>>(items: readonly T[], now: number): DatedItem<T>[] {
  const laterWithSameDate = new Map<number, number>();
  const out: DatedItem<T>[] = [];
  for (const item of [...items].reverse()) {
    const date = item.publishedAt ?? now;
    const offset = laterWithSameDate.get(date) ?? 0;
    laterWithSameDate.set(date, offset + 1);
    out.push({ item, publishedAt: date + offset });
  }
  return out.reverse();
}

/** The `keep` newest items, newest first. */
function newest<T>(items: readonly DatedItem<T>[], keep: number): DatedItem<T>[] {
  return [...items].sort((a, b) => b.publishedAt - a.publishedAt).slice(0, keep);
}

/**
 * The items that still fit in the newest `keep` articles next to the dates already stored. The rest
 * would be pruned right after the insert and come back as "new" on every sync.
 */
export function fitsRetention<T>(items: readonly DatedItem<T>[], storedDates: readonly number[], keep: number): DatedItem<T>[] {
  return newest(items, keep).filter(
    (candidate, rank) => rank + storedDates.filter((date) => date >= candidate.publishedAt).length < keep,
  );
}
