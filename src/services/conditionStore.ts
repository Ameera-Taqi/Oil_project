/**
 * Observable condition-monitoring state shared by desktop, spatial and VR presentations.
 * Holds no Three.js objects, no DOM and no equipment selection state.
 */

import type { AssetCondition, ComponentCondition, RuleEvaluation, SensorCondition } from '../domain/condition';
import type { MonitoringConfigIssue } from '../domain/monitoringRules';

export type ConditionEngineStatus = 'idle' | 'waiting_for_telemetry' | 'running' | 'configuration_error' | 'disposed';

export interface ConditionState {
  readonly status: ConditionEngineStatus;
  readonly revision: number;
  readonly configVersion: string;
  readonly configModified: boolean;
  /** Issues from the last rejected configuration (the previous valid configuration stays active). */
  readonly configIssues: ReadonlyArray<MonitoringConfigIssue>;
  readonly runKey: string;
  readonly evaluatedAtMs: number;
  readonly sensors: ReadonlyMap<string, SensorCondition>;
  readonly components: ReadonlyMap<string, ComponentCondition>;
  readonly asset: AssetCondition | null;
  readonly evaluations: ReadonlyArray<RuleEvaluation>;
}

export type ConditionListener = (state: ConditionState, prev: ConditionState) => void;

export interface ConditionStore {
  getState(): ConditionState;
  update(patch: Partial<ConditionState>): void;
  subscribe(listener: ConditionListener): () => void;
  listenerCount(): number;
}

export function createConditionStore(): ConditionStore {
  let state: ConditionState = {
    status: 'idle',
    revision: 0,
    configVersion: '',
    configModified: false,
    configIssues: [],
    runKey: '',
    evaluatedAtMs: 0,
    sensors: new Map(),
    components: new Map(),
    asset: null,
    evaluations: [],
  };
  const listeners = new Set<ConditionListener>();
  return {
    getState: () => state,
    update(patch) {
      const prev = state;
      state = { ...state, ...patch, revision: state.revision + 1 };
      for (const l of [...listeners]) l(state, prev);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    listenerCount: () => listeners.size,
  };
}
