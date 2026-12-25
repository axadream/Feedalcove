import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { setSetting } from '@/features/settings/settings';
import { useUiStore } from '@/store/uiStore';
import { eventually, press, setUpReactDom } from '@/test/react';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

let host: HTMLDivElement;
let root: Root;

function Shortcuts() {
  useKeyboardShortcuts();
  return null;
}

beforeEach(async () => {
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
});

const openDialogElement = () => document.body.appendChild(document.createElement('dialog')).setAttribute('open', '');

it('Escape closes a dialog that is open in the store only', () => {
  expect(press('Escape').defaultPrevented).toBe(true);
  expect(useUiStore.getState().dialogs.settings).toBe(false);
});

it('Escape leaves an open dialog to the browser, which closes only the top one', () => {
  openDialogElement();
  expect(press('Escape').defaultPrevented).toBe(false);
  expect(useUiStore.getState().dialogs.settings).not.toBe(false);
});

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
