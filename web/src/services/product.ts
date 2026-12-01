import type { InstanceResponse, RoutingResultResponse, OptimizationJob } from '../types/api';

export function validateCompletedResult(instance: InstanceResponse, result: RoutingResultResponse) {
  validateRouteResult(instance,result);
  const e=result.execution;
  if (result.method==='strategy' && (e?.independently_validated!==true || e.schedule_completed!==true || e.route_validity!=='validated'))
    throw new Error('Strategy application did not return independent completion evidence.');
  if (result.feasible!==true || !instance.problem_fingerprint || !instance.matrix_fingerprint ||
      result.distance_units!==instance.distance_units || !e || e.status!=='completed' ||
      !['local_search_complete','no_perturbation_available','ils_iteration_limit','historical_baseline_complete'].includes(e.termination||'') ||
      e.schedule_completed===false || e.budget_exhausted || e.neighborhoods_truncated || e.search_status && e.search_status!=='completed')
    throw new Error('No completed validated search was returned. Previous routes were retained.');
  if (metricCheck(result)!=='passed')
    throw new Error('Route metrics failed validation. Previous routes were retained.');
}

function metricCheck(result?:RoutingResultResponse|null) {
  if (!result) return 'unavailable';
  const distances = Array.isArray(result.drivers) ? result.drivers.map(d=>d?.distance) : [];
  if (!distances.length || distances.some(d=>!Number.isFinite(d) || d<0)) return 'invalid driver distance';
  const sum=distances.reduce((n,d)=>n+d,0), longest=Math.max(...distances);
  const matches = (reported:number, measured:number) => Number.isFinite(reported) && reported>=0 && Number.isFinite(measured) &&
    Math.abs(reported-measured)<=1e-8*Math.max(1,measured);
  if (!matches(result.total_distance,sum)) return 'fleet total differs from driver distances';
  if (!matches(result.longest_route_distance,longest)) return 'longest route differs from driver distances';
  return 'passed';
}

const methods = ['portfolio','vnd','vnd_ils','adaptive','strategy'];
const statuses = ['pending','running','cancelling','completed','incomplete','cancelled','failed'];
const completeReasons = ['local_search_complete','no_perturbation_available','ils_iteration_limit'];
const terminations = [...completeReasons,'deadline','operation_budget','controller_stop','operator_call_limit',
  'neighborhood_limit','cancelled','request_failure','controller_unavailable','operator_error','completed_with_errors'];
const known = (value:unknown, allowed:string[]) => typeof value==='string' && allowed.includes(value) ? value : null;
const flag = (value:unknown) => typeof value==='boolean' ? value : null;
export class ConfirmationError extends Error {
  constructor(reason:string, readonly checks:Record<string,boolean|string|number|null>) {
    super(reason+' Previous routes were retained. Check the confirmation details before retrying.');
  }
}

/** Check the serialized job. A cached attempt or an earlier comparison row cannot establish publication. */
export function completedOptimizationResult(instance:InstanceResponse, job:OptimizationJob, requestedMethod=job.method) {
  if (job.status!=='completed') return null;
  const result=job.result, execution=result?.execution;
  const checks = {
    job_id: typeof job.job_id==='string' && /^[\w-]{1,100}$/.test(job.job_id) ? job.job_id : null,
    requested_method:known(requestedMethod,methods), job_method:known(job.method,methods), job_status:known(job.status,statuses),
    published:flag(job.published), result_present:!!result, result_method:known(result?.method,methods),
    instance_match:!!instance.instance_id && job.instance_id===instance.instance_id && result?.instance_id===instance.instance_id,
    problem_match:!!instance.problem_fingerprint && job.problem_fingerprint===instance.problem_fingerprint && result?.problem_fingerprint===instance.problem_fingerprint,
    matrix_match:!!instance.matrix_fingerprint && job.matrix_fingerprint===instance.matrix_fingerprint && result?.matrix_fingerprint===instance.matrix_fingerprint,
    units_match:!!instance.distance_units && result?.distance_units===instance.distance_units,
    result_job_id_present:typeof execution?.optimization_job_id==='string' && !!execution.optimization_job_id,
    result_job_id_match:!!job.job_id && execution?.optimization_job_id===job.job_id,
    independently_validated:flag(execution?.independently_validated), route_validity:known(execution?.route_validity,['validated','unverified']),
    feasible:flag(result?.feasible),
    execution_status:known(execution?.status,statuses), termination:known(execution?.termination,terminations),
    job_termination:known(job.termination,terminations), search_status:known(execution?.search_status,statuses),
    schedule_completed:flag(execution?.schedule_completed), budget_exhausted:flag(execution?.budget_exhausted),
    truncated:typeof execution?.neighborhoods_truncated==='number' ? execution.neighborhoods_truncated : null,
    fleet_coverage:!!result && validCoverage(instance,result), route_metrics:metricCheck(result),
  };
  function reject(message:string):never { throw new ConfirmationError(message,checks); }
  if (checks.published!==true) reject('The server did not confirm publication for this job.');
  if (!result) return reject('The completed job contained no route.');
  if (!checks.job_id || !checks.result_job_id_present) reject('The optimization job ID is missing. Check that the API and frontend are running the same RouteIQ version.');
  if (!checks.result_job_id_match) reject('The route belongs to a different optimization job.');
  if (!checks.requested_method || job.method!==requestedMethod || result.method!==requestedMethod) reject('The route method differs from the requested optimization.');
  if (!checks.instance_match) reject('The route or job belongs to another plan.');
  if (!checks.problem_match) reject('The route or job has a different problem fingerprint.');
  if (!checks.matrix_match) reject('The route or job has a different matrix fingerprint.');
  if (!checks.units_match) reject('Route distance units differ from the selected plan.');
  if (!checks.independently_validated || execution?.route_validity!=='validated') reject('Independent route validation was not confirmed.');
  if (!checks.feasible) reject('The server did not confirm route feasibility.');
  if (checks.execution_status!=='completed' || checks.search_status!=='completed') reject('The execution record does not confirm a completed search.');
  if (!completeReasons.includes(execution?.termination ?? '') || job.termination!==execution?.termination) reject('The job and route do not confirm the same completed termination reason.');
  if (!checks.schedule_completed) reject('The execution record does not confirm a finished schedule.');
  if (checks.budget_exhausted!==false) reject('A finished schedule requires explicit confirmation that the budget was not exhausted.');
  if (checks.truncated!==0) reject('A completed search requires zero truncated neighborhoods.');
  if (!checks.fleet_coverage) reject('The routes failed stop coverage, depot, or driver workload checks.');
  if (checks.route_metrics!=='passed') reject('Route metric check failed: '+checks.route_metrics+'.');
  return result;
}

