import { app, dialog, type BrowserWindow } from 'electron';
import { existsSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { projectAttachmentSchema, projectConfigSchema, type Office, type ProjectConfig } from '../shared/contracts';
import { teamSchema, type Team } from '../shared/team';
import { git, hasGitDirectory } from './orchestrator/worktree';
import { projectMetadataDirectory } from './projectMetadata';
import { atomicWriteFile, isMissingFile, withStorageLock } from './storage';

// An office is a project folder the user picked, plus the team that works in it.
// Folders only ever enter the registry through the native picker, so nothing the
// renderer or an agent sends can point Tawny at another path.

const registryFile = (): string => join(app.getPath('userData'), 'orchestrator', 'projects.json');
const configFile = (path: string): string => join(projectMetadataDirectory(app.getPath('userData'), path), 'config.json');
const validPath = z.string().min(1).refine((path) => isAbsolute(path) && !path.includes('\0'), 'Not a folder path');
// Loose: entries written by earlier versions carry extra fields that must survive a save.
const registeredSchema = projectAttachmentSchema.extend({ path: validPath, name: z.string().min(1) }).loose();
const registrySchema = z.object({ version: z.literal(1), projects: z.array(registeredSchema) });
type Registered = z.infer<typeof registeredSchema>;
const pathKey = (path: string): string => (process.platform === 'win32' ? path.toLowerCase() : path);

async function directoryPath(path: string): Promise<string> {
  const canonical = await realpath(validPath.parse(path));
  if (!(await stat(canonical)).isDirectory()) throw new Error('Project path must be a directory');
  return canonical;
}

async function readRegistry(): Promise<Registered[]> {
  try {
    return registrySchema.parse(JSON.parse(await readFile(registryFile(), 'utf8'))).projects;
  } catch (error) {
    if (isMissingFile(error)) return [];
    throw new Error('Cannot read the saved offices list. The file was left as it is.', { cause: error });
  }
}

export async function readProjectConfig(path: string): Promise<ProjectConfig> {
  try { return projectConfigSchema.parse(JSON.parse(await readFile(configFile(path), 'utf8'))); }
  catch { return projectConfigSchema.parse({}); }
}

async function updateProjectConfig(path: string, change: Partial<ProjectConfig>): Promise<void> {
  const file = configFile(path);
  await withStorageLock(file, async () => {
    const next = projectConfigSchema.parse({ ...await readProjectConfig(path), ...change, updatedAt: new Date().toISOString() });
    await atomicWriteFile(file, JSON.stringify(next, null, 2));
  });
}

async function describe(entry: Registered): Promise<Office> {
  const available = await directoryPath(entry.path).then((path) => pathKey(path) === pathKey(entry.path), () => false);
  const config = await readProjectConfig(entry.path);
  return {
    path: entry.path, name: entry.name, available,
    isGit: available && existsSync(join(entry.path, '.git')),
    team: config.team ?? null, openedAt: config.openedAt ?? config.updatedAt ?? ''
  };
}

export async function listOffices(): Promise<Office[]> {
  const offices = await Promise.all((await readRegistry()).map(describe));
  return offices.sort((left, right) => right.openedAt.localeCompare(left.openedAt) || left.name.localeCompare(right.name));
}

export async function pickOffice(window?: BrowserWindow): Promise<Office | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose a project folder', buttonLabel: 'Use this folder', properties: ['openDirectory', 'createDirectory', 'promptToCreate']
  };
  const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths.length) return null;
  const path = await directoryPath(result.filePaths[0]);
  const entry: Registered = { path, name: basename(path) || path, isGit: existsSync(join(path, '.git')) };
  await withStorageLock(registryFile(), async () => {
    const projects = await readRegistry();
    const known = projects.find((candidate) => pathKey(candidate.path) === pathKey(path));
    if (known) known.isGit = entry.isGit;
    else projects.push(entry);
    await atomicWriteFile(registryFile(), JSON.stringify({ version: 1, projects }, null, 2));
  });
  return describe(entry);
}

/** The approval boundary for every call that names a folder. */
export async function requireOffice(path: string): Promise<string> {
  const entry = (await readRegistry()).find((candidate) => pathKey(candidate.path) === pathKey(path));
  if (!entry) throw new Error('This folder is not one of your offices. Choose it with New Office first.');
  let actual: string;
  try { actual = await directoryPath(entry.path); }
  catch { throw new Error('This folder is missing. Reconnect the drive or choose the folder again.'); }
  // Do not follow a registered folder that was replaced by a link to somewhere else.
  if (pathKey(actual) !== pathKey(entry.path)) throw new Error('This folder now points somewhere else. Choose it again with New Office.');
  return entry.path;
}

export async function openOffice(path: string): Promise<Office> {
  const approved = await requireOffice(path);
  await updateProjectConfig(approved, { openedAt: new Date().toISOString() });
  const office = await describe({ path: approved, name: basename(approved) || approved, isGit: false });
  return { ...office, isGit: gitReady(approved) };
}

export async function saveTeam(path: string, team: Team): Promise<void> {
  await updateProjectConfig(await requireOffice(path), { team: teamSchema.parse(team) });
}

/** Takes the office off the list. The project folder itself is never touched. */
export async function forgetOffice(path: string): Promise<void> {
  await withStorageLock(registryFile(), async () => {
    const projects = (await readRegistry()).filter((entry) => pathKey(entry.path) !== pathKey(path));
    await atomicWriteFile(registryFile(), JSON.stringify({ version: 1, projects }, null, 2));
  });
}

/** Checks compare the folder with a commit, so a repository without one is not ready yet. */
export function gitReady(path: string): boolean {
  if (!hasGitDirectory(path)) return false;
  try { git(path, ['rev-parse', '--verify', 'HEAD']); return true; } catch { return false; }
}

/** Start Git history with one empty commit. No project file is added, changed or committed. */
export async function prepareGit(path: string): Promise<void> {
  const approved = await requireOffice(path);
  if (gitReady(approved)) return;
  const commit = ['commit', '--allow-empty', '--only', '-m', 'Start of the Tawny Orch office'];
  try {
    if (!hasGitDirectory(approved)) git(approved, ['init']);
    try { git(approved, ['-c', 'commit.gpgsign=false', ...commit]); }
    catch {
      // No Git identity on this computer yet. Use a local one for this single commit.
      git(approved, ['-c', 'commit.gpgsign=false', '-c', 'user.name=Tawny Orch', '-c', 'user.email=office@tawny.invalid', ...commit]);
    }
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { stderr?: string };
    if (failure.code === 'ENOENT') throw new Error('Git is not installed. Install it from git-scm.com, then restart Tawny Orch.');
    throw new Error(`Git could not start in this folder: ${(failure.stderr || failure.message).trim().slice(0, 300)}`);
  }
}
