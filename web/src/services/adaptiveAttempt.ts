import type { InstanceResponse, OptimizationJob } from '../types/api';
import { activeStatus, statusText } from './product';

export type AdaptiveAttempt = Pick<OptimizationJob,
  'instance_id' | 'problem_fingerprint' | 'matrix_fingerprint' | 'status' | 'termination' |
  'published' | 'controller' | 'result' | 'error'> & { job_id?: string };

export function forSelectedPlan(attempt: AdaptiveAttempt | null | undefined, plan: InstanceResponse) {
  return attempt?.instance_id === plan.instance_id &&
    attempt.problem_fingerprint === plan.problem_fingerprint &&
    attempt.matrix_fingerprint === plan.matrix_fingerprint ? attempt : null;
}

// Only display known categories. Transport bodies and model output may contain private data.
export function launchFailure(reason: unknown) {
  const message = reason instanceof Error ? reason.message : '';
  const status = (reason as {status?:number} | null)?.status;
  if (/not installed|model missing/i.test(message)) return 'The requested Ollama model is unavailable.';
  if (/ollama.*unreachable/i.test(message)) return 'Local Ollama is unreachable.';
  if (status === 503) return 'The Ollama availability check failed.';
  if (status === 429) return 'Optimization capacity is full.';
  if (status === 409) return 'The server rejected this plan or it already has an active optimization.';
  if (status === 422) return 'The server rejected the adaptive search settings.';
  return 'The backend could not confirm the optimization request.';
}

export function attemptMessage(attempt: AdaptiveAttempt) {
  if (activeStatus(attempt.status)) return attempt.status === 'cancelling'
    ? 'Adaptive VND cancellation is pending.'
    : 'Adaptive VND is running. Its efficiency comparison will appear when the search finishes.';
  if (attempt.status === 'cancelled') return 'Adaptive VND was cancelled. No completed comparison result was published.';
  if (attempt.status === 'incomplete') {
    const incumbent = attempt.result?.feasible && attempt.result.execution?.independently_validated;
    return 'Adaptive VND stopped before completing its search (' + statusText(attempt.termination) + '). ' +
      (incumbent ? 'The route is a validated incumbent.' : 'No completed route is available from this attempt.');
  }
  if (attempt.status === 'failed') {
    if (attempt.termination === 'job_unavailable') return 'The backend no longer has this Adaptive VND job. Its outcome could not be confirmed.';
    const initial = attempt.controller?.decisions?.find(d => d.stage === 'initial' && !d.accepted);
    const code = initial?.request.failure_kind ?? initial?.request.error ?? attempt.termination;
    const descriptions: Record<string,string> = {
      timeout:'The Ollama request timed out.', deadline:'The search time limit expired.',
      invalid_model_response:'Ollama returned an invalid strategy response.',
      ollama_unreachable:'Local Ollama is unreachable.',
      inapplicable_construction:'The selected construction is unsupported for this plan.',
      controller_unavailable:'Initial Ollama strategy selection failed.',
      provider_or_response_failure:'The provider request or initial strategy response failed.',
      request_failure:'The optimization request failed.'
    };
    const detail = attempt.termination === 'launch_failed' ? attempt.error :
      descriptions[code || ''] ?? (initial ? 'Initial Ollama strategy selection failed.' : 'The optimization failed.');
    return 'Adaptive VND did not produce a route. ' + detail;
  }
  return null;
}
