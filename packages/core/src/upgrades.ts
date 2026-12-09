// Endless-mode run upgrades. Defining them in core keeps the choice pool,
// stack caps and labels testable without canvas or WeChat.
export type RunUpgradeId = 'steps' | 'time' | 'tool' | 'power' | 'shield' | 'hint' | 'bulbStep' | 'noHintPower';

export interface RunUpgradeDef {
  readonly id: RunUpgradeId;
  readonly icon: string;
  readonly titleKey:
    | 'upgradeSteps'
    | 'upgradeTime'
    | 'upgradeTool'
    | 'upgradePower'
    | 'upgradeShield'
    | 'upgradeHint'
    | 'upgradeBulbStep'
    | 'upgradeNoHintPower';
  readonly descKey:
    | 'upgradeStepsDesc'
    | 'upgradeTimeDesc'
    | 'upgradeToolDesc'
    | 'upgradePowerDesc'
    | 'upgradeShieldDesc'
    | 'upgradeHintDesc'
    | 'upgradeBulbStepDesc'
    | 'upgradeNoHintPowerDesc';
}

export const RUN_UPGRADES: readonly RunUpgradeDef[] = [
  { id: 'steps', icon: 'foot', titleKey: 'upgradeSteps', descKey: 'upgradeStepsDesc' },
  { id: 'time', icon: 'clock', titleKey: 'upgradeTime', descKey: 'upgradeTimeDesc' },
  { id: 'power', icon: 'bolt', titleKey: 'upgradePower', descKey: 'upgradePowerDesc' },
  { id: 'shield', icon: 'shield', titleKey: 'upgradeShield', descKey: 'upgradeShieldDesc' },
  { id: 'hint', icon: 'hint', titleKey: 'upgradeHint', descKey: 'upgradeHintDesc' },
  { id: 'bulbStep', icon: 'sun', titleKey: 'upgradeBulbStep', descKey: 'upgradeBulbStepDesc' },
  { id: 'noHintPower', icon: 'battery', titleKey: 'upgradeNoHintPower', descKey: 'upgradeNoHintPowerDesc' },
] as const;

export const RUN_UPGRADE_LIMITS = {
  stepBonus: 12,
  timeBonus: 30,
  powerPct: 60,
  shields: 2,
} as const;

export interface RunUpgradeState {
  stepBonus: number;
  timeBonus: number;
  powerPct: number;
  shields: number;
  bulbStep: boolean;
  noHintPower: boolean;
  picks: RunUpgradeId[];
}

export function createRunUpgradeState(): RunUpgradeState {
  return { stepBonus: 0, timeBonus: 0, powerPct: 0, shields: 0, bulbStep: false, noHintPower: false, picks: [] };
}

/** Pick `count` distinct upgrades, optionally avoiding already-offered ids. */
export function rollRunUpgrades(
  count = 3,
  avoid: readonly RunUpgradeId[] = [],
  rng: () => number = Math.random,
): RunUpgradeId[] {
  const pool = RUN_UPGRADES.map((upgrade) => upgrade.id).filter((id) => !avoid.includes(id));
  const picks: RunUpgradeId[] = [];
  while (picks.length < count && pool.length > 0) {
    const index = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
    picks.push(pool.splice(index, 1)[0]);
  }
  return picks;
}

/** Apply caps for numeric upgrades; tool/hint are handled by the session. */
export function applyRunUpgrade(state: RunUpgradeState, id: RunUpgradeId): RunUpgradeState {
  const next = { ...state, picks: [...state.picks, id] };
  if (id === 'steps') next.stepBonus = Math.min(RUN_UPGRADE_LIMITS.stepBonus, next.stepBonus + 3);
  else if (id === 'time') next.timeBonus = Math.min(RUN_UPGRADE_LIMITS.timeBonus, next.timeBonus + 6);
  else if (id === 'power') next.powerPct = Math.min(RUN_UPGRADE_LIMITS.powerPct, next.powerPct + 15);
  else if (id === 'shield') next.shields = Math.min(RUN_UPGRADE_LIMITS.shields, next.shields + 1);
  else if (id === 'bulbStep') next.bulbStep = true;
  else if (id === 'noHintPower') next.noHintPower = true;
  return next;
}

export function maxedRunUpgrades(state: RunUpgradeState): RunUpgradeId[] {
  const maxed: RunUpgradeId[] = [];
  if (state.bulbStep) maxed.push('bulbStep');
  if (state.noHintPower) maxed.push('noHintPower');
  if (state.stepBonus >= RUN_UPGRADE_LIMITS.stepBonus) maxed.push('steps');
  if (state.timeBonus >= RUN_UPGRADE_LIMITS.timeBonus) maxed.push('time');
  if (state.powerPct >= RUN_UPGRADE_LIMITS.powerPct) maxed.push('power');
  if (state.shields >= RUN_UPGRADE_LIMITS.shields) maxed.push('shield');
  return maxed;
}

export function upgradeDefinition(id: RunUpgradeId): RunUpgradeDef {
  const found = RUN_UPGRADES.find((upgrade) => upgrade.id === id);
  if (!found) throw new Error(`Unknown run upgrade: ${id}`);
  return found;
}
