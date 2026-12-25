import { app } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { preferencesSchema, type Preferences } from '../shared/contracts';
import { atomicWriteFile } from './storage';

const file = (): string => join(app.getPath('userData'), 'preferences.json');

/** Preferences are cosmetic, so a damaged file falls back to defaults instead of blocking startup. */
export async function readPreferences(): Promise<Preferences> {
  try { return preferencesSchema.parse(JSON.parse(await readFile(file(), 'utf8'))); }
  catch { return preferencesSchema.parse({}); }
}

export async function savePreferences(next: Preferences): Promise<Preferences> {
  const valid = preferencesSchema.parse(next);
  await atomicWriteFile(file(), JSON.stringify(valid, null, 2));
  return valid;
}
