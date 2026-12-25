// A complete stand-in for window.tawny, injected before the page starts. Tests drive
// it through window.__office, so every state of a task can be shown without an AI tool.
export const MOCK_BRIDGE = String.raw`
(() => {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const listeners = { run: [], activity: [], update: [], fullscreen: [], engine: [], event: [] };
  const on = (name) => (listener) => { listeners[name].push(listener); return () => { listeners[name] = listeners[name].filter((item) => item !== listener); }; };
  const emit = (name, value) => listeners[name].forEach((listener) => listener(clone(value)));
  const member = (id, name, role, agentId, brain, look) => ({ id, name, role, agentId, brain, model: '', look });
  const team = { version: 1, members: [
    member('tawny', 'Tawny', 'ceo', 'claude-code', 'high', 0), member('max', 'Max', 'senior', 'codex', 'high', 1), member('pip', 'Pip', 'junior', 'opencode', 'light', 2),
    member('mia', 'Mia', 'frontend', 'claude-code', 'normal', 3), member('omar', 'Omar', 'backend', 'codex', 'normal', 4), member('lulu', 'Lulu', 'marketing', 'opencode', 'light', 5),
    member('finn', 'Finn', 'qa', 'codex', 'normal', 6), member('nora', 'Nora', 'research', 'opencode', 'light', 7) ] };
  const agent = (id, label, family, detected, installHint = '') => ({ id, label, tier: 'A', family, detected, version: detected ? '2.1.0' : '', installHint,
    health: detected ? 'ready' : 'not_installed', costClass: .5, latencyClass: .5, roles: ['research', 'plan', 'execute', 'test', 'review'] });
  const agents = [agent('claude-code', 'Claude Code', 'anthropic', true), agent('codex', 'Codex (OpenAI)', 'openai', true), agent('opencode', 'OpenCode', 'other', true),
    agent('gemini-cli', 'Gemini CLI', 'google', false, 'npm install -g @google/gemini-cli'), agent('manual', 'Manual', 'human', true)];
  const day = 86400000; const ago = (days) => new Date(Date.now() - days * day).toISOString();
  const stage = (id, role, assigneeId, title, status = 'queued', more = {}) => ({ spec: { id, title, role, agentId: null, acceptanceCommands: [], allowedFiles: [], forbiddenFiles: [], retries: 1, assigneeId, dependsOn: [], flexible: true, ...more.spec },
    status, agentId: null, attempt: 1, summary: '', failureReason: '', gates: [], artifacts: [], ...more, spec: { id, title, role, agentId: null, acceptanceCommands: [], allowedFiles: [], forbiddenFiles: [], retries: 1, assigneeId, dependsOn: [], flexible: true, ...more.spec } });
  const run = (id, goal, status, stages, days) => ({ id, goal, projectPath: 'D:/work/coffee-shop', projectName: 'coffee-shop', templateId: 'office', branchPrefix: 'tawny-orch', requestedOutputs: [], publishedOutputs: [], publicationIssues: [],
    status, createdAt: ago(days), updatedAt: ago(days), team, stages });
  const passed = (id, role, who, title, summary, files, input) => stage(id, role, who, title, 'passed', { agentId: 'codex', summary, filesChanged: files, tokens: { input, output: 900 }, artifacts: [{ name: 'agent_session_id', path: 'abc' }, { name: 'agent_session', path: 'log' }] });
  const state = {
    offices: [{ path: 'D:/work/coffee-shop', name: 'coffee-shop', isGit: true, available: true, team, openedAt: ago(0) }, { path: 'D:/work/portfolio', name: 'portfolio', isGit: false, available: true, team: null, openedAt: ago(4) },
      { path: 'E:/old/space-game', name: 'space-game', isGit: true, available: false, team: { version: 1, members: team.members.slice(0, 3) }, openedAt: ago(30) }],
    runs: [run('run-old', 'Rename the shop from Beans to Bean There and update every page', 'done', [passed('ceo-plan', 'plan', 'tawny', 'Plan', 'Two people are enough.', undefined, 8200),
      passed('task-1', 'execute', 'mia', 'Update the pages', 'Renamed the shop on 6 pages and in the page titles.', ['src/pages/home.tsx', 'src/pages/about.tsx', 'src/title.ts'], 21000), passed('task-2', 'execute', 'lulu', 'Write the new slogan', 'New slogan: Bean there, drunk that.', ['README.md'], 5200)], 2)],
    calls: [], failNext: '', picked: null, update: { status: 'available', currentVersion: '0.2.0', version: '0.3.0', releaseNotes: '<p>New hats.</p><script>window.__pwned = true</script>', message: 'Version 0.3.0 is ready to download.' }
  };
  const call = (name, args, answer) => { state.calls.push({ name, args: clone(args) }); if (state.failNext) { const text = state.failNext; state.failNext = ''; return Promise.reject(new Error("Error invoking remote method 'x': Error: " + text)); } return Promise.resolve(answer === undefined ? undefined : clone(answer)); };
  const put = (next) => { next.updatedAt = new Date().toISOString(); state.runs = [clone(next), ...state.runs.filter((item) => item.id !== next.id)]; emit('run', next); };
  window.__office = { state, emit, put, stage, passed, team };
  window.tawny = {
    getInfo: () => call('getInfo', [], { version: '0.2.0', fullscreen: true }), listOffices: () => call('listOffices', [], state.offices),
    pickOffice: () => call('pickOffice', [], state.picked), openOffice: (path) => call('openOffice', [path], state.offices.find((office) => office.path === path)),
    prepareGit: (path) => call('prepareGit', [path]), saveTeam: (path, next) => call('saveTeam', [path, next]),
    forgetOffice: (path) => { const result = call('forgetOffice', [path]); state.offices = state.offices.filter((office) => office.path !== path); return result; },
    getAgents: (force) => call('getAgents', [force], agents), listTasks: (path) => call('listTasks', [path], path === 'D:/work/coffee-shop' ? state.runs : []),
    startTask: (path, goal) => { const next = { ...run('run-new', goal, 'running', [stage('ceo-plan', 'plan', 'tawny', 'Understand and assign', 'running')], 0) }; const result = call('startTask', [path, goal], next); result.then(() => put(next), () => {}); return result; },
    cancelTask: (runId) => call('cancelTask', [runId]), decide: (input) => call('decide', [input]), open: (input) => call('open', [input]), openSession: (input) => call('openSession', [input]),
    getPreferences: () => call('getPreferences', [], { fullscreen: true, sound: false }), savePreferences: (next) => call('savePreferences', [next], next),
    getUpdateState: () => call('getUpdateState', [], state.update), checkForUpdates: () => call('checkForUpdates', [], state.update), downloadUpdate: () => call('downloadUpdate', []), installUpdate: () => call('installUpdate', []),
    openReleases: () => call('openReleases', []), exportDiagnostics: () => call('exportDiagnostics', [], true), minimize: () => { state.calls.push({ name: 'minimize' }); }, toggleFullscreen: () => { state.calls.push({ name: 'toggleFullscreen' }); }, quit: () => { state.calls.push({ name: 'quit' }); },
    onRun: on('run'), onEvent: on('event'), onActivity: on('activity'), onUpdateState: on('update'), onFullscreen: on('fullscreen'), onEngine: on('engine')
  };
})();`;
