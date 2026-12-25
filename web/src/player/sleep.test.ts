import { expect, it } from 'vitest';
import { chapterEndPassed } from './sleep';

const chapters = [{ startMs: 0 }, { startMs: 60_000 }, { startMs: null }, { startMs: 120_000 }];

it('finds the end of a chapter however far apart the reports are', () => {
  expect(chapterEndPassed(chapters, 59_900, 60_150)).toBe(60_000);
  // Three times the speed, on a phone that reports once a second.
  expect(chapterEndPassed(chapters, 58_000, 61_000)).toBe(60_000);
  expect(chapterEndPassed(chapters, 119_000, 120_000)).toBe(120_000);
});

it('says nothing within a chapter, at its start, or going back', () => {
  expect(chapterEndPassed(chapters, 10_000, 59_999)).toBeNull();
  // Just sent to the start of a chapter: that is not the end of the one before.
  expect(chapterEndPassed(chapters, 60_000, 60_250)).toBeNull();
  expect(chapterEndPassed(chapters, 61_000, 30_000)).toBeNull();
  // The first chapter starting, after a prologue with no name, ends nothing.
  expect(chapterEndPassed([{ startMs: 5000 }], 4000, 6000)).toBeNull();
});
