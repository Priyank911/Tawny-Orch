import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { launchDesktop, type Cdp, type Desktop } from './support/desktop';

// Opt in after `pnpm build`: TAWNY_DESKTOP_UI_TEST=1 pnpm test test/desktop-ui.spec.ts
vi.setConfig({ testTimeout: 20_000 });
const enabled = process.env.TAWNY_DESKTOP_UI_TEST === '1';
const text = (cdp: Cdp, selector: string): Promise<string> => cdp.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
const click = async (cdp: Cdp, label: string): Promise<void> => {
  const find = `[...(document.querySelector('dialog[open]') ?? document).querySelectorAll('button')].find((button) => (button.getAttribute('aria-label') ?? button.textContent).trim().startsWith(${JSON.stringify(label)}) && !button.disabled)`;
  await cdp.waitFor(`!!${find}`, `button ${label}`);
  await cdp.evaluate(`${find}.click()`);
};
const type = (cdp: Cdp, value: string): Promise<unknown> => cdp.evaluate(`document.querySelector('#goal').focus()`).then(() => cdp.send('Input.insertText', { text: value }));
const calls = (cdp: Cdp, name: string): Promise<Array<{ args: unknown[] }>> => cdp.evaluate(`window.__office.state.calls.filter((call) => call.name === ${JSON.stringify(name)})`);
const change = (cdp: Cdp, code: string): Promise<unknown> => cdp.evaluate(`(() => { const o = window.__office; const run = JSON.parse(JSON.stringify(o.state.runs[0])); ${code}; o.put(run); })()`);
const open = (cdp: Cdp, name: string): Promise<unknown> => cdp.evaluate(`[...document.querySelectorAll('.save-open')].find((button) => button.textContent.includes(${JSON.stringify(name)})).click()`);

