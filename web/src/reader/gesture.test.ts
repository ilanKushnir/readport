import { describe, expect, it } from 'vitest';
import { pageGesture, scrollStep } from './gesture';

const press = (dx: number, over = {}) => ({ dx, dy: 0, ms: 200, mouse: false, ...over });

describe('pageGesture', () => {
  it('turns the page the way the book reads', () => {
    expect(pageGesture(press(-80), false)).toBe('next');
    expect(pageGesture(press(80), false)).toBe('prev');
    expect(pageGesture(press(80), true)).toBe('next');
    expect(pageGesture(press(-80), true)).toBe('prev');
  });
  it('leaves words being selected alone', () => {
    expect(pageGesture(press(-80, { mouse: true }), false)).toBeNull();
    expect(pageGesture(press(-80, { ms: 900 }), false)).toBeNull();
    expect(pageGesture(press(-80, { dy: 90 }), false)).toBeNull();
  });
  it('knows a tap, with a finger or a mouse', () => {
    expect(pageGesture(press(3), false)).toBe('tap');
    expect(pageGesture(press(3, { mouse: true }), true)).toBe('tap');
    expect(pageGesture(press(20), false)).toBeNull();
  });
});

describe('scrollStep', () => {
  it('keeps a line, and never steps past one hidden behind a bar', () => {
    expect(scrollStep(800, 0, 30)).toBe(770);
    expect(scrollStep(800, 136, 30)).toBe(634);
  });
  it('always moves', () => {
    expect(scrollStep(150, 140, 30)).toBe(30);
  });
});
