import { RandomSource } from './rng.js';

export const CHECK_DCS = [10, 15, 20, 25] as const;
export type CheckGrade = 'critical_success' | 'success' | 'failure' | 'critical_failure';
export type CheckMode = 'normal' | 'advantage' | 'disadvantage';

export interface CheckRequest {
  tick: number;
  actorId: string;
  actionId: string;
  stepNo?: number;
  attemptNo?: number;
  /** Raw attribute score 3..18, already charged to the check (not modifier). */
  attribute: number;
  skillGrade: number;
  statusMod?: number;
  contextMod?: number;
  dc: number;
  mode?: CheckMode;
}

export interface CheckBreakdown {
  d20: number;
  attributeMod: number;
  skillBonus: number;
  statusMod: number;
  contextMod: number;
}

export interface CheckResult {
  breakdown: CheckBreakdown;
  total: number;
  dc: number;
  margin: number;
  natural: number;
  /** The d20 actually used (highest for advantage, lowest for disadvantage). */
  d20Used: number;
  d20s: number[];
  grade: CheckGrade;
  mode: CheckMode;
  success: boolean;
  critical: boolean;
}

export function attributeModifier(attribute: number): number {
  if (!Number.isInteger(attribute) || attribute < 3 || attribute > 18) {
    throw new Error(`attribute must be an integer 3..18, got ${attribute}`);
  }
  return Math.floor((attribute - 10) / 2);
}

export function skillBonus(skillGrade: number): number {
  if (!Number.isFinite(skillGrade) || skillGrade < 0) throw new Error(`bad skill grade: ${skillGrade}`);
  return Math.floor(skillGrade / 10);
}

/**
 * Single resolver for every check. Uses R("resolve", T, actor, actionInstance, stepNo, attemptNo, "outcome").
 * Natural 20 / 1 always win; otherwise total−DC: >=+5 critical, >=0 success, >=−5 failure, <=−6 critical failure.
 */
export function resolveCheck(rng: RandomSource, req: CheckRequest): CheckResult {
  const mode = req.mode ?? 'normal';
  const stepNo = req.stepNo ?? 0;
  const attemptNo = req.attemptNo ?? 0;
  if (!Number.isInteger(req.tick) || req.tick < 0) throw new Error(`bad tick: ${req.tick}`);
  if (!Number.isInteger(req.dc)) throw new Error(`DC must be integer: ${req.dc}`);
  const d20s = [
    rng.d20('resolve', req.tick, req.actorId, req.actionId, stepNo, attemptNo, 'outcome')
  ];
  if (mode !== 'normal') {
    d20s.push(rng.d20('resolve', req.tick, req.actorId, req.actionId, stepNo, attemptNo + 1, 'outcome'));
  }
  const natural = mode === 'advantage' ? Math.max(...d20s) : mode === 'disadvantage' ? Math.min(...d20s) : d20s[0];
  const attributeMod = attributeModifier(req.attribute);
  const skill = skillBonus(req.skillGrade);
  const statusMod = req.statusMod ?? 0;
  const contextMod = req.contextMod ?? 0;
  const total = natural + attributeMod + skill + statusMod + contextMod;
  const margin = total - req.dc;
  let grade: CheckGrade;
  if (natural === 20) grade = 'critical_success';
  else if (natural === 1) grade = 'critical_failure';
  else if (margin >= 5) grade = 'critical_success';
  else if (margin >= 0) grade = 'success';
  else if (margin >= -5) grade = 'failure';
  else grade = 'critical_failure';
  return {
    breakdown: { d20: natural, attributeMod, skillBonus: skill, statusMod, contextMod },
    total,
    dc: req.dc,
    margin,
    natural,
    d20Used: natural,
    d20s,
    grade,
    mode,
    success: grade === 'success' || grade === 'critical_success',
    critical: grade === 'critical_success' || grade === 'critical_failure'
  };
}
