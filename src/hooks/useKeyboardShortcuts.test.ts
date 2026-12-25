import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setSetting } from '@/features/settings/settings';
import { useUiStore } from '@/store/uiStore';
import { eventually, setUpReactDom } from '@/test/react';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

let host: HTMLDivElement;
let root: Root;

function Shortcuts() {
  useKeyboardShortcuts();
  return null;
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setUpReactDom();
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

it('Escape closes a dialog that is open in the store only', () => {
  expect(pressEscape().defaultPrevented).toBe(true);
  expect(useUiStore.getState().dialogs.settings).toBe(false);
});

it('Escape leaves an open dialog to the browser, which closes only the top one', () => {
  openDialogElement();
  expect(pressEscape().defaultPrevented).toBe(false);
  expect(useUiStore.getState().dialogs.settings).not.toBe(false);
});

function press(key: string, target: Element = document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

it('leaves the arrow keys to menus, panels and groups of choices', () => {
  document.body.insertAdjacentHTML('beforeend', '<div role="menu"><button>Item</button></div>');
  expect(press('ArrowLeft', document.querySelector('button')!).defaultPrevented).toBe(false);
  expect(press('ArrowLeft').defaultPrevented).toBe(true);
});

it('drops single-key shortcuts when the setting is off, but keeps the other keys', async () => {
  expect(press('2').defaultPrevented).toBe(true);
  await act(() => setSetting('singleKeyShortcuts', false));
  await eventually(() => expect(press('2').defaultPrevented).toBe(false));
  expect(press('Delete').defaultPrevented).toBe(true);
  expect(press('ArrowLeft').defaultPrevented).toBe(true);
  await act(() => setSetting('singleKeyShortcuts', true));
});
