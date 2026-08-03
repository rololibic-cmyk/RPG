export function applyXpGain(player, xpGain) {
  let xp = player.xp + xpGain;
  let level = player.level;
  let maxHp = player.maxHp;
  let dmg = player.dmg;
  let hp = player.hp;
  let leveledUp = false;

  while (xp >= level * 10) {
    xp -= level * 10;
    level += 1;
    maxHp += 5;
    dmg += 1;
    hp = maxHp;
    leveledUp = true;
  }

  return {
    xp,
    level,
    maxHp,
    dmg,
    hp,
    leveledUp,
  };
}

export const EQUIP_SLOTS = ['sword', 'shield', 'armor'];
export const EQUIP_DROP_CHANCE = 0.25;

// Rolls a possible equipment drop off a defeated monster. Item power is
// derived straight from that monster's own (already depth/tier-scaled) hp
// and dmg, so tougher monsters naturally hand out stronger gear without a
// separate tier table to keep in sync with gameLogic's monster curve.
export function rollMonsterDrop(monster, random = Math.random) {
  if (random() >= EQUIP_DROP_CHANCE) return null;

  const slot = EQUIP_SLOTS[Math.floor(random() * EQUIP_SLOTS.length)];
  if (slot === 'sword') {
    return { slot, value: Math.max(1, Math.round(monster.dmg * 0.8 + random() * 2)) };
  }
  return { slot, value: Math.max(2, Math.round(monster.maxHp * 0.35 + random() * 3)) };
}

export function getBiomeInfo(depth) {
  if (depth >= 40) {
    return { name: 'Catacombs', accent: '#91a8c3', hue: 'cold' };
  }
  if (depth >= 20) {
    return { name: 'Ruins', accent: '#9aa08d', hue: 'ash' };
  }
  if (depth >= 10) {
    return { name: 'Mire', accent: '#7e995d', hue: 'swamp' };
  }
  return { name: 'Garden', accent: '#8bab5c', hue: 'lush' };
}

// Depth-scaling coefficients below (and the depth>20 floor bumps further
// down) were trimmed ~20% from their original values after the "item" and
// "shrine" random bonus encounters were removed from game.js - those used
// to hand out a steady trickle of free +hp/+dmg on top of leveling and
// equipment, so the curve here was tuned assuming that extra cushion
// existed. The relShare terms just below are left untouched since they
// scale off the player's own actual current stats (playerMaxHp/playerDmg),
// so they already self-correct for the smaller stat pool a run without
// those bonuses now produces - only the flat, player-stat-independent part
// of the curve needed a manual re-derive.
export function buildMonsterProfile(depth, playerMaxHp = 20, playerDmg = 3, random = Math.random) {
  const rampDepth = Math.max(0, depth - 20);
  const tierRoll = random();
  const isBossWave = depth >= 20 && random() > 0.9;

  let hp = 5 + depth * 0.1 + rampDepth * 0.4;
  let dmg = 1 + depth * 0.015 + rampDepth * 0.1;

  const relShare = Math.min(0.35, rampDepth / 300);
  hp += relShare * playerMaxHp * 0.45;
  dmg += relShare * playerDmg * 0.35;

  let kind = 'slime';
  let name = 'Slime';
  let doubleHitChance = 0;
  let boss = false;

  if (depth >= 60 && isBossWave) {
    kind = 'basilisk';
    name = 'Basilisk';
    boss = true;
    hp += 18 + Math.max(0, playerMaxHp * 0.15);
    dmg += 3 + Math.max(0, playerDmg * 0.1);
    doubleHitChance = 0.25;
  } else if (depth >= 40 && tierRoll >= 0.92) {
    kind = 'wraith';
    name = 'Wraith';
    hp += 8;
    dmg += 1;
    doubleHitChance = 0.25;
  } else if (depth >= 20 && tierRoll >= 0.75) {
    kind = 'goblin';
    name = 'Goblin';
    hp += 2;
    dmg += 2;
  }

  if (depth > 20) {
    hp += Math.max(0, Math.floor((depth - 20) / 12));
    dmg += Math.max(0, Math.floor((depth - 20) / 18));
  }

  const jitter = 0.8 + random() * 0.25;
  hp = Math.max(3, Math.round(hp * jitter));
  dmg = Math.max(1, Math.round(dmg * jitter));

  return {
    kind,
    name,
    hp,
    maxHp: hp,
    dmg,
    doubleHitChance,
    boss,
  };
}
