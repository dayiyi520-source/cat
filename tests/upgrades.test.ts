import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RUN_UPGRADE_LIMITS, applyRunUpgrade, createRunUpgradeState, rollRunUpgrades,
} from '../packages/core/src/upgrades';
import { ECONOMY_COSTS } from '../packages/core/src/economy';

test('endless upgrade roll offers three distinct choices and can avoid ids', () => {
  const roll = rollRunUpgrades(3, [], () => 0.1);
  assert.equal(roll.length, 3);
  assert.equal(new Set(roll).size, 3);

  const avoided = rollRunUpgrades(3, roll, () => 0.3);
  assert.equal(avoided.some((id) => roll.includes(id)), false);
});

test('endless numeric upgrades respect their run caps', () => {
  let state = createRunUpgradeState();
  for (let i = 0; i < 20; i++) state = applyRunUpgrade(state, 'steps');
  assert.equal(state.stepBonus, RUN_UPGRADE_LIMITS.stepBonus);

  for (let i = 0; i < 20; i++) state = applyRunUpgrade(state, 'time');
  assert.equal(state.timeBonus, RUN_UPGRADE_LIMITS.timeBonus);

  for (let i = 0; i < 20; i++) state = applyRunUpgrade(state, 'power');
  assert.equal(state.powerPct, RUN_UPGRADE_LIMITS.powerPct);

  for (let i = 0; i < 20; i++) state = applyRunUpgrade(state, 'shield');
  assert.equal(state.shields, RUN_UPGRADE_LIMITS.shields);
  assert.equal(state.picks.length, 80);
});

test('tool prices are rebalanced against early stage income', () => {
  assert.equal(ECONOMY_COSTS.tools.drill, 80);
  assert.equal(ECONOMY_COSTS.tools.patch, 80);
  assert.equal(ECONOMY_COSTS.tools.wrench, 100);
});
