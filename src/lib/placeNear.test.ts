import { beforeEach, describe, expect, it } from 'vitest';
import { placeBeside, placeNear } from './placeNear';

const box = (left: number, top: number, width = 40, height = 40) => ({ left, top, right: left + width, bottom: top + height });

beforeEach(() => {
  Object.assign(window, { innerWidth: 360, innerHeight: 700 });
});

describe('placeNear', () => {
  it('goes below the anchor, along its start or end edge', () => {
    expect(placeNear(box(50, 100), 200, 150)).toEqual({ top: 146, left: 50 });
    expect(placeNear(box(250, 100), 200, 150, 'end')).toEqual({ top: 146, left: 90 });
  });

  it('goes above when only there is enough room', () => {
    expect(placeNear(box(0, 650, 120, 50), 200, 150)).toEqual({ top: 494, left: 8 });
  });

  it('stays on screen, also when it is larger than the screen', () => {
    expect(placeNear(box(300, 100), 200, 150)).toEqual({ top: 146, left: 152 });
    expect(placeNear(box(50, 100), 500, 900)).toEqual({ top: 8, left: 8 });
  });
});

describe('placeBeside', () => {
  it('goes right of the anchor, or left of it from right to left', () => {
    Object.assign(window, { innerWidth: 1000 });
    expect(placeBeside(box(0, 200, 260, 400), 200, 150, false)).toEqual({ top: 200, left: 266 });
    expect(placeBeside(box(740, 200, 260, 400), 200, 150, true)).toEqual({ top: 200, left: 534 });
  });
});
