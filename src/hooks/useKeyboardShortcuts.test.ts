import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUiStore } from '@/store/uiStore';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

let host: HTMLDivElement;
let root: Root;

function Shortcuts() {
  useKeyboardShortcuts();
  return null;
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(createElement(Shortcuts)));
  useUiStore.getState().openDialog('settings', {});
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  useUiStore.getState().closeAllDialogs();
  vi.unstubAllGlobals();
});

function pressEscape(): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event;
}

const openDialogElement = () => document.body.appendChild(document.createElement('dialog')).setAttribute('open', '');

it('Escape closes a single dialog', () => {
  openDialogElement();
  expect(pressEscape().defaultPrevented).toBe(true);
  expect(useUiStore.getState().dialogs.settings).toBe(false);
});

it('Escape leaves stacked dialogs to the browser, which closes only the top one', () => {
  openDialogElement();
  openDialogElement();
  expect(pressEscape().defaultPrevented).toBe(false);
  expect(useUiStore.getState().dialogs.settings).not.toBe(false);
});
