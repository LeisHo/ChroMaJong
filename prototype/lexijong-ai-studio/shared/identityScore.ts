/**
 * Adds the identity bonus to a finished win score as its own lines (shared/identity.ts has the rules).
 * The base score is never changed: with the system off, or no bonus earned, the very same object comes back.
 */
import { identityBonus, type IdentitySettings, type IdentityState } from './identity.ts';
import { applyMauvePointCap, type MauveHandScore } from './mauveScoring.ts';
import type { MauveRuleConfig, MauveTile } from './mauveTypes.ts';

export function withIdentityBonus(
  score: MauveHandScore,
  st: IdentityState | undefined,
  winnerIndex: number,
  sets: Array<{ tiles: Array<Pick<MauveTile, 'key'>> }>,
  S: IdentitySettings,
  ctx: { dealt?: boolean; jackpot?: boolean; ruleConfig?: Partial<MauveRuleConfig> }
): MauveHandScore {
  if (!S.enabled || !st || winnerIndex < 0 || ctx.jackpot || (ctx.dealt && !S.bonusOnDealt)) return score;
  const b = identityBonus(st, winnerIndex, sets, S);
  if (b.total === 0 && b.lines.length === 0) return score;
  const next: MauveHandScore = { ...score, handBonuses: [...score.handBonuses, ...b.lines], total: score.total + b.total };
  return S.bonusCap ? applyMauvePointCap(next, ctx.ruleConfig, false) : next;
}
