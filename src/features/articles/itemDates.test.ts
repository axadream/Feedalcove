import { describe, expect, it } from 'vitest';
import { fitsRetention, withDates } from './itemDates';

const NOW = 1_000_000;
const item = (name: string, publishedAt: number | null) => ({ name, publishedAt });
const names = (list: { item: { name: string } }[]) => list.map((d) => d.item.name);

describe('withDates', () => {
  it('keeps the feed order for items without a date', () => {
    const dated = withDates([item('a', null), item('b', null), item('c', null)], NOW);
    expect(names(fitsRetention(dated, [], 3))).toEqual(['a', 'b', 'c']);
  });

  it('keeps the feed order for items with the same date and leaves unique dates alone', () => {
    const dated = withDates([item('a', 500), item('b', 500), item('c', 900)], NOW);
    expect(dated.map((d) => d.publishedAt)).toEqual([501, 500, 900]);
  });
});

describe('fitsRetention', () => {
  it('drops items older than the newest articles already stored', () => {
    const dated = withDates([item('new', 90), item('old', 10)], NOW);
    expect(names(fitsRetention(dated, [80, 70], 2))).toEqual(['new']);
  });

  it('keeps everything while there is room', () => {
    const dated = withDates([item('a', 30), item('b', 20)], NOW);
    expect(names(fitsRetention(dated, [40], 3))).toEqual(['a', 'b']);
  });
});
