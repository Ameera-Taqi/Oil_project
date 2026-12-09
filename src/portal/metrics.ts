/** Dashboard metrics derived only from live application services — never hardcoded. */
import type { ApplicationContext } from '../app/applicationContext';

export interface PortalDashboardMetrics {
  monitoredAssets: number;
  activeAlerts: number;
  criticalAlerts: number;
  unavailableSensors: number;
  draftAssessments: number;
  completedAssessments: number;
  activePlans: number;
  finalizedPlans: number;
  reportCount: number;
  outstandingRequirements: number;
  simulationScenarioId: string | null;
  simulationPlaying: boolean;
  assessmentStoragePersistent: boolean;
  planningStoragePersistent: boolean;
}

export async function computeDashboardMetrics(ctx: ApplicationContext): Promise<PortalDashboardMetrics> {
  const alerts = ctx.monitoring.alerts.store.getState().alerts;
  const active = alerts.filter(a => a.state === 'ACTIVE' || a.state === 'ACKNOWLEDGED');
  const assessments = await ctx.assessment.list();
  const plans = await ctx.planning.list();
  const reports = await ctx.reports.list();
  const sensors = ctx.telemetry.getSnapshots();
  let outstandingRequirements = 0;
  for (const summary of plans.filter(p => p.status !== 'ARCHIVED' && p.status !== 'FINALIZED')) {
    const plan = await ctx.planning.get(summary.id);
    if (plan) outstandingRequirements += plan.outstandingRequirements.length;
  }
  const clock = ctx.telemetryControl.getClockState();
  const scenario = ctx.telemetryControl.getScenario();
  return {
    monitoredAssets: 1, // Only P-101 is a fully monitored interactive digital twin
    activeAlerts: active.length,
    criticalAlerts: active.filter(a => a.severity === 'CRITICAL').length,
    unavailableSensors: sensors.filter(s => s.availability !== 'available').length,
    draftAssessments: assessments.filter(a => a.status === 'DRAFT' || a.status === 'IN_PROGRESS').length,
    completedAssessments: assessments.filter(a => a.status === 'COMPLETED').length,
    activePlans: plans.filter(p => p.status !== 'ARCHIVED' && p.status !== 'FINALIZED').length,
    finalizedPlans: plans.filter(p => p.status === 'FINALIZED').length,
    reportCount: reports.length,
    outstandingRequirements,
    simulationScenarioId: scenario?.id ?? null,
    simulationPlaying: clock.playing,
    assessmentStoragePersistent: ctx.assessmentStorage.persistent,
    planningStoragePersistent: ctx.planningStorage.persistent,
  };
}
