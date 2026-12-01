import type { Dispatch, SetStateAction } from 'react';
import type { OptimizationJob } from '../types/api';
import { methodNames, type Method } from '../services/workflow';
import { activeStatus, statusText } from '../services/product';
import { AdaptiveActivity } from './AdaptiveActivity';
import { ControllerEvidence } from './OptimizationDetails';

export interface Budget { operations: number; seconds: number; search_seed: number; adaptiveModel?:string; experienceJobs?:string; }
export const defaultBudget: Budget = { operations: 100000, seconds: 10, search_seed: 0 };
export function OptimizationControls({ budget, setBudget, busy, job, error, onRun, onCancel }: {
  budget: Budget; setBudget: Dispatch<SetStateAction<Budget>>; busy: boolean; job: OptimizationJob | null;
  error: string | null; onRun: (method: Method) => void; onCancel: () => void;
}) {
  return <section className="panel stack optimizer" aria-label="Route optimization controls">
    <div className="section-heading"><div><p className="eyebrow">Go beyond a starting route</p><h2>Choose how to optimize</h2></div><span className="badge">Same stops. Same matrix.</span></div>
    <div className="optimizer-options">{([
      ['nearest_neighbor', 'Starting-route baseline.'],
      ['2opt', 'Traditional route-improvement baseline.'],
      ['vnd', 'Uses trusted construction methods and a sequence of local-search neighbourhood operators to improve the current multi-driver routes. Continues searching within the configured operation and time budgets.'],
    ] as [Method, string][]).map(([method, description]) => <div key={method}><h3>{method==='vnd'?'Hybrid VND — Conventional search':method==='nearest_neighbor'?'Nearest Neighbour':methodNames[method]}</h3><p>{description}</p><button className="button secondary" disabled={busy} onClick={() => onRun(method)}>{method==='2opt'?'2-Opt':method==='nearest_neighbor'?'Nearest Neighbour':'Run '+methodNames[method]}</button></div>)}</div>
    <h3>Adaptive VND — LLM-guided search</h3>
    <p>An LLM analyses measured search progress and operator effectiveness. It can adjust operator priorities, work allocation and bounded diversification decisions to spend the remaining search budget more selectively.</p>
    <p className="small muted">The goal is to reduce computational search effort while maintaining good delivery routes. A small increase in route distance may be acceptable when it substantially reduces solver work.</p>
    <details><summary>Adaptive LLM search on this plan</summary><p className="small muted">Ollama uses aggregate plan features to select construction, operator order and an initial work allocation. At checkpoints it can continue, reorder operators, request bounded seeded diversification or stop. The optimizer validates each action. This adapts search decisions; it does not train the model or guarantee an improvement. Provider time shares the solver deadline.</p>
      <label>Adaptive Ollama model<input disabled={busy} maxLength={128} value={budget.adaptiveModel || 'qwen3:1.7b'} onChange={e=>setBudget(b=>({...b,adaptiveModel:e.target.value}))}/></label>
      <label>Development experience job IDs (optional, comma separated)<input disabled={busy} value={budget.experienceJobs || ''} onChange={e=>setBudget(b=>({...b,experienceJobs:e.target.value}))}/></label>
      <p className="small muted">At most 4 model requests, 15 seconds of provider time, and 40,000 reserved context/output tokens. Selected experience must be terminal development evidence; validation and held-out records are rejected. If Ollama is unavailable, this search cannot start.</p>
      <button className="button secondary" disabled={busy || budget.operations===0 || budget.seconds===0} onClick={()=>onRun('adaptive')}>Run Adaptive LLM search</button>
    </details>
    <details><summary>Additional search options</summary><button className="button secondary" disabled={busy} onClick={()=>onRun('vnd_ils')}>Run Hybrid VND + ILS</button></details>
    <details><summary>Search budget and reproducibility</summary><p className="small muted">Limits bound computation; reaching a limit is reported as incomplete. Cancellation is cooperative. Road geometry requests may take up to their network timeout to stop.</p><div className="form-grid">
      <label>Operation limit<input disabled={busy} type="number" min="0" max="500000" value={budget.operations} onChange={e => setBudget(b => ({ ...b, operations: Number(e.target.value) }))} /></label>
      <label>Solver time limit (seconds)<input disabled={busy} type="number" min="0" max="30" value={budget.seconds} onChange={e => setBudget(b => ({ ...b, seconds: Number(e.target.value) }))} /></label>
      <label>Search seed<input disabled={busy} type="number" min="0" max="4294967295" value={budget.search_seed} onChange={e => setBudget(b => ({ ...b, search_seed: Number(e.target.value) }))} /></label>
    </div></details>
    {activeStatus(job?.status) && <div className="notice busy" role="status"><span className="spinner" aria-hidden="true" />{statusText(job?.stage)} · {job?.status}. Your current routes stay visible.<button className="text-button" onClick={onCancel} disabled={job?.status === 'cancelling'}>Cancel optimization</button></div>}
    {job?.status === 'cancelled' && <p role="status" className="notice">Optimization cancelled. Previously calculated routes were retained.</p>}
    {job?.method==='adaptive' && job.controller && <AdaptiveActivity evidence={job.controller}/>}
    {job?.controller && <ControllerEvidence evidence={job.controller}/>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {job?.execution && !activeStatus(job.status) && <details><summary>Last search technical details</summary><p>{statusText(job.termination)}</p><pre>{JSON.stringify(job.execution,null,2)}</pre></details>}
  </section>;
}
