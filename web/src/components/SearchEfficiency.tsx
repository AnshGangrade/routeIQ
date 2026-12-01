import type { AdaptiveEvidence, ComparisonResponse, InstanceResponse, MethodComparison } from '../types/api';
import { attemptMessage, forSelectedPlan, type AdaptiveAttempt } from '../services/adaptiveAttempt';
import { formatDistance } from '../services/distance';

const measured = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const seconds = (value: unknown) => measured(value) ? value.toFixed(3) + ' s' : 'Unavailable';

function inferenceSeconds(controller: AdaptiveEvidence) {
  const requests = controller.decisions.filter(d => d.request?.calls === 1);
  if (!requests.length || requests.length !== controller.actual_calls ||
      requests.some(d => !measured(d.request?.inference_seconds))) return null;
  return requests.reduce((sum, d) => sum + d.request?.inference_seconds!, 0);
}

function percentDifference(delta: number, baseline: number) {
  return baseline > 0 ? (Math.abs(delta) / baseline * 100).toFixed(2) + '%' : 'percentage unavailable with zero baseline';
}

function RunMetrics({ row, mode }: { row: MethodComparison; mode: string }) {
  const execution = row.execution!;
  const controller = execution.controller;
  return <article className="method-option"><div>
    <h3>{row.method === 'vnd' ? 'Hybrid VND' : 'Adaptive VND (LLM-guided)'}</h3>
    <dl className="execution-grid">
      <div><dt>Total fleet distance</dt><dd>{formatDistance(row.total_distance, mode)}</dd></div>
      <div><dt>Longest driver route</dt><dd>{formatDistance(row.longest_route_distance, mode)}</dd></div>
      <div><dt>Solver operations</dt><dd>{execution.operations?.toLocaleString()}</dd></div>
      <div><dt>Operator calls</dt><dd>{execution.operator_calls ?? 'Unavailable'}</dd></div>
      <div><dt>Elapsed search time (includes model requests)</dt><dd>{seconds(row.computation_time)}</dd></div>
      <div><dt>Total job time (includes validation and geometry)</dt><dd>{seconds(execution.job_elapsed_seconds)}</dd></div>
      {controller && <>
        <div><dt>Model requests</dt><dd>{controller.actual_calls ?? 'Unavailable'}</dd></div>
        <div><dt>Provider request time</dt><dd>{seconds(controller.model_seconds)}</dd></div>
        <div><dt>Ollama inference (prompt and generation)</dt><dd>{seconds(inferenceSeconds(controller))}</dd></div>
        <div><dt>Reported tokens</dt><dd>{controller.reported_tokens ?? 'Unavailable'}{controller.usage_known === false && ' (incomplete reporting)'}</dd></div>
      </>}
    </dl>
  </div></article>;
}

interface EfficiencyProps {
  vndAttempted?: boolean;
  attempt?: AdaptiveAttempt | null;
  loading?: boolean;
  fetchError?: boolean;
  onRetry?: () => void;
  comparison: ComparisonResponse | null;
  instance: InstanceResponse;
  completed: MethodComparison[];
}

