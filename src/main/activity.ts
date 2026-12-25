import type { Activity, PipelineLog } from '../shared/contracts';

// Turns raw CLI output into "what is this worker doing right now". Lines may be
// cut in the middle of their JSON, so this looks for markers and never parses.

const TOOLS: Array<[RegExp, Activity['kind']]> = [
  [/"(?:name|tool|type)"\s*:\s*"(?:edit|multiedit|write|patch|apply_patch|file_change)"/i, 'writing'],
  [/"(?:name|tool|type)"\s*:\s*"(?:read|view|list|ls)"/i, 'reading'],
  [/"(?:name|tool|type)"\s*:\s*"(?:grep|glob|search|web_search)"/i, 'searching'],
  [/"(?:name|tool|type)"\s*:\s*"(?:bash|shell|command_execution|local_shell_call)"/i, 'running']
];

export function describeActivity(entry: PipelineLog): Activity | undefined {
  const stageId = entry.data?.stageId;
  if (!entry.runId || !stageId) return undefined;
  const base = { runId: entry.runId, stageId };
  if (entry.event === 'agent.session.started') return { ...base, kind: 'thinking', detail: '' };
  if (entry.event !== 'agent.session.output' || entry.data?.stream === 'stderr') return undefined;
  const tool = TOOLS.find(([pattern]) => pattern.test(entry.message));
  if (!tool) return /"(?:thinking|reasoning)"/i.test(entry.message) ? { ...base, kind: 'thinking', detail: '' } : undefined;
  const path = /"(?:file_?path|path|filename)"\s*:\s*"((?:[^"\\]|\\.)+)"/i.exec(entry.message)?.[1];
  const file = path?.replace(/\\\\/g, '/').split('/').filter(Boolean).pop() ?? '';
  return { ...base, kind: tool[1], detail: file.slice(0, 40) };
}
