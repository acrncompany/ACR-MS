import { Actor, AssigneeSlot, WorkSheet } from './worksheet.models';
import { ActionDef, SectionKey, StageDef, WorkflowConfig } from './workflow.models';

/**
 * The UI's copy of the workflow checks: which buttons and sections to show. Nothing here names a
 * stage; everything comes from the WorkflowConfig served by the backend, which runs the full
 * engine (transitions, required fields, history) and re-checks every request itself.
 */

export const SLOT_FIELD: Record<AssigneeSlot, 'assignedOpsId' | 'assignedTlId' | 'assignedTmId'> = {
  ops: 'assignedOpsId',
  tl: 'assignedTlId',
  tm: 'assignedTmId',
};

export function stageDef(config: WorkflowConfig, key: string): StageDef | undefined {
  return config.stages.find((s) => s.key === key);
}

export function stageLabel(config: WorkflowConfig, key: string): string {
  return stageDef(config, key)?.label ?? key;
}

export function isClosed(sheet: WorkSheet, config: WorkflowConfig): boolean {
  return sheet.stage === config.closedStage;
}

export function isOverdue(sheet: WorkSheet, config: WorkflowConfig, today: string): boolean {
  return !isClosed(sheet, config) && !!sheet.targetDate && sheet.targetDate < today;
}

/** True when the actor may act at the sheet's current stage. */
export function canActAtStage(sheet: WorkSheet, actor: Actor, config: WorkflowConfig): boolean {
  const stage = stageDef(config, sheet.stage);
  if (!stage || stage.terminal || !actor.permissions.includes(stage.permission)) return false;
  if (actor.seesAll || stage.actor === 'any') return true;
  const assignee = sheet[SLOT_FIELD[stage.actor]];
  return !!assignee && actor.subtree.has(assignee);
}

export function availableActions(
  sheet: WorkSheet,
  actor: Actor,
  config: WorkflowConfig,
): ActionDef[] {
  return canActAtStage(sheet, actor, config) ? (stageDef(config, sheet.stage)?.actions ?? []) : [];
}

export function editableSections(
  sheet: WorkSheet,
  actor: Actor,
  config: WorkflowConfig,
): Set<SectionKey> {
  return canActAtStage(sheet, actor, config)
    ? new Set(stageDef(config, sheet.stage)?.sections ?? [])
    : new Set();
}

function inFlight(sheet: WorkSheet, config: WorkflowConfig): boolean {
  return sheet.stage !== config.firstStage && !isClosed(sheet, config);
}

export function canReassign(sheet: WorkSheet, actor: Actor, config: WorkflowConfig): boolean {
  return inFlight(sheet, config) && actor.permissions.includes(config.reassignPermission);
}

export function canRetarget(sheet: WorkSheet, actor: Actor, config: WorkflowConfig): boolean {
  return inFlight(sheet, config) && actor.permissions.includes(config.retargetPermission);
}
