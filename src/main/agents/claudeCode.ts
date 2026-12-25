import type { AgentAdapter, AdapterContext, AdapterHandle } from './base';
import type { ArtifactBundle } from '../../shared/contracts';
import { abort, isReadOnlyContract, modelArgs, runHeadless, type HeadlessPlan } from './headless';
import { parseClaudeStreamJson, parseSessionId } from './childRunner';

const plan: HeadlessPlan = {
  commandLine: 'claude',
  // CLI reference: code.claude.com/docs/en/cli-reference. --tools is an
  // availability restriction; --allowedTools alone is not an allowlist.
  args: (contract) => ['-p', '--output-format', 'stream-json', '--verbose',
    '--permission-mode', isReadOnlyContract(contract) ? 'plan' : 'acceptEdits',
    '--tools', isReadOnlyContract(contract) ? 'Read,Glob,Grep' : 'Read,Glob,Grep,Edit,Write',
    '--disallowedTools', 'mcp__*', '--strict-mcp-config', '--max-turns', '60',
    ...modelArgs(contract, '--model', { high: ['--model', 'opus'], normal: ['--model', 'sonnet'], light: ['--model', 'haiku'] })],
  parse: parseClaudeStreamJson,
  sessionId: parseSessionId
};

export const claudeCodeAdapter: AgentAdapter = {
  id: 'claude-code',
  name: 'Claude Code',
  tier: 'A',
  start: async (context: AdapterContext): Promise<AdapterHandle> => ({
    key: `${context.contract.runId}:${context.contract.stageId}:claude-code`,
    ctx: context,
    extras: {}
  }),
  collect: async (handle: AdapterHandle): Promise<ArtifactBundle> =>
    runHeadless(handle.ctx.contract, handle.ctx, plan),
  cancel: async (handle: AdapterHandle) => {

    abort(handle.ctx.contract);
  }
};
