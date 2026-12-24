import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Dialog } from './Dialog';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it.each(['cancel', 'close'])('a %s event of a dialog inside another one leaves the outer one open', async (type) => {
  const outer = vi.fn();
  const inner = vi.fn();
  await act(async () =>
    root.render(
      createElement(
        Dialog,
        { open: true, onOpenChange: outer, title: 'Outer' },
        createElement(Dialog, { open: true, onOpenChange: inner, title: 'Inner' }),
      ),
    ),
  );
  const [outerEl, innerEl] = host.querySelectorAll('dialog');
  await act(async () => innerEl?.dispatchEvent(new Event(type, { cancelable: true })));
  expect(inner).toHaveBeenCalledWith(false);
  expect(outer).not.toHaveBeenCalled();
  await act(async () => outerEl?.dispatchEvent(new Event(type, { cancelable: true })));
  expect(outer).toHaveBeenCalledWith(false);
});
