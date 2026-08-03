import test from 'node:test';
import assert from 'node:assert/strict';
import { applyXpGain, buildMonsterProfile, getBiomeInfo, rollMonsterDrop } from '../gameLogic.js';

test('applyXpGain levels up once and carries overflow experience', () => {
  const player = {
    xp: 9,
    level: 1,
    maxHp: 20,
    dmg: 3,
    hp: 20,
  };

  const result = applyXpGain(player, 12);

  assert.equal(result.leveledUp, true);
  assert.equal(result.level, 2);
  assert.equal(result.xp, 11);
  assert.equal(result.maxHp, 25);
  assert.equal(result.dmg, 4);
  assert.equal(result.hp, 25);
});

test('applyXpGain can level up multiple times when enough experience is earned', () => {
  const player = {
    xp: 0,
    level: 1,
    maxHp: 20,
    dmg: 3,
    hp: 20,
  };

  const result = applyXpGain(player, 35);

  assert.equal(result.leveledUp, true);
  assert.equal(result.level, 3);
  assert.equal(result.xp, 5);
  assert.equal(result.maxHp, 30);
  assert.equal(result.dmg, 5);
  assert.equal(result.hp, 30);
});

test('buildMonsterProfile keeps the early game slime-only and gates tougher tiers behind depth', () => {
  const early = buildMonsterProfile(3, 20, 3, () => 0.1);
  // A high tier roll before depth 20 must still resolve to slime, since
  // early depths (~0-20) need to stay winnable with starting stats.
  const earlyEliteRoll = buildMonsterProfile(10, 20, 3, () => 0.97);
  const midDepth = buildMonsterProfile(25, 40, 6, () => 0.9);
  const deep = buildMonsterProfile(45, 70, 9, () => 0.97);

  assert.equal(early.kind, 'slime');
  assert.equal(early.name, 'Slime');
  assert.equal(early.doubleHitChance, 0);
  assert.equal(earlyEliteRoll.kind, 'slime');
  assert.equal(earlyEliteRoll.name, 'Slime');
  assert.equal(midDepth.kind, 'goblin');
  assert.equal(midDepth.name, 'Goblin');
  assert.equal(midDepth.doubleHitChance, 0);
  assert.equal(deep.kind, 'wraith');
  assert.equal(deep.name, 'Wraith');
  assert.equal(deep.doubleHitChance, 0.25);
});

test('buildMonsterProfile keeps depth <= 20 unaffected by the player\'s own stats', () => {
  const weakPlayer = buildMonsterProfile(10, 20, 3, () => 0.1);
  const strongPlayer = buildMonsterProfile(10, 500, 100, () => 0.1);

  assert.equal(weakPlayer.hp, strongPlayer.hp);
  assert.equal(weakPlayer.dmg, strongPlayer.dmg);
});

test('buildMonsterProfile can surface a basilisk boss at high depth', () => {
  const boss = buildMonsterProfile(60, 70, 9, () => 0.99);

  assert.equal(boss.kind, 'basilisk');
  assert.equal(boss.boss, true);
});

test('buildMonsterProfile scales monster power with the player\'s current stats past depth 20', () => {
  const weakPlayer = buildMonsterProfile(150, 30, 5, () => 0.1);
  const strongPlayer = buildMonsterProfile(150, 200, 20, () => 0.1);

  assert.ok(strongPlayer.hp > weakPlayer.hp);
  assert.ok(strongPlayer.dmg > weakPlayer.dmg);
});

test('rollMonsterDrop returns null when the roll misses the drop chance', () => {
  const monster = { dmg: 5, maxHp: 20 };
  assert.equal(rollMonsterDrop(monster, () => 0.9), null);
});

test('rollMonsterDrop scales item value with the dropping monster\'s own power', () => {
  const weakMonster = { dmg: 2, maxHp: 8 };
  const strongMonster = { dmg: 10, maxHp: 60 };

  const weakDrop = rollMonsterDrop(weakMonster, () => 0.05);
  const strongDrop = rollMonsterDrop(strongMonster, () => 0.05);

  assert.ok(weakDrop && strongDrop);
  assert.equal(weakDrop.slot, strongDrop.slot);
  assert.ok(strongDrop.value > weakDrop.value);
});

test('rollMonsterDrop always returns a valid slot with a positive value', () => {
  for (let i = 0; i < 20; i += 1) {
    const roll = i / 20;
    const drop = rollMonsterDrop({ dmg: 4, maxHp: 15 }, () => roll);
    if (drop) {
      assert.ok(['sword', 'shield', 'armor'].includes(drop.slot));
      assert.ok(drop.value > 0);
    }
  }
});
