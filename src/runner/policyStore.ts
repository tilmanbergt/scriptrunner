/**
 * The runner policy in memory (docs/dev/history/design-runner-policy.md §6): loaded from the private
 * runner-policy.json, the default when it is missing or broken (P-R6, P10), saved only while no
 * script runs or applies (P-R7, P11). Scripts never see it.
 */
import {defaultPolicy, parsePolicy, Policy, serializePolicy} from '../domain/policy';
import {sha256Hex} from '../domain/sha256';
import {readPolicyFile, writePolicyFile} from '../supernote/superRunnerFile';
import {getPhase} from '../supernote/writeLock';
import {errorMessage} from '../utils/errorMessage';
import {logError, logWarn} from '../utils/log';

let policy: Policy = defaultPolicy();
let problem: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach(l => l());
}

export function getPolicy(): Policy {
  return policy;
}

/** Why the saved policy isn't in effect, or why the last save failed; null when all is well. */
export function getPolicyProblem(): string | null {
  return problem;
}

export function subscribePolicy(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function policyHash(p: Policy = policy): string {
  return sha256Hex(serializePolicy(p));
}

/** Reads the file again; a missing, unreadable or invalid file gives the default policy and a problem line. */
export async function loadPolicy(): Promise<Policy> {
  try {
    const parsed = parsePolicy(await readPolicyFile());
    policy = parsed.policy;
    problem = parsed.problem;
    if (problem) {logWarn('loadPolicy:', problem);}
  } catch (e) {
    policy = defaultPolicy();
    problem = `The settings for what scripts may do couldn't be read (${errorMessage(e)}); the defaults are in effect.`;
    logError('loadPolicy failed', errorMessage(e));
  }
  loaded = true;
  emit();
  return policy;
}

/** The policy, loading it on first use. */
export async function currentPolicy(): Promise<Policy> {
  return loaded ? policy : loadPolicy();
}

export type SaveResult = {ok: true} | {ok: false; message: string};

/** Saves a new policy. Refused while a script runs or a plan is being applied. */
export async function savePolicy(next: Policy): Promise<SaveResult> {
  const phase = getPhase();
  if (phase === 'running' || phase === 'applying') {
    return {ok: false, message: 'Wait until the script has finished; the settings can be changed then.'};
  }
  try {
    await writePolicyFile(serializePolicy(next));
    policy = next;
    problem = null;
    loaded = true;
    emit();
    return {ok: true};
  } catch (e) {
    return {ok: false, message: `Not saved: ${errorMessage(e)}`};
  }
}

/** Test helper. */
export function resetPolicyForTests(): void {
  policy = defaultPolicy();
  problem = null;
  loaded = false;
  listeners.clear();
}
