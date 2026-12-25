import {
  agentCatalog, isVersionLike, probeVersion, whereCommand, type AgentCatalogEntry
} from './registry';
import type { AgentStatus } from '../../shared/contracts';

const DETECT_CACHE_TTL_MS = 60_000;
let cache: AgentStatus[] = [];
let cacheAt = 0;
let inFlight: Promise<AgentStatus[]> | undefined;

export function fromCatalog(entry: AgentCatalogEntry, detected: boolean, version = '', health: AgentStatus['health'] = 'ready'): AgentStatus {
  return {
    id: entry.id,
    label: entry.label,
    tier: entry.tier,
    family: entry.family,
    detected,
    version,
    installHint: entry.installHint,
    health,
    costClass: entry.costClass,
    latencyClass: entry.latencyClass,
    roles: entry.roles as AgentStatus['roles']
  };
}

async function probe(entry: AgentCatalogEntry): Promise<AgentStatus> {
  // Manual slot: always available.
  if (!entry.command) return fromCatalog(entry, true);
  if (!await whereCommand(entry.command)) return fromCatalog(entry, false, '', 'not_installed');
  const version = entry.versionArg ? await probeVersion(entry) : '';
  const healthy = entry.versionArg ? version.length > 0 && isVersionLike(version) : true;
  return fromCatalog(entry, healthy, version, healthy ? 'ready' : 'probe_failed');
}

/** Callers that arrive while a probe is running share it instead of spawning every CLI again. */
export function detectAgents(force = false): Promise<AgentStatus[]> {
  if (!force && cache.length > 0 && Date.now() - cacheAt < DETECT_CACHE_TTL_MS) return Promise.resolve(cache);
  inFlight ??= Promise.all(agentCatalog.map(probe)).then((results) => {
    cache = results;
    cacheAt = Date.now();
    return results;
  }).finally(() => { inFlight = undefined; });
  return inFlight;
}
