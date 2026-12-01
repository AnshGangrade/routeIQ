import type { InstanceResponse, OptimizationJob } from '../types/api';
import { activeStatus, statusText } from './product';
import { formatDistance } from './distance';

export const trackedMethods = ['vnd', 'adaptive'] as const;
export type TrackedMethod = typeof trackedMethods[number];
export const tracked = (method: string): method is TrackedMethod => method === 'vnd' || method === 'adaptive';
export const methodLabel = (method: TrackedMethod) => method === 'vnd' ? 'Hybrid VND' : 'Adaptive VND';
export interface PlanIdentity { instance_id: string; problem_fingerprint: string; matrix_fingerprint: string }
export interface Attempt extends PlanIdentity {
  method: TrackedMethod;
  job_id?: string;
  status: OptimizationJob['status'] | 'unavailable';
  termination?: string;
  failure?: Failure;
  search_seed: number | null;
  operation_limit: number | null;
  time_limit_seconds: number | null;
  published: boolean;
  verified: boolean;
  distance?: number;
  updated: number;
}
const messages = {
  model_missing:'The requested Ollama model is unavailable.',
  ollama_unreachable:'Local Ollama is unreachable.',
  provider_unavailable:'The Ollama availability check failed.',
  capacity:'Optimization capacity was reached.',
  conflict:'The plan changed or already has an active optimization.',
  invalid_settings:'The search settings were rejected.',
  unavailable_plan:'The backend no longer has this plan.',
  backend_unavailable:'The backend could not confirm the request.',
  timeout:'The Ollama request timed out.',
  deadline:'The configured search time limit expired.',
  invalid_model_response:'Ollama returned an invalid strategy response.',
  inapplicable_construction:'The selected construction is unsupported for this plan.',
  controller_unavailable:'Initial Ollama strategy selection failed.',
  provider_or_response_failure:'The provider request or initial strategy response failed.',
  request_failure:'The optimization failed before publishing a completed route.',
};
type Failure = keyof typeof messages;
export const failureMessage = (failure: Failure) => messages[failure];
export function launchFailure(reason: unknown, method: TrackedMethod): Failure {
  const message = reason instanceof Error ? reason.message : '';
  const status = (reason as {status?:number} | null)?.status;
  if (method === 'adaptive') {
    if (/not installed|model missing|model unavailable/i.test(message)) return 'model_missing';
    if (/ollama.*unreachable/i.test(message)) return 'ollama_unreachable';
    if (status === 503) return 'provider_unavailable';
  }
  if (status === 429) return 'capacity';
  if (status === 409) return 'conflict';
  if (status === 422) return 'invalid_settings';
  if (status === 404) return 'unavailable_plan';
  return 'backend_unavailable';
}
const reasons = ['launch_failed','launch_unconfirmed','job_unavailable','cancelled','operation_budget','deadline',
  'operator_call_limit','neighborhood_limit','controller_stop','controller_unavailable','completed_with_errors',
  'operator_error','request_failure','cancellation_error','local_search_complete','no_perturbation_available','ils_iteration_limit'];
