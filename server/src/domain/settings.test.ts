import { expect, it } from 'vitest';
import { openMemoryDatabase } from '../db/index.js';
import { getStoredSettings, saveSettings } from './settings.js';

it('one value this version does not accept costs only itself', () => {
  const db = openMemoryDatabase();
  saveSettings(db, { ebookDirs: ['/books'], autoAlign: false });
  const put = db.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, 'now')");
  put.run('alignPrecision', '"from-a-newer-version"');
  put.run('publicUrl', '{not json');
  put.run('constructor', '1');
  // What is not stored, or not understood, is unset - not set to its default.
  expect(getStoredSettings(db)).toEqual({ ebookDirs: ['/books'], autoAlign: false });
});