describe.skipIf(!enabled)('the office with a stand-in engine', () => {
  let desktop: Desktop; let cdp: Cdp;
  beforeAll(async () => { desktop = await launchDesktop('mock'); cdp = desktop.cdp; }, 45_000);
  afterAll(async () => { await desktop?.stop(); });

  it('shows saved offices on the right, blocks missing folders, and uses pixel letters and cursors', async () => {
    expect(await cdp.evaluate(`document.querySelectorAll('.save').length`)).toBe(3);
    expect(await cdp.evaluate(`document.querySelector('.saves').getBoundingClientRect().left > innerWidth / 2`)).toBe(true);
    expect(await cdp.evaluate(`document.querySelectorAll('.save-open')[2].disabled`)).toBe(true);
    await cdp.waitFor(`document.fonts.check('500 16px "Tawny Digits"', '5') && document.fonts.check('500 16px "Pixelify Sans"') && document.fonts.check('16px "Press Start 2P"')`, 'pixel fonts');
    expect(await cdp.evaluate(`getComputedStyle(document.body).cursor`)).toContain('url(');
    await cdp.screenshot('title');
  });

  it('builds a team for a new folder and says what starting Git does before doing it', async () => {
    await cdp.evaluate(`window.__office.state.picked = window.__office.state.offices[1]`);
    await click(cdp, 'New office');
    await cdp.waitFor(`document.querySelectorAll('.pad:not(.add)').length === 5`, 'starter team');
    expect(await text(cdp, '.room-foot')).toContain('adds one empty commit');
    expect(await calls(cdp, 'prepareGit')).toHaveLength(0);
    await click(cdp, 'Hire');
    await cdp.waitFor(`document.querySelectorAll('.pad:not(.add)').length === 6`, 'new hire');
    expect(await cdp.evaluate(`[...document.querySelectorAll('.card input, .card select')].every((field) => field.labels.length > 0)`)).toBe(true);
    await cdp.screenshot('team-room');
    await click(cdp, 'Start Git and open');
    await cdp.waitFor(`!!document.querySelector('.office')`, 'office');
    const [saved] = await calls(cdp, 'saveTeam');
    expect((saved.args[1] as { members: unknown[] }).members).toHaveLength(6);
    expect(await calls(cdp, 'prepareGit')).toHaveLength(1);
    await click(cdp, 'Exit');
    await cdp.waitFor(`!!document.querySelector('.save-open')`, 'title');
  });

  it('sends a task once, keeps the text when it fails, and shows who works and who sleeps', async () => {
    await open(cdp, 'coffee-shop');
    await cdp.waitFor(`!!document.querySelector('#goal') && document.querySelector('.tokens').textContent.includes('37k')`, 'office with history');
    await type(cdp, 'Add a loyalty card');
    await cdp.evaluate(`window.__office.state.failNext = 'The disk is full.'`);
    await cdp.key('Enter');
    await cdp.waitFor(`document.querySelector('.notice')?.textContent === 'The disk is full.'`, 'plain failure message');
    expect(await cdp.evaluate(`document.querySelector('#goal').value`)).toBe('Add a loyalty card');
    await cdp.evaluate(`(() => { const form = document.querySelector('.taskbox'); form.requestSubmit(); form.requestSubmit(); })()`);
    await cdp.waitFor(`document.querySelector('.headline').textContent.includes('reading the task')`, 'CEO at work');
    expect(await calls(cdp, 'startTask')).toHaveLength(2);
    expect(await cdp.evaluate(`document.querySelector('#goal').value`)).toBe('');
    expect(await cdp.evaluate(`!!document.querySelector('.notice.bad')`)).toBe(false);
    await change(cdp, `run.stages[0] = o.passed('ceo-plan','plan','tawny','Plan','ok',undefined,10); run.stages.push(o.stage('task-1','execute','max','Build it','running'), o.stage('task-2','execute','mia','Draw it','queued'))`);
    await cdp.waitFor(`document.querySelectorAll('.slot.asleep').length === 5`, 'sleepers');
    expect(await cdp.evaluate(`[...document.querySelectorAll('.slot')].map((slot) => slot.className.replace('slot ', ''))`)).toEqual(['rest', 'work', 'asleep', 'wait', 'asleep', 'asleep', 'asleep', 'asleep']);
    expect(await cdp.evaluate(`document.querySelector('.world').getAttribute('aria-label')`)).toContain('Max working');
  });

  it('keeps every control reachable in small and large windows', async () => {
    const size = async (width: number, height: number): Promise<void> => {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await cdp.waitFor(`innerWidth === ${width}`, `${width} wide`);
      await cdp.evaluate(`new Promise((done) => setTimeout(done, 700))`);
    };
    // A control counts as reachable when it sits inside the window and nothing covers its middle.
    const hidden = (): Promise<string[]> => cdp.evaluate(`[...document.querySelectorAll('.office button, .office textarea, .office .headline')].filter((item) => {
      const box = item.getBoundingClientRect(); const x = box.left + box.width / 2; const y = box.top + box.height / 2;
      const top = document.elementFromPoint(x, y);
      return box.left < 0 || box.top < 0 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1 || !top || !(item.contains(top) || top.contains(item));
    }).map((item) => item.getAttribute('aria-label') || item.textContent.trim() || item.className)`);
    for (const [width, height] of [[900, 600], [1366, 768], [1920, 1080], [2560, 1440]]) {
      await size(width, height);
      await cdp.screenshot(`office-${width}`);
      expect.soft(await hidden(), `${width}x${height}`).toEqual([]);
    }
    await cdp.send('Emulation.clearDeviceMetricsOverride');
  });

  it('survives a flood of activity without falling behind', async () => {
    const worst = await cdp.evaluate<number>(`(async () => {
      for (let index = 0; index < 5000; index += 1) window.__office.emit('activity', { runId: 'run-new', stageId: 'task-1', kind: 'writing', detail: 'file' + index + '.ts' });
      let worst = 0; let last = performance.now();
      for (let index = 0; index < 30; index += 1) { await new Promise((done) => setTimeout(done, 16)); const now = performance.now(); worst = Math.max(worst, now - last); last = now; }
      return worst; })()`);
    expect(worst).toBeLessThan(400);
  });

  it('asks a person when someone is stuck, and can hand the job to another AI', async () => {
    await change(cdp, `run.status = 'escalated'; run.stages[1].status = 'escalated'; run.stages[1].agentId = 'codex'; run.stages[1].failureReason = 'Tests failed twice.'`);
    await cdp.waitFor(`document.querySelector('dialog[open]')?.textContent.includes('Tests failed twice.')`, 'rescue dialog');
    await cdp.screenshot('rescue');
    await cdp.key('Escape');
    await cdp.waitFor(`!document.querySelector('dialog[open]')`, 'closed dialog');
    await click(cdp, 'Help');
    await click(cdp, 'Use another AI');
    await cdp.waitFor(`!document.querySelector('dialog[open]')`, 'decision sent');
    expect((await calls(cdp, 'decide'))[0].args[0]).toEqual({ runId: 'run-new', stageId: 'task-1', action: 'retry', agentId: 'claude-code' });
  });

  it('confirms before stopping, then reports the result and unlocks the next task', async () => {
    await change(cdp, `run.status = 'running'; run.stages[1].status = 'running'`);
    await click(cdp, 'Stop');
    await click(cdp, 'Keep working');
    expect(await calls(cdp, 'cancelTask')).toHaveLength(0);
    await change(cdp, `run.status = 'done'; run.stages[1] = o.passed('task-1','execute','max','Build it','Stamps work. <img src=x onerror="window.__pwned=true">',['a.ts'],20); run.stages[2] = o.passed('task-2','execute','mia','Draw it','Looks good.',['b.css'],20)`);
    await cdp.waitFor(`document.querySelector('.report')?.textContent.includes('Stamps work. <img')`, 'report');
    expect(await cdp.evaluate(`window.__pwned === undefined`)).toBe(true);
    await cdp.screenshot('report');
    await click(cdp, 'Next task');
    await cdp.waitFor(`document.activeElement?.id === 'goal' && !document.querySelector('#goal').readOnly`, 'ready again');
  });

  it('keeps the quest log and options usable, and says when the engine is away', async () => {
    await click(cdp, 'Quest log');
    await cdp.waitFor(`document.querySelectorAll('.quest').length === 2`, 'two quests');
    await click(cdp, 'Talk to Max');
    expect((await calls(cdp, 'openSession'))[0].args[0]).toEqual({ runId: 'run-new', stageId: 'task-1' });
    await click(cdp, 'Badges');
    expect(await cdp.evaluate(`document.querySelectorAll('.badges .earned').length`)).toBeGreaterThan(0);
    await click(cdp, 'Options');
    await click(cdp, 'Download 0.3.0');
    expect(await calls(cdp, 'downloadUpdate')).toHaveLength(1);
    await click(cdp, 'Close');
    await cdp.evaluate(`window.__office.emit('engine', { ready: false, message: 'The work engine stopped. Starting it again.' })`);
    await cdp.waitFor(`document.querySelector('.engine-down')?.textContent.includes('Starting it again')`, 'engine message');
    await cdp.evaluate(`window.__office.emit('engine', { ready: true, message: '' })`);
    await cdp.waitFor(`!document.querySelector('.engine-down')`, 'engine back');
    expect(cdp.exceptions).toEqual([]);
  });
});

