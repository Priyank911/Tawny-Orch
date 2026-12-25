import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Team } from '../src/shared/team';

const electron = vi.hoisted(() => ({ userData: '', showOpenDialog: vi.fn() }));
vi.mock('electron', () => ({ app: { getPath: () => electron.userData }, dialog: { showOpenDialog: electron.showOpenDialog } }));
import { forgetOffice, gitReady, listOffices, openOffice, pickOffice, prepareGit, readProjectConfig, requireOffice, saveTeam } from '../src/main/offices';
import { readPreferences, savePreferences } from '../src/main/preferences';
import { git } from '../src/main/orchestrator/worktree';

vi.setConfig({ testTimeout: 30_000 });
let root: string;
let folder: string;
const registry = () => join(electron.userData, 'orchestrator', 'projects.json');
const team: Team = { version: 1, members: [
  { id: 'tawny', name: 'Tawny', role: 'ceo', agentId: 'claude-code', brain: 'high', model: '', look: 0 },
  { id: 'max', name: 'Max', role: 'senior', agentId: 'codex', brain: 'high', model: '', look: 1 }
] };
const pick = (path = folder) => {
  electron.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] });
  return pickOffice();
};

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'tawny-office-')));
  electron.userData = join(root, '新用户', 'fresh');
  folder = join(root, '项目 café');
  await mkdir(folder, { recursive: true });
  electron.showOpenDialog.mockReset();
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('offices', () => {
  it('starts empty, registers a picked folder once and remembers its team', async () => {
    expect(await listOffices()).toEqual([]);
    expect(await pick()).toMatchObject({ path: folder, name: '项目 café', available: true, isGit: false, team: null });
    await pick();
    await saveTeam(folder, team);
    const offices = await listOffices();
    expect(offices).toHaveLength(1);
    expect(offices[0].team).toEqual(team);
  });

  it('returns nothing when the picker is cancelled', async () => {
    electron.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    expect(await pickOffice()).toBeNull();
    expect(existsSync(registry())).toBe(false);
  });

  it('refuses folders that were never picked, even when they exist', async () => {
    await expect(requireOffice(folder)).rejects.toThrow(/not one of your offices/);
    await expect(saveTeam(folder, team)).rejects.toThrow(/not one of your offices/);
    await expect(prepareGit(folder)).rejects.toThrow(/not one of your offices/);
    expect(existsSync(join(folder, '.git'))).toBe(false);
  });

  it('keeps a missing folder on the list but will not open it', async () => {
    await pick();
    await rename(folder, `${folder} moved`);
    expect((await listOffices())[0].available).toBe(false);
    await expect(openOffice(folder)).rejects.toThrow(/missing/);
  });

  it('lists the office that was opened last first', async () => {
    const second = join(root, 'second');
    await mkdir(second);
    await pick();
    await pick(second);
    await openOffice(second);
    await new Promise((done) => setTimeout(done, 5));
    await openOffice(folder);
    expect((await listOffices()).map((office) => office.path)).toEqual([folder, second]);
  });

  it('forgets an office without touching the project folder', async () => {
    await writeFile(join(folder, 'keep.txt'), 'mine');
    await pick();
    await forgetOffice(folder);
    expect(await listOffices()).toEqual([]);
    expect(await readFile(join(folder, 'keep.txt'), 'utf8')).toBe('mine');
  });

  it('keeps registrations written by the previous version', async () => {
    await mkdir(join(registry(), '..'), { recursive: true });
    await writeFile(registry(), JSON.stringify({ version: 1, projects: [{ path: folder, name: 'Old', isGit: false, aliases: ['old one'] }] }));
    expect((await listOffices())[0]).toMatchObject({ name: 'Old', team: null });
    const second = join(root, 'second');
    await mkdir(second);
    await pick(second);
    expect(JSON.parse(await readFile(registry(), 'utf8')).projects[0].aliases).toEqual(['old one']);
  });

  it('never overwrites a damaged list', async () => {
    await mkdir(join(registry(), '..'), { recursive: true });
    await writeFile(registry(), '{broken');
    await expect(pick()).rejects.toThrow(/left as it is/);
    expect(await readFile(registry(), 'utf8')).toBe('{broken');
  });

  it('rejects a team without exactly one CEO', async () => {
    await pick();
    await expect(saveTeam(folder, { ...team, members: [team.members[1], { ...team.members[1], id: 'two' }] })).rejects.toThrow(/exactly one CEO/);
    expect((await readProjectConfig(folder)).team).toBeUndefined();
  });

  it('starts Git with an empty commit and leaves project files uncommitted', async () => {
    await writeFile(join(folder, 'mine.txt'), 'untouched');
    await pick();
    expect(gitReady(folder)).toBe(false);
    await prepareGit(folder);
    expect(gitReady(folder)).toBe(true);
    expect(git(folder, ['ls-tree', '-r', '--name-only', 'HEAD']).trim()).toBe('');
    expect(git(folder, ['status', '--porcelain']).trim()).toBe('?? mine.txt');
    const head = git(folder, ['rev-parse', 'HEAD']);
    await prepareGit(folder);
    expect(git(folder, ['rev-parse', 'HEAD'])).toBe(head);
  });

  it('does not sweep staged files into the first commit of an existing repository', async () => {
    git(folder, ['init']);
    await writeFile(join(folder, 'staged.txt'), 'staged');
    git(folder, ['add', 'staged.txt']);
    await pick();
    await prepareGit(folder);
    expect(git(folder, ['ls-tree', '-r', '--name-only', 'HEAD']).trim()).toBe('');
    expect(git(folder, ['diff', '--cached', '--name-only']).trim()).toBe('staged.txt');
  });
});

describe('preferences', () => {
  it('defaults, round trips, and survives a damaged file', async () => {
    expect(await readPreferences()).toEqual({ fullscreen: true, sound: true });
    await savePreferences({ fullscreen: false, sound: false });
    expect(await readPreferences()).toEqual({ fullscreen: false, sound: false });
    await writeFile(join(electron.userData, 'preferences.json'), 'nope');
    expect(await readPreferences()).toEqual({ fullscreen: true, sound: true });
  });
});
