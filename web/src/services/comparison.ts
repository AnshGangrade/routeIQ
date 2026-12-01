import { api } from './api';
import { validateRouteResult } from './product';
import { completedMeasurement } from './routeEvidence';
import type { InstanceResponse, RoutingResultResponse, MethodComparison } from '../types/api';

export const comparisonMethods = ['nearest_neighbor', '2opt'] as const;
export interface ComparisonProgress { status:string; stage:string; errors:string[]; }
export function recommendedResult(rows:MethodComparison[], instance?:InstanceResponse) {
  const completed=instance ? rows.filter(r=>completedMeasurement(instance,r)) : [];
  return completed.reduce<MethodComparison|null>((best,r)=>!best||r.total_distance<best.total_distance?r:best,null);
}
/** One scoped run, using the existing endpoints and their independent validators. */
export class ComparisonRun {
  cancelled=false;
  private started=false;
  constructor(private instance:InstanceResponse, private progress:(p:ComparisonProgress)=>void,
    private result:(r:RoutingResultResponse)=>void, private client=api) {}
  async cancel() {
    this.cancelled=true;
    this.progress({status:'cancelling',stage:'Stopping comparison. An in-flight baseline request must finish; no further methods will start.',errors:[]});

  }
  async run() {
    if(this.started)return;this.started=true;
    const errors:string[]=[];let incomplete=false;let successful=0;
    for(const method of comparisonMethods) {
      if(this.cancelled) break;
      this.progress({status:'running',stage:method==='2opt'?'Refining the starting routes':'Calculating starting routes',errors:[...errors]});
      try {
        const row=await this.client.solveRouting({instance_id:this.instance.instance_id,method});
        validateRouteResult(this.instance,row);
        if(row.method!==method || row.execution?.status==='failed') throw new Error('Invalid comparison method or failed evaluation.');
        if(row.execution?.status==='incomplete') incomplete=true;
        else if(!completedMeasurement(this.instance,row)) throw new Error('Comparison did not return completed, verified measurements.');
        else if(!this.cancelled) {this.result(row);successful++;}
      } catch(e) { errors.push(`${method}: ${e instanceof Error?e.message:'Calculation failed'}`); }
    }
    this.progress({status:this.cancelled?'cancelled':!successful?'failed':errors.length||incomplete?'incomplete':'completed',stage:this.cancelled?'Comparison cancelled; prior routes retained.':errors.length?'Some methods failed. Retry comparison or inspect diagnostics.':incomplete?'A baseline search stopped before completion.':'Comparison complete.',errors});
  }
}