describe.skipIf(!enabled)('the real app', () => {
  it('starts with an empty profile, talks to its engine and refuses unknown folders', async () => {
    const desktop = await launchDesktop('real'); const { cdp } = desktop;
    try {
      expect(await text(cdp, '.saves')).toContain('No offices yet');
      expect(await cdp.evaluate(`typeof window.require + typeof window.process`)).toBe('undefinedundefined');
      const project = join(desktop.root, 'never-picked'); await mkdir(project); await writeFile(join(project, 'a.txt'), 'a');
      const refused = await cdp.evaluate<string>(`window.tawny.openOffice(${JSON.stringify(project)}).then(() => 'opened', (error) => error.message)`);
      expect(refused).toContain('not one of your offices');
      expect(await cdp.evaluate(`window.tawny.savePreferences({ fullscreen: 'yes' }).then(() => 'saved', () => 'refused')`)).toBe('refused');
      expect(await cdp.evaluate(`window.tawny.getAgents().then((agents) => agents.filter((agent) => agent.detected && agent.family !== 'human').length)`)).toBe(0);
      await cdp.waitFor(`!!document.querySelector('.title-warning')`, 'missing tools hint', 15_000);
      await click(cdp, 'Options'); await click(cdp, 'Sound: on');
      await cdp.waitFor(`document.querySelector('dialog[open]').textContent.includes('Sound: off')`, 'sound off');
      await expect.poll(async () => JSON.parse(await readFile(join(desktop.root, 'profile', 'preferences.json'), 'utf8').catch(() => '{}')).sound, { timeout: 4000 }).toBe(false);
      await cdp.screenshot('real-app');
      expect(cdp.exceptions).toEqual([]);
    } finally { await desktop.stop(); }
  }, 60_000);
});