export function samePlan(a: PlanIdentity, b: Pick<InstanceResponse,keyof PlanIdentity>) {
  return a.instance_id === b.instance_id && a.problem_fingerprint === b.problem_fingerprint && a.matrix_fingerprint === b.matrix_fingerprint;
}
export function fromJob(previous: Attempt, job: OptimizationJob): Attempt {
  if (!samePlan(previous, job) || previous.method !== job.method || previous.job_id && previous.job_id !== job.job_id)
    throw new Error('Unexpected optimization identity.');
  const initial = job.controller?.decisions?.find(d=>d.stage === 'initial' && !d.accepted);
  const kind = initial?.request?.failure_kind ?? initial?.request?.error ?? job.termination;
  const failure = job.status !== 'failed' ? undefined : kind && Object.prototype.hasOwnProperty.call(messages,kind) ? kind as Failure : initial ? 'controller_unavailable' : 'request_failure';
  const result = job.result;
  const verified = !!result && samePlan(previous,result) && result.method === job.method &&
    result.execution?.optimization_job_id === job.job_id && result.feasible === true && result.execution.independently_validated === true;
  return {...previous, job_id:job.job_id, status:job.status, termination:reasons.includes(job.termination || '') ? job.termination : undefined,
    failure, verified, published:job.published === true, distance:verified ? result.total_distance : undefined, updated:Date.now()};
}
export function attemptMessage(attempt: Attempt, mode: string) {
  const name = methodLabel(attempt.method);
  if (activeStatus(attempt.status)) return attempt.status === 'cancelling' ? name+' cancellation is pending.' :
    name+' is running. Comparison will be available when the search finishes.';
  if (attempt.status === 'unavailable') return name + (attempt.job_id ?
    ' job is no longer available from the backend. Its outcome could not be confirmed.' :
    ' launch was interrupted before a job ID was received. Its outcome could not be confirmed.');
  if (attempt.status === 'cancelled') return name+' was cancelled. No completed result was produced.';
  if (attempt.status === 'incomplete') return name+' search was incomplete ('+statusText(attempt.termination)+'). '+
    (attempt.verified ? 'Validated incumbent'+(attempt.distance === undefined ? '' : ' at '+formatDistance(attempt.distance,mode))+'. ' : 'No verified incumbent was returned. ')+
    'Excluded from completed-search efficiency.';
  if (attempt.status === 'failed') return name+' failed ('+statusText(attempt.termination)+'). '+messages[attempt.failure ?? 'request_failure'];
  return null;
}

// Store identifiers and allowlisted scalar metadata only.
const attemptsKey = 'routeiq.optimization-attempts.v1';
const planKey = 'routeiq.selected-plan.v1';
const limit = 40;
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_:.\-]{1,150}$/.test(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
function identity(value: Partial<PlanIdentity> | null): PlanIdentity | null {
  if (!value || !id(value.instance_id) || !id(value.matrix_fingerprint) || !id(value.problem_fingerprint)) return null;
  return { instance_id:value.instance_id, problem_fingerprint:value.problem_fingerprint, matrix_fingerprint:value.matrix_fingerprint };
}
export function selectedPlan(): PlanIdentity | null {
  try {return identity(JSON.parse(sessionStorage.getItem(planKey) || 'null'));} catch {return null;}
}
export function rememberPlan(plan: PlanIdentity) {
  try { sessionStorage.setItem(planKey, JSON.stringify(identity(plan))); } catch { /* In-memory session still works. */ }
}
function decode(raw: Attempt): Attempt | null {
  const plan = identity(raw);
  if (!plan) return null;
  const rejectedSettings = raw.status === 'failed' && raw.failure === 'invalid_settings';
  if (!tracked(raw.method) || !['pending','running','cancelling','completed','failed','incomplete','cancelled','unavailable'].includes(raw.status) ||
      !finite(raw.updated) || !rejectedSettings && ![raw.operation_limit,raw.time_limit_seconds,raw.search_seed].every(finite) ||
      typeof raw.verified !== 'boolean' || typeof raw.published !== 'boolean' || raw.job_id !== undefined && !id(raw.job_id)) return null;
  return {...plan, method:raw.method, job_id:raw.job_id, status:raw.status, updated:raw.updated,
    search_seed:finite(raw.search_seed) ? raw.search_seed : null, operation_limit:finite(raw.operation_limit) ? raw.operation_limit : null,
    time_limit_seconds:finite(raw.time_limit_seconds) ? raw.time_limit_seconds : null,
    published:raw.published, verified:raw.verified, distance:finite(raw.distance)?raw.distance:undefined,
    termination:reasons.includes(raw.termination || '')?raw.termination:undefined,
    failure:raw.failure && Object.prototype.hasOwnProperty.call(messages,raw.failure)?raw.failure:undefined};
}
export function readAttempts(): Attempt[] {
  try {
    const stored = JSON.parse(localStorage.getItem(attemptsKey) || '[]');
    return Array.isArray(stored) ? stored.slice(0,limit).map(decode).filter((a): a is Attempt=>!!a) : [];
  } catch { return []; }
}
export function saveAttempt(previous: Attempt[], next: Attempt) {
  const history = [next,...previous.filter(a=>a.method !== next.method || !samePlan(next,a))].slice(0,limit);
  try { localStorage.setItem(attemptsKey,JSON.stringify(history.map(decode).filter(Boolean))); } catch { /* Storage may be disabled. */ }
  return history;
}