// Use raw rows to explain exclusions. Only rows admitted by Compare's verification
// gate can reach the arithmetic below.
export function SearchEfficiency({ comparison, instance, completed, attempt, vndAttempted, loading, fetchError, onRetry }: EfficiencyProps) {
  const conventional = comparison?.comparisons.find(row => row.method === 'vnd');
  const adaptive = comparison?.comparisons.find(row => row.method === 'adaptive');
  const current = forSelectedPlan(attempt, instance);
  if (current) {
    const message = attemptMessage(current);
    if (message) return <p className="small muted" role="status">{message}</p>;
    if (current.status === 'completed') {
      if (loading) return <p role="status">Refreshing the completed Adaptive VND result…</p>;
      if (fetchError) return <p role="status">Adaptive VND completed. Retry comparison to synchronize its result.</p>;
      if (!adaptive || current.published === false ||
          ((current.result?.execution?.optimization_job_id || adaptive.execution?.optimization_job_id) &&
            adaptive.execution?.optimization_job_id !== current.job_id))
        return <div className="notice" role="status">Adaptive VND completed, but its completed result is missing from Compare.
          {onRetry && <button className="text-button" onClick={onRetry}>Refresh comparison</button>}</div>;
    }
  }
  if (!comparison || (!conventional && !adaptive)) return null;
  if (!conventional && vndAttempted) return <p className="small muted">Hybrid VND was attempted. Compare has no saved Hybrid VND route for this plan.</p>;
  if (!conventional || !adaptive) {
    return <p className="small muted">Run both Hybrid VND and Adaptive VND on the same plan to compare search efficiency.
      {!adaptive && ' Run Adaptive VND from Route Plan to generate a result for this plan.'}{' '}Missing result: {conventional ? 'Adaptive VND' : 'Hybrid VND'}.</p>;
  }

  const mode = instance.mode;
  const reasons: string[] = [];
  if (comparison.instance_id !== instance.instance_id) reasons.push('The results belong to another plan.');
  for (const [key,label] of [['problem_fingerprint','problem fingerprint'],['matrix_fingerprint','matrix fingerprint']] as const) {
    if (!instance[key] || !comparison[key]) reasons.push('The selected plan or comparison is missing its ' + label + '.');
    else if (comparison[key] !== instance[key]) reasons.push('The comparison ' + label + ' differs from the selected plan.');
  }

  for (const [name,row] of [['Hybrid VND',conventional],['Adaptive VND',adaptive]] as const) {
    const before = reasons.length;
    if ('instance_id' in row && row.instance_id !== instance.instance_id) reasons.push(name + ' belongs to another plan.');
    for (const [key,label] of [['problem_fingerprint','problem fingerprint'],['matrix_fingerprint','matrix fingerprint'],['distance_units','distance units']] as const) {
      if (!row[key]) reasons.push(name + ' is missing its ' + label + '.');
      else if (row[key] !== instance[key]) reasons.push(name + ' has different ' + label + ' from the selected plan.');
    }
    if (!row.execution) reasons.push(name + ' has no saved execution metadata.');
    else if (row.execution.status !== 'completed' || row.execution.schedule_completed === false ||
             row.execution.budget_exhausted || row.execution.neighborhoods_truncated) {
      reasons.push(name + ' did not complete its search schedule (' + [row.execution.status,row.execution.termination].filter(Boolean).join(', ') + ').');
    }
    if (row.server_verified !== true || row.feasible !== true) reasons.push(name + ' lacks independent route verification.');
    if (!completed.includes(row) && reasons.length === before) reasons.push(name + ' did not pass completed-result verification for this plan.');
  }

  const a = adaptive.execution, b = conventional.execution;
  for (const [key,label,unit] of [['search_seed','search seed',''], ['operation_limit','operation limit',''], ['time_limit_seconds','configured time limit',' s']] as const) {
    const left = b?.[key], right = a?.[key];
    if (!measured(left) || !measured(right)) {
      const missing = [!measured(left) && 'Hybrid VND', !measured(right) && 'Adaptive VND'].filter(Boolean).join(' and ');
      reasons.push(missing + ' has no valid saved ' + label + '.');
    } else if (left !== right) {
      reasons.push('Different ' + label + 's (Hybrid VND ' + left + unit + ' vs Adaptive VND ' + right + unit + ').');
    }
  }
  if (a?.controller?.mode !== 'ollama' || !Array.isArray(a.controller.decisions) ||
      !a.controller.decisions.some(d => d?.stage === 'initial' && d.source === 'LLM proposal' && d.accepted === true)) {
    reasons.push('Adaptive VND lacks a recorded accepted Ollama initial selection.');
  }
  if (!measured(a?.operations) || !measured(b?.operations)) reasons.push('A solver operation count is missing or invalid.');
  if (reasons.length || !measured(a?.operations) || !measured(b?.operations)) {
    return <section className="panel"><h2>Search efficiency vs route quality</h2>
      <p>Comparison unavailable.</p><ul>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
      <p>Rerun the affected searches from Route Plan on the selected plan using the same seed, operation limit and time limit.</p></section>;
  }
  const distance = adaptive.total_distance - conventional.total_distance;
  const work = a.operations - b.operations;
  const slower = measured(a.job_elapsed_seconds) && measured(b.job_elapsed_seconds) && a.job_elapsed_seconds > b.job_elapsed_seconds;
  return <section className="panel stack">
    <h2>Search efficiency vs route quality</h2>
    <div className="form-grid"><RunMetrics row={conventional} mode={mode}/><RunMetrics row={adaptive} mode={mode}/></div>
    <p>Compared with Hybrid VND, adaptive search produced {distance === 0 ? 'the same fleet distance'
      : 'a ' + (distance < 0 ? 'shorter' : 'longer') + ' route'} · {formatDistance(Math.abs(distance), mode)} difference
      {' '}({percentDifference(distance, conventional.total_distance)}).</p>
    <p>Adaptive search used {Math.abs(work).toLocaleString()} {work > 0 ? 'more' : work < 0 ? 'fewer' : 'additional'} solver operations
      {' '}({percentDifference(work, b.operations)}). {work < 0 && slower && 'Total job time was higher despite the reduction in solver work.'}</p>
    {a.controller?.decisions.some(d => d.source === 'deterministic fallback') &&
      <p className="small">This run used a deterministic fallback at one or more checkpoints.</p>}
    <p className="small muted">Operations and operator calls measure solver work. CPU instructions and wall-clock seconds use different measures. Provider time includes request overhead and is part of elapsed search time.</p>
  </section>;
}