export const activeStatus = (status?: string) => !!status && ['pending', 'running', 'cancelling'].includes(status);
export const statusText = (value?: string) => ({ils_iteration_limit:'configured ILS iterations finished',
  controller_stop:'controller requested stop',operation_budget:'operation budget reached',
  deadline:'time deadline reached',operator_call_limit:'operator-call limit reached',
  neighborhood_limit:'neighborhood scan truncated',operator_error:'operator execution failed'} as Record<string,string>)[value||''] || (value || 'unavailable').replace(/_/g, ' ');

export function validateRouteResult(instance: InstanceResponse, result: RoutingResultResponse) {
  if (result.instance_id !== instance.instance_id ||
      instance.problem_fingerprint && result.problem_fingerprint !== instance.problem_fingerprint ||
      instance.matrix_fingerprint && result.matrix_fingerprint !== instance.matrix_fingerprint)
    throw new Error('The result belongs to another problem or distance matrix. Recalculate this plan.');
  if (result.feasible === false || !Number.isFinite(result.total_distance) || result.total_distance < 0)
    throw new Error('The server did not return a feasible route result.');
  if (!validCoverage(instance,result) || result.drivers.some(d=>!Number.isFinite(d.distance) || d.distance<0))
    throw new Error('Route validation failed: each stop must appear once within the driver workload limits.');
}

function validCoverage(instance:InstanceResponse,result:RoutingResultResponse) {
  if (!Array.isArray(result.drivers) || result.drivers.some(d=>!d || !Array.isArray(d.route) || !d.route.every(Number.isInteger))) return false;
  const stops = result.drivers.flatMap(driver => driver.route.slice(1, -1));
  const expected = instance.stops.map(stop => stop.stop_id).sort((a, b) => a - b);
  return !(result.drivers.length !== instance.num_drivers || new Set(result.drivers.map(d => d.driver_id)).size !== instance.num_drivers ||
    stops.sort((a, b) => a - b).join(',') !== expected.join(',') ||
    result.drivers.some(d => d.driver_id < 0 || d.driver_id >= instance.num_drivers || !Number.isInteger(d.driver_id) ||
      d.route.length < 2 || d.route[0] !== 0 || d.route[d.route.length - 1] !== 0 || d.route.slice(1, -1).includes(0) ||
      d.route.length - 2 < (instance.workload?.minimum_stops[d.driver_id] ?? Math.floor(instance.num_stops / instance.num_drivers)) ||
      d.route.length - 2 > (instance.workload?.maximum_stops[d.driver_id] ?? Math.ceil(instance.num_stops / instance.num_drivers))));
}

/** One request at a time; cleanup aborts and prevents all late updates. */
export function watchTask<T extends { job_id?: string; status: string }>(
  id: string, fetcher: (id: string, signal: AbortSignal) => Promise<T>,
  update: (state: T, signal: AbortSignal) => void | Promise<void>, error: (message: string, terminal?: boolean) => void,
) {
  const controller = new AbortController();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const poll = async () => {
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      const data = await fetcher(id, signal);
      if (stopped) return;
      if (data.job_id !== id) throw new Error('Unexpected job identity. Progress was not applied.');
      await update(data, signal);
      if (!stopped && activeStatus(data.status)) timer = setTimeout(poll, 1500);
    } catch (reason) {
      if (stopped) return;
      const status = (reason as { status?: number } | null)?.status;
      const terminal = status === 404 || status === 410;
      error(reason instanceof Error ? reason.message : 'Progress unavailable. Retrying.', terminal);
      if (!terminal) timer = setTimeout(poll, 4000);
    }
  };
  void poll();
  return () => { stopped = true; clearTimeout(timer); controller.abort(); };
}
