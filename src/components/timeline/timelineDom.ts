/* How code outside a row finds the timeline list and its rows. */

import { neighbourArticleId } from '@/store/selectors';
import { useUiStore } from '@/store/uiStore';

export const TIMELINE_LIST_ID = 'timeline-list';

/** The view name above the list. Focusable by script only. */
export const TIMELINE_TITLE_ID = 'timeline-title';

/** The one row button in the Tab order. */
export const ACTIVE_ROW_SELECTOR = `#${TIMELINE_LIST_ID} [data-row-main][tabindex="0"]`;

export const rowDomId = (id: string): string => `article-${id}`;

/** The row's primary button. */
export function rowButton(id: string): HTMLElement | null {
  return document.getElementById(rowDomId(id))?.querySelector<HTMLElement>('[data-row-main]') ?? null;
}

/** The open article's row. If it has left the list (read in Unread, for example), the row that took its place. */
export function openArticleRow(): HTMLElement | null {
  const id = useUiStore.getState().selectedArticleId;
  for (const candidate of [id, neighbourArticleId(id, 1), neighbourArticleId(id, -1)]) {
    const row = candidate === null ? null : rowButton(candidate);
    if (row) return row;
  }
  return document.querySelector<HTMLElement>(ACTIVE_ROW_SELECTOR);
}

/** Where the action sheet opens when there is no pointer: near the row's left edge, mid height. */
export function rowAnchor(id: string): { x: number; y: number } {
  const rect = document.getElementById(rowDomId(id))?.getBoundingClientRect();
  return rect ? { x: rect.left + 24, y: rect.top + rect.height / 2 } : { x: 0, y: 0 };
}
