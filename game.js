import { applyXpGain, buildMonsterProfile, getBiomeInfo, rollMonsterDrop, EQUIP_SLOTS } from './gameLogic.js';

(() => {
  // Remaining procedural accents (resurrection stone, skull rise) - the
  // hero/goblin/wraith/fountain art that used to share this palette is
  // now loaded from public/assets/upgrade instead.
  const GREEN_DARK = '#2e6b34';
  const GREEN_LIGHT = '#7fbf55';
  const ACCENT = '#e7c96b';
  const RESURRECTION_GLOW = '#c98bff';
  const RESURRECTION_GLOW_CORE = '#f2e2ff';
  const RESURRECTION_STONE_DARK = '#5b2f8f';

  // Combat screen palette - silver/light-gray arena so monster/boss art
  // (much of it dark-toned) reads clearly, instead of the old near-black
  // background it used to blend into. All text drawn over it below is a
  // dark tone for contrast, the inverse of every other dark-background
  // screen in this file.
  const COMBAT_BG_TOP = '#e7eaee';
  const COMBAT_BG_BOTTOM = '#aab1ba';
  const COMBAT_TEXT_DARK = '#20242b';
  const COMBAT_NAME_COLOR = '#6b4a12';
  const COMBAT_BOSS_LABEL = '#7a1f0c';

  // Per-biome accent/fallback colors. Each biome now renders from real art
  // (public/assets/levels/*.png) via ASSET_DEFS below, so these only feed
  // BIOME_DEFS' own floorFallback/wallFrame/accent (solid-color fill shown
  // before a sprite loads, and the UI accent) - no procedural sprite-shape
  // functions remain for dungeon/cave/hell/heaven.
  const DUNGEON_STONE = '#4b4b54';
  const DUNGEON_STONE_ALT = '#45454f';
  const DUNGEON_WALL_BRICK = '#232329';
  const DUNGEON_WALL_BRICK_HI = '#34343c';

  const CAVE_FLOOR = '#4a3d30';
  const CAVE_FLOOR_ALT = '#40342a';
  const CAVE_WALL_ROCK = '#241e17';
  const CAVE_WALL_ROCK_HI = '#3a2f22';
  const CAVE_ACCENT = '#5fd3c4';

  const HELL_FLOOR = '#3d0f08';
  const HELL_FLOOR_ALT = '#4a1608';
  const HELL_EMBER = '#ff8c3c';

  const HEAVEN_FLOOR = '#f3ecd9';
  const HEAVEN_FLOOR_ALT = '#e9dfc2';
  const HEAVEN_GOLD = '#e8c15a';

  const TILE = 32;
  const FOG_COLS = 15;
  const FOG_ROWS = 15;
  const DX_MIN = -Math.floor(FOG_COLS / 2); // -7
  const DX_MAX = DX_MIN + FOG_COLS - 1; // 7
  const DY_MIN = -Math.floor(FOG_ROWS / 2); // -7
  const DY_MAX = DY_MIN + FOG_ROWS - 1; // 7
  const PLAYER_COL = -DX_MIN; // column of the player's own tile on screen
  const PLAYER_ROW = -DY_MIN;

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');
  const CANVAS_SIZE = canvas.width; // resized by CSS to fit the window
  const OFFSET = (CANVAS_SIZE - FOG_COLS * TILE) / 2; // 0
  ctx.imageSmoothingEnabled = false; // keep sprite upscaling crisp/pixelated

  let animationTime = 0;
  const particles = Array.from({ length: 16 }, () => ({
    x: Math.random() * CANVAS_SIZE,
    y: Math.random() * CANVAS_SIZE,
    size: 1 + Math.random() * 1.3,
    drift: 0.1 + Math.random() * 0.25,
    alpha: 0.08 + Math.random() * 0.16,
  }));

  function getLightPulse() {
    return 0.75 + 0.15 * Math.sin(animationTime * 0.0025);
  }

  // Visual biome: a simple depth threshold ladder that swaps ground/wall/
  // decor rendering between five tilesets as the player goes deeper.
  // Independent of gameLogic's difficulty-tier biome names (Garden/Mire/
  // Ruins/Catacombs) - this only controls what gets drawn, never gameplay
  // (monster scaling still comes from gameLogic's own depth-based curve).
  // There's no "level 6" biome, so past Heaven (the last rung) the ladder
  // loops back to Garden and cycles forever - only the visuals repeat;
  // depth itself never wraps, so difficulty keeps climbing every cycle.
  const VISUAL_BIOME_ORDER = ['garden', 'dungeon', 'cave', 'hell', 'heaven'];
  const BOSS_INTERVAL = 50; // depth spacing between biome thresholds / boss checkpoints
  const CYCLE_DEPTH = VISUAL_BIOME_ORDER.length * BOSS_INTERVAL; // 250 - one full biome loop

  function getVisualBiome(d) {
    const cycleDepth = d % CYCLE_DEPTH;
    let current = VISUAL_BIOME_ORDER[0];
    for (const biomeKey of VISUAL_BIOME_ORDER) {
      if (cycleDepth >= BIOME_DEFS[biomeKey].minDepth) current = biomeKey;
    }
    return current;
  }

  function getBiomeDef() {
    return BIOME_DEFS[getVisualBiome(depth)];
  }

  function getBiomeTint() {
    return getBiomeDef().tint;
  }

  function getTopDownTileRect(dx, dy) {
    // Rounded defensively so every tile rect - and everything derived from
    // it (floor/wall draw origins, drawTileSprite centering) - starts from
    // a whole pixel; a fractional origin here would show up as a soft
    // half-pixel seam once drawn, same as the drawTileSprite fix above.
    const x = Math.round(CANVAS_SIZE / 2 + dx * TILE - TILE / 2);
    const y = Math.round(CANVAS_SIZE / 2 + dy * TILE - TILE / 2);
    return { x, y, w: TILE, h: TILE };
  }

  // ---------- tile sprite assets ----------
  // Each entry names its own source file from the new asset pack plus the
  // exact pixel rect within that file - no shared mega-sheet, no guessed
  // coordinates. Colors are used exactly as authored (no recoloring).
  // Upgrade pack crop rects below were derived by scanning each source PNG
  // for its actual opaque/non-transparent content box and excluding stray
  // bleed slivers from neighboring cells in the source contact sheet (e.g.
  // tree.png has an unrelated strip at x:0-14; chest.png has a 3px sliver
  // at its far right edge) - not guessed or eyeballed from the thumbnail.
  const ASSET_DEFS = {
    // garden
    floor0: { src: 'public/assets/upgrade/grass_floor.png', sx: 54, sy: 37, sw: 175, sh: 175 },
    wall: { src: 'public/assets/upgrade/stone_wall.png', sx: 34, sy: 37, sw: 183, sh: 183 },
    tree: { src: 'public/assets/upgrade/tree.png', sx: 33, sy: 21, sw: 202, sh: 212 },
    building: { src: 'public/assets/objects/objects.png', sx: 80, sy: 0, sw: 16, sh: 16 }, // storage crate - no replacement provided
    decoBush: { src: 'public/assets/objects/objects.png', sx: 96, sy: 112, sw: 32, sh: 32 },
    decoStump: { src: 'public/assets/objects/objects.png', sx: 160, sy: 112, sw: 32, sh: 32 },
    decoRock: { src: 'public/assets/objects/rock_in_water_01.png', sx: 0, sy: 0, sw: 16, sh: 16 },
    decoRock2: { src: 'public/assets/objects/rock_in_water_03.png', sx: 0, sy: 0, sw: 16, sh: 16 },
    chest: { src: 'public/assets/upgrade/chest.png', sx: 32, sy: 89, sw: 140, sh: 129 },
    fountain: { src: 'public/assets/upgrade/fountain.png', sx: 0, sy: 61, sw: 188, sh: 188 },

    // characters
    heroPlayer: { src: 'public/assets/upgrade/hero_player.png', sx: 84, sy: 32, sw: 150, sh: 224 },

    // monster tiers - crop rects derived the same way as the level packs
    // above: scanning each source PNG's connected-component blobs and
    // keeping only the ones that make up the intended character (slime's
    // main body plus its small floating water-droplet decoration), while
    // excluding stray neighbor-sheet bleed (a cut-off dark shape to the
    // right of slime's canvas; a whole separate creature bleeding in on
    // wraith's right edge) that isn't part of that monster's own art.
    slime: { src: 'public/assets/monsterupgrade/slime.png', sx: 6, sy: 6, sw: 177, sh: 201 },
    goblin: { src: 'public/assets/monsterupgrade/goblin.png', sx: 6, sy: 6, sw: 247, sh: 277 },
    wraith: { src: 'public/assets/monsterupgrade/wraith.png', sx: 6, sy: 6, sw: 230, sh: 447 },
    basilisk: { src: 'public/assets/monsterupgrade/basilisk.png', sx: 6, sy: 6, sw: 300, sh: 411 },

    // dungeon - floor/wall crop rects below were re-derived by scanning
    // each PNG's actual opaque-and-non-white content (a column/row white-
    // fraction profile, flagging any run where >90% of pixels are near-
    // white as a margin band). The original rects here blindly reused the
    // upgrade pack's dungeon_floor/dungeon_wall offsets without checking
    // this new file's own margins, and actually landed inside a solid
    // white bleed band on dungeon_floor (cols 0-34) and dungeon_wall
    // (cols 7-29) - since TILE_FILL_KEYS below deliberately skips the
    // white-fringe strip for these floor/wall keys (they're meant to be
    // full-bleed opaque textures with nothing to strip), that band
    // rendered as literal opaque white rectangles baked into the tile
    // art, then got rotated to a different edge per-tile by
    // pickFloorOrientation - which is what was actually causing the
    // "seam" lines between tiles, not a coordinate-rounding gap. hell_*
    // and heaven_* below had the same kind of margin band and needed the
    // same re-derivation; cave_* and the garden upgrade-pack files were
    // already clean. torch/rubble crop rects were unaffected (already
    // scanned this way originally) and are unchanged.
    dungeonFloor0: { src: 'public/assets/levels/dungeon_floor.png', sx: 40, sy: 30, sw: 185, sh: 185 },
    dungeonWall: { src: 'public/assets/levels/dungeon_wall.png', sx: 35, sy: 28, sw: 183, sh: 183 },
    dungeonTorchProp: { src: 'public/assets/levels/dungeon_torch.png', sx: 103, sy: 37, sw: 49, sh: 161 },
    dungeonRubbleDecor: { src: 'public/assets/levels/dungeon_rubble.png', sx: 24, sy: 52, sw: 183, sh: 151 },

    // cave
    caveFloor0: { src: 'public/assets/levels/cave_floor.png', sx: 58, sy: 14, sw: 173, sh: 173 },
    caveWall: { src: 'public/assets/levels/cave_wall.png', sx: 47, sy: 9, sw: 183, sh: 183 },
    caveStalagmiteProp: { src: 'public/assets/levels/cave_stalagmite.png', sx: 76, sy: 19, sw: 101, sh: 148 },
    caveCrystalDecor: { src: 'public/assets/levels/cave_crystal.png', sx: 49, sy: 13, sw: 138, sh: 171 },

    // hell - see the dungeon comment above; hell_floor/hell_wall had the
    // same white-margin bug (cols 0-34 / cols 7-29).
    hellFloor0: { src: 'public/assets/levels/hell_floor.png', sx: 40, sy: 5, sw: 180, sh: 180 },
    hellWall: { src: 'public/assets/levels/hell_wall.png', sx: 35, sy: 5, sw: 180, sh: 180 },
    hellBrazierProp: { src: 'public/assets/levels/hell_brazier.png', sx: 55, sy: 2, sw: 130, sh: 170 },
    hellLavapoolDecor: { src: 'public/assets/levels/hell_lavapool.png', sx: 32, sy: 9, sw: 189, sh: 154 },

    // heaven - same bug, though harder to spot by eye here since the
    // biome's own art is legitimately near-white marble; the fix was
    // distinguishing a >90%-white margin *band* (bug) from ordinary
    // scattered bright highlights (real art, left alone).
    heavenFloor0: { src: 'public/assets/levels/heaven_floor.png', sx: 10, sy: 8, sw: 185, sh: 185 },
    heavenWall: { src: 'public/assets/levels/heaven_wall.png', sx: 8, sy: 10, sw: 183, sh: 183 },
    heavenLightpillarProp: { src: 'public/assets/levels/heaven_lightpillar.png', sx: 41, sy: 2, sw: 136, sh: 190 },
    heavenFlowerDecor: { src: 'public/assets/levels/heaven_flower.png', sx: 20, sy: 32, sw: 160, sh: 160 },

    // bonus portal - a standalone rare map object, independent of
    // level/biome (see PORTAL_CHANCE in getTile()). Crop excludes a tiny
    // few-pixel stray sliver at the source canvas's right edge.
    portal: { src: 'public/assets/bonus/portal.png', sx: 6, sy: 6, sw: 611, sh: 628 },
  };

  // Boss portraits - loaded as full images (no crop rect, unlike ASSET_DEFS
  // above) since these are single-subject art with no surrounding contact
  // sheet to slice out of; drawImage accepts an HTMLImageElement directly,
  // same as it accepts the extracted canvases below.
  const BOSS_ASSET_DEFS = {
    bossGarden: 'public/assets/boss/boss_garden.png',
    bossDungeon: 'public/assets/boss/boss_dungeon.png',
    bossCave: 'public/assets/boss/boss_cave.png',
    bossHell: 'public/assets/boss/boss_hell.png',
    bossHeaven: 'public/assets/boss/boss_heaven.png',
    portalBoss: 'public/assets/bonus/portal_boss.png',
  };

  const preparedSprites = {};
  const loadedImages = new Map(); // src -> HTMLImageElement, so shared files load once

  function loadImage(src) {
    if (loadedImages.has(src)) return loadedImages.get(src);
    const promise = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load ${src}`));
      img.src = src;
    });
    loadedImages.set(src, promise);
    return promise;
  }

  function extractSprite(image, sx, sy, sw, sh) {
    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    c.getContext('2d').drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
    return c;
  }

  // Source PNGs for character/prop/decor art occasionally carry leftover
  // semi-transparent near-white pixels along their cutout edges (anti-
  // aliasing baked in against a white/light editor background), which
  // shows up as a faint halo once drawn over this game's dark tiles. Force
  // any near-white pixel fully transparent, then erode one further ring of
  // pixels around each one just cleared, since those still carry a diluted
  // white tint from blending against the (now-removed) fringe.
  const WHITE_FRINGE_RGB_THRESHOLD = 235;

  function stripWhiteFringe(canvas) {
    const w = canvas.width;
    const h = canvas.height;
    if (w === 0 || h === 0) return canvas;
    const g = canvas.getContext('2d');
    const imageData = g.getImageData(0, 0, w, h);
    const data = imageData.data;
    const pixelCount = w * h;
    const cleared = new Uint8Array(pixelCount);
    for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
      if (
        data[i] > WHITE_FRINGE_RGB_THRESHOLD &&
        data[i + 1] > WHITE_FRINGE_RGB_THRESHOLD &&
        data[i + 2] > WHITE_FRINGE_RGB_THRESHOLD
      ) {
        data[i + 3] = 0;
        cleared[p] = 1;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (cleared[p]) continue;
        const neighborCleared =
          (x > 0 && cleared[p - 1]) ||
          (x < w - 1 && cleared[p + 1]) ||
          (y > 0 && cleared[p - w]) ||
          (y < h - 1 && cleared[p + w]);
        if (neighborCleared) data[p * 4 + 3] = 0;
      }
    }
    g.putImageData(imageData, 0, 0);
    return canvas;
  }

  // Full-bleed floor/wall tile textures are solid rectangles by design (no
  // cutout edges, no transparency to begin with) - they're excluded from
  // the fringe strip above since it could only ever punch unwanted holes
  // in their bright highlights (e.g. Heaven's white/gold marble) with no
  // halo to actually fix.
  const TILE_FILL_KEYS = new Set([
    'floor0',
    'wall',
    'dungeonFloor0',
    'dungeonWall',
    'caveFloor0',
    'caveWall',
    'hellFloor0',
    'hellWall',
    'heavenFloor0',
    'heavenWall',
  ]);

  async function loadTileAssets() {
    const entries = Object.entries(ASSET_DEFS);
    const images = await Promise.all(entries.map(([, def]) => loadImage(def.src)));
    entries.forEach(([key, def], i) => {
      const sprite = extractSprite(images[i], def.sx, def.sy, def.sw, def.sh);
      preparedSprites[key] = TILE_FILL_KEYS.has(key) ? sprite : stripWhiteFringe(sprite);
    });

    const bossEntries = Object.entries(BOSS_ASSET_DEFS);
    const bossImages = await Promise.all(bossEntries.map(([, src]) => loadImage(src)));
    bossEntries.forEach(([key], i) => {
      const img = bossImages[i];
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      preparedSprites[key] = stripWhiteFringe(c);
    });
  }

  const WALL_CHANCE = 0.3;
  const TREE_SHARE_OF_BLOCKING = 0.35; // of blocking tiles, how many are trees
  const BUILDING_SHARE_OF_BLOCKING = 0.15; // of blocking tiles, how many are buildings

  // Trees cluster into little copses instead of standing uniformly alone:
  // a sparse set of "seed" coordinates nudges nearby blocking tiles to
  // resolve as trees too, without changing the overall blocking density.
  const TREE_CLUSTER_SEED_CHANCE = 0.05;
  const TREE_CLUSTER_BIAS = 0.4;
  const CLUSTER_NEIGHBOR_OFFSETS = [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  function isTreeClusterSeed(x, y) {
    return seededRandom(x * 92821 + 15, y * 92821 - 15) < TREE_CLUSTER_SEED_CHANCE;
  }

  function nearTreeClusterSeed(x, y) {
    return CLUSTER_NEIGHBOR_OFFSETS.some(([dx, dy]) => isTreeClusterSeed(x + dx, y + dy));
  }

  // Small non-blocking decorative props (flowers/bush/rock) scattered at low
  // frequency on plain floor tiles - purely visual, never affects collision.
  const DECORATION_CHANCE = 0.14;
  // A tile's decoration *slot* is picked once, deterministically, from
  // world coordinates, then reinterpreted per the current visual biome's
  // own decorKeys at draw time - the prop changes look with depth without
  // the underlying tile data changing. Each biome's decorKeys array can be
  // any length independently (pickDecorationSlot's index wraps via modulo).
  const DECORATION_KEYS = ['decoBush', 'decoStump', 'decoRock', 'decoRock2'];
  const DUNGEON_DECORATION_KEYS = ['dungeonRubbleDecor'];

  function pickDecorationSlot(x, y) {
    const roll = seededRandom(x * 23 + 9, y * 23 - 9);
    if (roll >= DECORATION_CHANCE) return -1;
    const pick = seededRandom(x * 29 - 7, y * 29 + 7);
    return Math.min(DECORATION_KEYS.length - 1, Math.floor(pick * DECORATION_KEYS.length));
  }

  // Deterministic per-tile orientation for floor art, so the same handful
  // of source textures don't read as an obviously repeated stamp when
  // placed side by side. Keyed on world coordinates (not screen position)
  // so a tile's look doesn't change as the camera scrolls past it.
  function pickFloorOrientation(x, y) {
    const rotation = Math.floor(seededRandom(x * 37 + 19, y * 37 - 19) * 4) * 90;
    const flip = seededRandom(x * 31 - 3, y * 31 + 3) < 0.5;
    return { rotation, flip };
  }

  const ENCOUNTER_CHANCE = 0.2; // chance a newly-visited tile triggers any encounter
  // The old 'item' and 'shrine' types (random +hp/+dmg popups, unrelated to
  // real equipment drops) were removed outright - their combined 0.25
  // weight was folded back into the remaining three, proportional to their
  // original share, plus a thin 0.02 slice for the resurrection stone.
  // resurrectionStone's real per-tile odds are ENCOUNTER_CHANCE * 0.02 =
  // 0.004 (0.4%), comfortably under the "very rare, <=1%" target.
  const ENCOUNTER_TYPES = [
    { type: 'monster', weight: 0.65 },
    { type: 'fountain', weight: 0.2 },
    { type: 'chest', weight: 0.13 },
    { type: 'resurrectionStone', weight: 0.02 },
  ];
  const FLEE_SUCCESS_CHANCE = 0.5;

  // Boss fights are a war of attrition, not a gamble: high hp, but every
  // hit is capped as a share of the player's current total max hp so a
  // boss can never one/two-shot them regardless of depth.
  const BOSS_DMG_CAP_RATIO = 0.15;
  // A hard per-hit cap of 15% of maxHp means a player can survive roughly
  // 1/0.15 ~= 6-7 total hits taken no matter how much HP/shield/armor they
  // stack (the cap scales right along with maxHp, so more HP never buys
  // more survivable hits - only sword dmg shortens the fight). So boss hp
  // is sized off the player's own dmg output (hits-to-kill), not their
  // maxHp, aiming to finish comfortably inside that ~6-7 hit budget.
  const BOSS_TARGET_HITS = 4;
  const BOSS_HP_MAXHP_PAD = 0.15; // small extra toughness so it isn't purely dmg x hits
  const BOSS_HP_DEPTH_PAD = 0.05; // mild extra toughness at deeper checkpoints
  const BOSS_BONUS_XP_BASE = 30;
  const BOSS_BONUS_XP_PER_DEPTH = 1.5;
  const BOSS_BONUS_XP_PER_LEVEL = 5;

  // Bad-luck safety net: guarantee a bonus (not a fight) shows up early,
  // and let HP trickle back slowly while exploring between fights.
  const GUARANTEED_BONUS_DEPTH = 6;
  const REGEN_INTERVAL = 15; // steps between passive +1 HP ticks

  // ---------- UI elements ----------
  const hpBarFill = document.getElementById('hp-bar-fill');
  const hpText = document.getElementById('hp-text');
  const lvlText = document.getElementById('lvl-text');
  const dmgText = document.getElementById('dmg-text');
  const xpText = document.getElementById('xp-text');
  const depthText = document.getElementById('depth-text');
  const bestDepthText = document.getElementById('best-depth-text');
  const biomeText = document.getElementById('biome-text');
  const stoneText = document.getElementById('stone-text');

  const combatButtons = document.getElementById('combat-buttons');
  const attackBtn = document.getElementById('attack-btn');
  const fleeBtn = document.getElementById('flee-btn');

  const dpad = document.getElementById('dpad');
  const dpadUpBtn = document.getElementById('dpad-up');
  const dpadDownBtn = document.getElementById('dpad-down');
  const dpadLeftBtn = document.getElementById('dpad-left');
  const dpadRightBtn = document.getElementById('dpad-right');

  const popupEl = document.getElementById('popup');

  const startOverlay = document.getElementById('start-overlay');
  const startBtn = document.getElementById('start-btn');
  const muteBtn = document.getElementById('mute-btn');
  const gameoverOverlay = document.getElementById('gameover-overlay');
  const gameoverDepth = document.getElementById('gameover-depth');
  const restartBtn = document.getElementById('restart-btn');
  const reviveOverlay = document.getElementById('revive-overlay');
  const reviveYesBtn = document.getElementById('revive-yes-btn');
  const reviveNoBtn = document.getElementById('revive-no-btn');

  const equipBtn = document.getElementById('equip-btn');
  const equipOverlay = document.getElementById('equip-overlay');
  const equipCloseBtn = document.getElementById('equip-close-btn');
  const equipSlotEls = Object.fromEntries(
    EQUIP_SLOTS.map((slot) => [slot, document.querySelector(`.equip-slot[data-slot="${slot}"] .equip-slot-stat`)])
  );

  // ---------- world state ----------

  // tile map: "x,y" -> { blocking, kind: 'floor'|'wall'|'tree'|'building', variant? }
  const tiles = new Map();
  const visited = new Set();

  function key(x, y) {
    return x + ',' + y;
  }

  // Deterministic pseudo-random value in [0,1) for a given tile coordinate.
  function seededRandom(x, y) {
    let n = (x * 374761393 + y * 668265263) | 0;
    n = (n ^ (n >> 13)) * 1274126177;
    n = n ^ (n >> 16);
    return ((n >>> 0) % 1000) / 1000;
  }

  function makeFloorTile(variant, x, y) {
    return { blocking: false, kind: 'floor', variant: variant || 0, decorationSlot: pickDecorationSlot(x, y) };
  }

  // Bonus portal - a standalone rare map object independent of level/biome
  // (unlike everything else in this file, it isn't reinterpreted per the
  // current visual biome). Rolled inside the non-wall branch below, so its
  // real odds are WALL_CHANCE-complement * PORTAL_CHANCE = 0.7 * PORTAL_CHANCE
  // of any newly *generated* tile. Never blocking, so walking onto one is
  // always possible - the move handler checks tile.kind === 'portal' and
  // fires the encounter directly (no ENCOUNTER_CHANCE roll needed - the
  // rarity is already baked into how few tiles ever generate as one).
  //
  // Tuned by simulation, not just the raw per-generated-tile odds: render()
  // calls getTile() for the player's whole FOG_COLS x FOG_ROWS (15x15)
  // viewport every frame, not just the tile stepped on, so a portal can
  // become visible (and worth detouring for, since it's a glowing map
  // object rather than a hidden trigger) well before the player ever walks
  // onto it. A directional random-walk simulation tracking "steps taken
  // before a portal first enters the visible viewport" (the realistic
  // proxy for how often a run-trivializing detour becomes available) put
  // the old PORTAL_CHANCE=0.02 at ~1 every 27 steps - meaningfully under
  // the requested 40-60 floor. 0.014 landed the same simulation at ~1
  // every 55 steps, comfortably inside that range.
  const PORTAL_CHANCE = 0.014;

  function makePortalTile() {
    return { blocking: false, kind: 'portal' };
  }

  function getTile(x, y) {
    const k = key(x, y);
    let tile = tiles.get(k);
    if (tile === undefined) {
      if (x === 0 && y === 0) {
        tile = makeFloorTile(0, x, y);
      } else {
        const r = seededRandom(x, y);
        if (r < WALL_CHANCE) {
          // Independent-ish sub-roll (different coordinate offset feeding
          // the same hash) decides which blocking tile this is. Tiles near
          // a tree-cluster seed are biased toward "tree" so trees tend to
          // show up in small copses instead of always standing alone.
          const subR = seededRandom(x * 7 + 3, y * 7 - 3);
          const treeShare = TREE_SHARE_OF_BLOCKING + (nearTreeClusterSeed(x, y) ? TREE_CLUSTER_BIAS : 0);
          if (subR < treeShare) {
            const treeVariant = seededRandom(x * 17 + 2, y * 17 - 2) < 0.5 ? 0 : 1;
            tile = { blocking: true, kind: 'tree', treeVariant };
          } else if (subR < treeShare + BUILDING_SHARE_OF_BLOCKING) {
            tile = { blocking: true, kind: 'building' };
          } else {
            tile = { blocking: true, kind: 'wall' };
          }
        } else {
          const portalR = seededRandom(x * 41 + 11, y * 41 - 11);
          if (portalR < PORTAL_CHANCE) {
            tile = makePortalTile();
          } else {
            const variantR = seededRandom(x * 13 - 5, y * 13 + 5);
            tile = makeFloorTile(Math.floor(variantR * 3), x, y);
          }
        }
      }
      tiles.set(k, tile);
    }
    return tile;
  }

  // Guarantee the player standing at (x,y) always has at least one open
  // neighboring tile, so they can never be fully boxed in.
  const DIRECTIONS = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];

  function ensureNotBoxedIn(x, y) {
    const neighbors = DIRECTIONS.map(([dx, dy]) => ({
      k: key(x + dx, y + dy),
      tile: getTile(x + dx, y + dy),
    }));

    const hasOpening = neighbors.some((n) => !n.tile.blocking);
    if (!hasOpening) {
      const [ndx, ndy] = DIRECTIONS[0];
      tiles.set(neighbors[0].k, makeFloorTile(0, x + ndx, y + ndy));
    }
  }

  // ---------- player / run state ----------

  const player = {
    x: 0,
    y: 0,
    hp: 20,
    maxHp: 20,
    dmg: 3,
    xp: 0,
    level: 1,
    equipment: { sword: null, shield: null, armor: null },
    hasResurrectionStone: false,
  };

  // ---------- equipment ----------

  const EQUIP_ICONS = {
    sword: 'public/assets/equip/sword.png',
    shield: 'public/assets/equip/shield.png',
    armor: 'public/assets/equip/armor.png',
  };
  const EQUIP_LABELS = { sword: 'Sword', shield: 'Shield', armor: 'Armor' };
  const EQUIP_STAT_LABEL = { sword: 'DMG', shield: 'HP', armor: 'HP' };

  function getEquipBonus(slot) {
    const item = player.equipment[slot];
    return item ? item.value : 0;
  }

  function getTotalDmg() {
    return player.dmg + getEquipBonus('sword');
  }

  function getTotalMaxHp() {
    return player.maxHp + getEquipBonus('shield') + getEquipBonus('armor');
  }

  // Shield/armor bonuses widen the player's effective max HP, so a gained
  // or upgraded point of bonus also heals that same amount immediately -
  // matching how every other HP-granting event in this file (level up,
  // chest, fountain, shrine) already works.
  function healForEquipGain(slot, delta) {
    if (slot === 'sword' || delta <= 0) return;
    player.hp = Math.min(getTotalMaxHp(), player.hp + delta);
  }

  // Character panel - a simple closable overlay (opened from the stats
  // bar) that just displays the 3 equipment slots; it never blocks
  // gameplay other than movement input while it's open (see keydown).
  let equipPanelOpen = false;

  function renderEquipPanel() {
    EQUIP_SLOTS.forEach((slot) => {
      const item = player.equipment[slot];
      equipSlotEls[slot].textContent = item ? `+${item.value} ${EQUIP_STAT_LABEL[slot]}` : 'Empty';
    });
  }

  function openEquipPanel() {
    renderEquipPanel();
    equipOverlay.classList.remove('hidden');
    equipPanelOpen = true;
  }

  function closeEquipPanel() {
    equipOverlay.classList.add('hidden');
    equipPanelOpen = false;
  }

  let depth = 0; // total tiles moved, drives difficulty scaling
  let bestDepth = Number(localStorage.getItem('pixelMazeBestDepth') || 0);
  let mode = 'start'; // 'start' | 'explore' | 'encounter-intro' | 'combat' | 'popup' | 'gameover'
  let monster = null;
  let combatIsBoss = false; // true while `monster` is a biome-transition boss - disables flee, changes rewards
  let nextBossCheckpointNumber = 1; // k for getBossCheckpoint(k) - the next upcoming boss, at depth k * BOSS_INTERVAL
  // Non-null (the {x,y} to step back to) only while fighting a portal's
  // guardian - combatIsBoss is also true for these fights (same fair-fight
  // rules as a checkpoint boss), so this is what actually distinguishes a
  // portal fight from a regular checkpoint boss fight in attack()'s win
  // branch below.
  let portalReturnPos = null;
  let gameStarted = false;
  let soundEnabled = true;
  let bonusEncounterCount = 0; // how many item/fountain/chest bonuses this run
  let stepsSinceRegen = 0;

  // Incremented on restart so any in-flight async animation (encounter
  // intro flashes/skull, chest opening) knows to abandon its callbacks
  // instead of mutating a run that no longer exists.
  let runToken = 0;

  const KEY_MOVES = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    w: [0, -1],
    W: [0, -1],
    s: [0, 1],
    S: [0, 1],
    a: [-1, 0],
    A: [-1, 0],
    d: [1, 0],
    D: [1, 0],
  };

  // ---------- stats UI ----------

  function updateStatsUI() {
    const totalMaxHp = getTotalMaxHp();
    const hpPct = Math.max(0, Math.min(1, player.hp / totalMaxHp)) * 100;
    hpBarFill.style.width = hpPct + '%';
    hpText.textContent = `HP ${Math.max(0, player.hp)}/${totalMaxHp}`;
    lvlText.textContent = `LV ${player.level}`;
    dmgText.textContent = `DMG ${getTotalDmg()}`;
    xpText.textContent = `XP ${player.xp}/${player.level * 10}`;
    depthText.textContent = `DEPTH ${depth}`;
    bestDepthText.textContent = `BEST ${bestDepth}`;
    biomeText.textContent = `BIOME ${getBiomeDef().label.toUpperCase()}`;
    stoneText.classList.toggle('hidden', !player.hasResurrectionStone);
    dpad.classList.toggle('hidden', mode !== 'explore');
    if (equipPanelOpen) renderEquipPanel();
  }

  function refreshBiome() {
    document.body.style.setProperty('--biome-accent', getBiomeDef().accent);
  }

  // ---------- sound effects (Kenney RPG Audio pack) ----------
  // Real one-shot clips (public/assets/audio/) replace the old procedural
  // oscillator beeps below, each picked for whichever pack file's
  // character (impact, whoosh, jingle, creak, latch...) best matches its
  // game event - the pack has no purpose-made "attack"/"levelup"/"boss"
  // sounds, so these are deliberate reuses of its mundane interaction
  // clips (doors, cloth, coins, knives, footsteps) standing in for them.
  // Played via plain <audio> elements rather than the old AudioContext-
  // based playTone(): these are short fire-and-forget clips with no need
  // for oscillator synthesis, and a fresh element per play means
  // overlapping triggers (e.g. two rapid footsteps) never cut each other
  // off the way a single shared element would.
  const AUDIO_DIR = 'public/assets/audio/';

  function playAudioFile(file, volume = 0.5) {
    if (!soundEnabled) return;
    const audio = new Audio(AUDIO_DIR + file);
    audio.volume = volume;
    audio.play().catch(() => {}); // ignore autoplay-policy rejections
  }

  // Picks one of several equally-valid variant files so a frequently-
  // repeated event (footsteps, sword swings) doesn't sound identical every
  // single time.
  function playRandomAudioFile(files, volume = 0.5) {
    playAudioFile(files[Math.floor(Math.random() * files.length)], volume);
  }

  const FOOTSTEP_FILES = [
    'footstep00.ogg',
    'footstep01.ogg',
    'footstep02.ogg',
    'footstep03.ogg',
    'footstep04.ogg',
    'footstep05.ogg',
    'footstep06.ogg',
    'footstep07.ogg',
    'footstep08.ogg',
    'footstep09.ogg',
  ];
  const ATTACK_FILES = ['knifeSlice.ogg', 'knifeSlice2.ogg'];

  function playButtonSound() {
    playAudioFile('metalLatch.ogg', 0.45);
  }

  function playMoveSound() {
    playRandomAudioFile(FOOTSTEP_FILES, 0.3);
  }

  function playAttackSound() {
    playRandomAudioFile(ATTACK_FILES, 0.5);
  }

  function playHitSound() {
    playAudioFile('chop.ogg', 0.5);
  }

  function playLevelUpSound() {
    playAudioFile('bookOpen.ogg', 0.55);
  }

  function playGameOverSound() {
    playAudioFile('doorClose_1.ogg', 0.55);
  }

  function playReviveSound() {
    playAudioFile('doorOpen_1.ogg', 0.55);
  }

  function playChestSound() {
    playAudioFile('handleCoins.ogg', 0.5);
  }

  function playFountainSound() {
    playAudioFile('cloth1.ogg', 0.5);
  }

  function playResurrectionStoneSound() {
    playAudioFile('metalClick.ogg', 0.5);
  }

  function playItemSound() {
    playAudioFile('beltHandle1.ogg', 0.5);
  }

  function playBossStartSound() {
    playAudioFile('doorOpen_2.ogg', 0.55);
  }

  function playBossVictorySound() {
    playAudioFile('handleCoins2.ogg', 0.55);
  }

  function playPortalSound() {
    // A fast rising metallic "shhk" reads closer to a magical
    // whoosh/energy-surge cue than anything else in this mundane-
    // interaction-sounds pack - creak2.ogg (the previous pick) just
    // sounded like a wooden door, which fought the portal's sci-fi/
    // arcane vibe.
    playAudioFile('drawKnife1.ogg', 0.5);
  }

  function toggleSound() {
    soundEnabled = !soundEnabled;
    muteBtn.textContent = soundEnabled ? 'SFX: ON' : 'SFX: OFF';
    if (soundEnabled) {
      playButtonSound();
    }
  }

  function startGame() {
    if (!gameStarted) {
      gameStarted = true;
    }

    playButtonSound();
    startOverlay.classList.add('hidden');
    resetGame();
  }
  // ---------- maze rendering ----------

  // Hero sprite: a single image (public/assets/upgrade/hero_player.png)
  // fit to a target height while preserving its native aspect ratio,
  // anchored bottom so the feet land at (cx, cy) - reused as-is for both
  // the map icon and the (larger) combat portrait so there's only one
  // asset to keep in sync.
  function drawHeroImage(cx, cy, targetH, alpha = 1) {
    const sprite = preparedSprites.heroPlayer;
    if (!sprite) return;
    const aspect = sprite.width / sprite.height;
    const h = targetH;
    const w = h * aspect;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, cx - w / 2, cy - h, w, h);
    ctx.restore();
  }

  const HERO_MAP_HEIGHT = TILE * 1.7;

  function drawPlayer() {
    const cx = CANVAS_SIZE / 2;
    const feetY = CANVAS_SIZE / 2 + 10;

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.ellipse(cx, feetY, 11, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawHeroImage(cx, feetY, HERO_MAP_HEIGHT);
  }

  function drawPlayerTileGlow() {
    const tile = getTopDownTileRect(0, 0);
    ctx.save();
    ctx.strokeStyle = '#f6d66b';
    ctx.lineWidth = 2;
    ctx.strokeRect(tile.x + 2, tile.y + 2, tile.w - 4, tile.h - 4);
    ctx.restore();
  }

  // scale sizes the sprite's taller dimension against TILE, preserving its
  // native aspect ratio (source art isn't all square, e.g. trees are taller
  // than wide). anchor 'bottom' plants the sprite's base on the tile floor
  // instead of centering it, so canopies/trunks stand naturally.
  function drawTileSprite(sprite, tileX, tileY, { scale = 1, alpha = 1, offsetX = 0, offsetY = 0, anchor = 'center' } = {}) {
    if (!sprite) return;
    const tile = getTopDownTileRect(tileX, tileY);
    const aspect = sprite.width / sprite.height;
    const drawH = Math.max(8, Math.round(TILE * scale));
    const drawW = Math.round(drawH * aspect);
    // Round the final draw position (not just the size) - drawW/drawH are
    // frequently odd, so centering them over an even tile width/height
    // lands on a half-pixel offset otherwise, which the canvas then
    // anti-aliases into a faint seam against high-contrast floor art.
    const drawX = Math.round(tile.x + (tile.w - drawW) / 2 + offsetX);
    const drawY = Math.round(
      anchor === 'bottom' ? tile.y + tile.h - drawH + offsetY : tile.y + (tile.h - drawH) / 2 + offsetY
    );

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  // Walls overdraw into their neighbors the same way floor tiles do (below)
  // and skip stroked borders entirely, so adjacent wall tiles read as one
  // continuous surface instead of a grid of visibly separate squares. The
  // inset highlight rect stays as soft shading, not an outline. 4px (not
  // just 1-2) so the overlap comfortably swallows any residual half-pixel
  // seam from anti-aliased edges, not just perfectly-aligned ones.
  const WALL_OVERDRAW = 4;

  function drawTileFrame(tile, fillTop, fillBottom) {
    const drawW = tile.w + WALL_OVERDRAW * 2;
    const drawH = tile.h + WALL_OVERDRAW * 2;
    ctx.fillStyle = fillTop;
    ctx.fillRect(tile.x - WALL_OVERDRAW, tile.y - WALL_OVERDRAW, drawW, drawH);
    ctx.fillStyle = fillBottom;
    ctx.fillRect(tile.x + 5, tile.y + 5, tile.w - 10, tile.h - 10);
  }

  // Ground tiles overdraw slightly into their neighbors and skip the
  // bordered tile-frame treatment entirely, so adjacent floor tiles read as
  // one continuous surface instead of a grid of visibly separate squares.
  // 4px (not just 1-2) so the overlap comfortably swallows any residual
  // half-pixel seam from anti-aliased edges, not just perfectly-aligned
  // ones - bumped from 3px after cave still reportedly showed seams; no
  // cave-specific rendering bug could be reproduced (its floor/wall crops
  // are clean and a pixel-level scan across dozens of cave locations found
  // none), so this errs generous rather than assume the investigation was
  // exhaustive. See also index.html's game.js?v= cache-busting query - a
  // stale cached copy of this file was the likeliest actual explanation.
  const FLOOR_OVERDRAW = 4;
  const FLOOR_SPRITE_KEYS = ['floor0'];
  const DUNGEON_FLOOR_SPRITE_KEYS = ['dungeonFloor0'];
  const CAVE_FLOOR_SPRITE_KEYS = ['caveFloor0'];
  const HELL_FLOOR_SPRITE_KEYS = ['hellFloor0'];
  const HEAVEN_FLOOR_SPRITE_KEYS = ['heavenFloor0'];
  const TREE_SPRITE_KEYS = ['tree'];
  const DUNGEON_PILLAR_SPRITE_KEYS = ['dungeonTorchProp'];
  const CAVE_PILLAR_SPRITE_KEYS = ['caveStalagmiteProp'];
  const HELL_PILLAR_SPRITE_KEYS = ['hellBrazierProp'];
  const HEAVEN_PILLAR_SPRITE_KEYS = ['heavenLightpillarProp'];
  const CAVE_DECORATION_KEYS = ['caveCrystalDecor'];
  const HELL_DECORATION_KEYS = ['hellLavapoolDecor'];
  const HEAVEN_DECORATION_KEYS = ['heavenFlowerDecor'];
  // Only garden's rock decor stays sub-scaled - every other biome's decor
  // is now a single, larger real-art prop (rubble/crystal/lavapool/flower)
  // meant to read clearly at the normal 0.62 decor scale.
  const SMALL_DECOR_KEYS = new Set(['decoRock', 'decoRock2']);

  // Per-biome rendering config: which sprites/colors drawFloorTile,
  // drawWallTile, drawTreeTile, and drawBuildingTile pull from, keyed by
  // the visual biome name and ordered by the depth each one kicks in at.
  // Grid logic (collision, generation, tile kinds) never reads this - it's
  // purely which pixels get drawn for a given tile kind.
  // label/accent drive the UI's "BIOME" readout and CSS accent color;
  // bossName/bossSpriteKey identify the guardian fought right before depth
  // crosses out of this biome into the next one (see getBossCheckpoint below).
  const BIOME_DEFS = {
    garden: {
      minDepth: 0,
      label: 'Garden',
      accent: '#8bab5c',
      tint: { top: '#0a130d', bottom: '#18361f' },
      floorKeys: FLOOR_SPRITE_KEYS,
      floorFallback: ['#3e7d31', '#4f9636'],
      decorKeys: DECORATION_KEYS,
      wallSpriteKey: 'wall',
      wallFrame: { top: '#57595c', bottom: '#6f7276' },
      treeKeys: TREE_SPRITE_KEYS,
      treeScale: 1.9,
      buildingKey: 'building',
      bossName: 'Garden Warden',
      bossSpriteKey: 'bossGarden',
    },
    dungeon: {
      minDepth: 50,
      label: 'Dungeon',
      accent: '#8a97a8',
      tint: { top: '#07080a', bottom: '#1c1d24' },
      floorKeys: DUNGEON_FLOOR_SPRITE_KEYS,
      floorFallback: [DUNGEON_STONE, DUNGEON_STONE_ALT],
      decorKeys: DUNGEON_DECORATION_KEYS,
      wallSpriteKey: 'dungeonWall',
      wallFrame: { top: DUNGEON_WALL_BRICK, bottom: DUNGEON_WALL_BRICK_HI },
      treeKeys: DUNGEON_PILLAR_SPRITE_KEYS,
      treeScale: 1.7,
      buildingKey: 'dungeonRubbleDecor',
      bossName: 'Dungeon Overlord',
      bossSpriteKey: 'bossDungeon',
    },
    cave: {
      minDepth: 100,
      label: 'Cave',
      accent: CAVE_ACCENT,
      tint: { top: '#05070a', bottom: '#241c14' },
      floorKeys: CAVE_FLOOR_SPRITE_KEYS,
      floorFallback: [CAVE_FLOOR, CAVE_FLOOR_ALT],
      decorKeys: CAVE_DECORATION_KEYS,
      wallSpriteKey: 'caveWall',
      wallFrame: { top: CAVE_WALL_ROCK, bottom: CAVE_WALL_ROCK_HI },
      treeKeys: CAVE_PILLAR_SPRITE_KEYS,
      treeScale: 1.7,
      buildingKey: 'caveCrystalDecor',
      bossName: 'Cave Behemoth',
      bossSpriteKey: 'bossCave',
    },
    hell: {
      minDepth: 150,
      label: 'Hell',
      accent: HELL_EMBER,
      tint: { top: '#0d0402', bottom: '#3a0f05' },
      floorKeys: HELL_FLOOR_SPRITE_KEYS,
      floorFallback: [HELL_FLOOR, HELL_FLOOR_ALT],
      decorKeys: HELL_DECORATION_KEYS,
      wallSpriteKey: 'hellWall',
      wallFrame: { top: '#170905', bottom: '#4a170a' },
      treeKeys: HELL_PILLAR_SPRITE_KEYS,
      treeScale: 1.8,
      buildingKey: 'hellLavapoolDecor',
      bossName: 'Infernal Tyrant',
      bossSpriteKey: 'bossHell',
    },
    heaven: {
      minDepth: 200,
      label: 'Heaven',
      accent: HEAVEN_GOLD,
      tint: { top: '#e8ecf5', bottom: '#f5e3ad' },
      floorKeys: HEAVEN_FLOOR_SPRITE_KEYS,
      floorFallback: [HEAVEN_FLOOR, HEAVEN_FLOOR_ALT],
      decorKeys: HEAVEN_DECORATION_KEYS,
      wallSpriteKey: 'heavenWall',
      wallFrame: { top: '#e3ddce', bottom: '#faf6ea' },
      treeKeys: HEAVEN_PILLAR_SPRITE_KEYS,
      treeScale: 1.8,
      buildingKey: 'heavenFlowerDecor',
      bossName: 'Celestial Guardian',
      bossSpriteKey: 'bossHeaven',
    },
  };

  // One boss checkpoint at the end of every BOSS_INTERVAL-depth block,
  // forever (fought right before depth crosses into the next block, fully
  // healed, using the departing biome's own guardian). The k-th checkpoint
  // (k = 1, 2, 3, ...) falls at depth k * BOSS_INTERVAL and is guarded by
  // whichever biome the visual ladder has cycled to at that point, so the
  // sequence keeps looping garden/dungeon/cave/hell/heaven indefinitely -
  // e.g. depth 250 is Heaven's boss (end of the first cycle), depth 300 is
  // Garden's boss again (end of the second cycle's first block), etc.
  // Monster/boss stats still scale off the raw depth passed into
  // buildBossMonster, never off this cyclical checkpoint index.
  function getBossCheckpoint(k) {
    const biomeKey = VISUAL_BIOME_ORDER[(k - 1) % VISUAL_BIOME_ORDER.length];
    const def = BIOME_DEFS[biomeKey];
    return { atDepth: k * BOSS_INTERVAL, name: def.bossName, spriteKey: def.bossSpriteKey };
  }

  function drawFloorTile(sx, sy, tx, ty, variant, decorationSlot = -1) {
    const tile = getTopDownTileRect(sx, sy);
    const drawW = tile.w + FLOOR_OVERDRAW * 2;
    const drawH = tile.h + FLOOR_OVERDRAW * 2;
    const def = getBiomeDef();
    const floorKeys = def.floorKeys;
    const decorKeys = def.decorKeys;

    // Solid full-bleed fallback fill (no inset, no stroke) in case a sprite
    // hasn't loaded, so there's still never a gap between tiles.
    ctx.fillStyle = def.floorFallback[variant % def.floorFallback.length];
    ctx.fillRect(tile.x - FLOOR_OVERDRAW, tile.y - FLOOR_OVERDRAW, drawW, drawH);

    const sprite = preparedSprites[floorKeys[variant % floorKeys.length]];
    if (sprite) {
      // Rotate/flip each tile independently (seeded by world position) so
      // the same handful of textures don't tile as an obvious repeat.
      const { rotation, flip } = pickFloorOrientation(tx, ty);
      const cx = tile.x + tile.w / 2;
      const cy = tile.y + tile.h / 2;

      ctx.save();
      ctx.translate(cx, cy);
      if (rotation) ctx.rotate((rotation * Math.PI) / 180);
      if (flip) ctx.scale(-1, 1);
      ctx.drawImage(sprite, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    if (decorationSlot >= 0) {
      const decoKey = decorKeys[decorationSlot % decorKeys.length];
      const decoSprite = preparedSprites[decoKey];
      if (decoSprite) {
        const scale = SMALL_DECOR_KEYS.has(decoKey) ? 0.55 : 0.62;
        drawTileSprite(decoSprite, sx, sy, { scale, offsetY: 3, anchor: 'bottom' });
      }
    }
  }

  function drawWallTile(sx, sy) {
    const tile = getTopDownTileRect(sx, sy);
    const def = getBiomeDef();

    drawTileFrame(tile, def.wallFrame.top, def.wallFrame.bottom);
    const sprite = preparedSprites[def.wallSpriteKey];
    if (sprite) {
      drawTileSprite(sprite, sx, sy, { scale: 1.02, alpha: 0.96, offsetX: 1, offsetY: 2 });
    }
  }

  // Draws only the tree/pillar sprite - the floor beneath it is drawn in an
  // earlier, separate pass (see render()) so a multi-tile canopy overflowing
  // into a neighboring column never gets clipped by that neighbor's floor
  // tile being painted afterward.
  function drawTreeSprite(sx, sy, treeVariant) {
    const def = getBiomeDef();
    const sprite = preparedSprites[def.treeKeys[treeVariant % def.treeKeys.length]];
    if (sprite) {
      drawTileSprite(sprite, sx, sy, { scale: def.treeScale, alpha: 0.97, anchor: 'bottom', offsetY: 4 });
    }
  }

  function drawBuildingSprite(sx, sy) {
    const def = getBiomeDef();
    const sprite = preparedSprites[def.buildingKey];
    if (sprite) {
      drawTileSprite(sprite, sx, sy, { scale: 0.85, alpha: 0.96, anchor: 'bottom', offsetY: 2 });
    }
  }

  // Bonus portal - independent of the current visual biome (never reads
  // getBiomeDef()), always the same swirling vortex art with a soft pulsing
  // glow underneath, same animationTime-driven pulse heaven's light pillar
  // decor uses.
  function drawPortalSprite(sx, sy) {
    const sprite = preparedSprites.portal;
    if (!sprite) return;
    const tile = getTopDownTileRect(sx, sy);
    const cx = tile.x + tile.w / 2;
    const cy = tile.y + tile.h / 2;
    const pulse = getLightPulse();

    ctx.save();
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, tile.w * 1.1);
    glow.addColorStop(0, `rgba(150, 90, 255, ${0.4 * pulse})`);
    glow.addColorStop(1, 'rgba(150, 90, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - tile.w * 1.2, cy - tile.h * 1.2, tile.w * 2.4, tile.h * 2.4);
    ctx.restore();

    drawTileSprite(sprite, sx, sy, { scale: 0.95, anchor: 'center' });
  }

  // ---------- organic wall/floor edge blending ----------
  // Wall tiles overdraw (above) already erases the seam between adjacent
  // walls, and floor tiles already do the same for adjacent floors. What's
  // left is the harder wall<->floor boundary: instead of a straight cut,
  // scatter a few soft-edged, deterministically-jittered blobs of the
  // wall's own tone along the shared edge so it erodes into the floor
  // rather than reading as a snapped-together square. Purely decorative -
  // never touches collision, which still comes from the tile grid.
  const EDGE_BLOB_COUNT = 3;

  function drawSoftEdgeBlend(tx, ty, dx, dy, dirX, dirY, color) {
    const tile = getTopDownTileRect(dx, dy);
    const cx = tile.x + tile.w / 2 + dirX * (tile.w / 2);
    const cy = tile.y + tile.h / 2 + dirY * (tile.h / 2);
    const alongX = dirY !== 0; // horizontal edge (neighbor above/below) -> jitter blobs sideways

    ctx.save();
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < EDGE_BLOB_COUNT; i++) {
      const spreadSeed = seededRandom(tx * 131 + i * 977 + dirX * 13, ty * 131 + i * 613 + dirY * 13);
      const sizeSeed = seededRandom(tx * 149 - i * 421 + dirX * 7, ty * 149 - i * 311 + dirY * 7);
      const spread = (spreadSeed - 0.5) * tile.w * 0.8;
      const px = cx + (alongX ? spread : 0);
      const py = cy + (alongX ? 0 : spread);
      const r = tile.w * (0.22 + sizeSeed * 0.18);

      const grad = ctx.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, color);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawWallFloorEdgeBlends() {
    const wallColor = getBiomeDef().wallFrame.top;
    for (let dy = DY_MIN; dy <= DY_MAX; dy++) {
      for (let dx = DX_MIN; dx <= DX_MAX; dx++) {
        const tx = player.x + dx;
        const ty = player.y + dy;
        if (getTile(tx, ty).kind !== 'wall') continue;

        DIRECTIONS.forEach(([ddx, ddy]) => {
          if (getTile(tx + ddx, ty + ddy).kind === 'wall') return;
          drawSoftEdgeBlend(tx, ty, dx, dy, ddx, ddy, wallColor);
        });
      }
    }
  }

  function render() {
    animationTime += 16;
    ctx.textAlign = 'left';
    refreshBiome();

    const tint = getBiomeTint();
    const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_SIZE);
    bg.addColorStop(0, tint.top);
    bg.addColorStop(1, tint.bottom);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#ffffff';
    particles.forEach((p) => {
      p.y -= p.drift;
      if (p.y < -4) p.y = CANVAS_SIZE + 4;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    });
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#a7d8b0';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.restore();

    drawScreenOverlay();

    // Pass 1: floor/grass for the whole visible area first, including the
    // ground beneath walls/trees/buildings (fully hidden under those, but
    // needed so a tree's canopy - which can overflow sideways into a
    // neighboring column - never gets painted over by that neighbor's own
    // floor tile in pass 2).
    for (let dy = DY_MIN; dy <= DY_MAX; dy++) {
      for (let dx = DX_MIN; dx <= DX_MAX; dx++) {
        const tx = player.x + dx;
        const ty = player.y + dy;
        const tile = getTile(tx, ty);
        const isFloor =
          tile.kind !== 'wall' && tile.kind !== 'tree' && tile.kind !== 'building' && tile.kind !== 'portal';

        drawFloorTile(dx, dy, tx, ty, isFloor ? tile.variant : 0, isFloor ? tile.decorationSlot : -1);
      }
    }

    // Pass 2: multi-tile objects on top, sorted by row (lower rows last) so
    // canopies/frames that extend past their own tile overlap correctly.
    for (let dy = DY_MIN; dy <= DY_MAX; dy++) {
      for (let dx = DX_MIN; dx <= DX_MAX; dx++) {
        const tx = player.x + dx;
        const ty = player.y + dy;
        const tile = getTile(tx, ty);

        if (tile.kind === 'wall') {
          drawWallTile(dx, dy);
        } else if (tile.kind === 'tree') {
          drawTreeSprite(dx, dy, tile.treeVariant || 0);
        } else if (tile.kind === 'building') {
          drawBuildingSprite(dx, dy);
        } else if (tile.kind === 'portal') {
          drawPortalSprite(dx, dy);
        }
      }
    }

    drawWallFloorEdgeBlends();
    drawPlayerTileGlow();
    drawPlayer();
  }

  function drawScreenOverlay() {
    ctx.save();
    ctx.globalAlpha = 0.08;
    for (let y = 0; y < CANVAS_SIZE; y += 2) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, y, CANVAS_SIZE, 1);
    }
    ctx.restore();

    const vignette = ctx.createRadialGradient(
      CANVAS_SIZE / 2,
      CANVAS_SIZE / 2,
      70,
      CANVAS_SIZE / 2,
      CANVAS_SIZE / 2,
      CANVAS_SIZE / 2
    );
    vignette.addColorStop(0, 'rgba(255,255,255,0)');
    vignette.addColorStop(0.72, 'rgba(0,0,0,0.1)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
  }

  function drawEncounterSprite(drawFn) {
    const cx = CANVAS_SIZE / 2;
    const cy = CANVAS_SIZE / 2 - 8;
    drawFn(cx, cy);
  }

  function drawFountainSprite(cx, cy) {
    const sprite = preparedSprites.fountain;
    if (!sprite) return;
    const size = 130;
    const aspect = sprite.width / sprite.height;
    const w = size;
    const h = size / aspect;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath();
    ctx.ellipse(cx + 20, cy + 42, 26, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(sprite, cx + 20 - w / 2, cy + 20 - h / 2, w, h);
    ctx.restore();
  }

  function drawResurrectionStoneSprite(cx, cy) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath();
    ctx.ellipse(cx + 20, cy + 42, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    const glow = ctx.createRadialGradient(cx + 20, cy + 18, 2, cx + 20, cy + 18, 30);
    glow.addColorStop(0, 'rgba(201, 139, 255, 0.55)');
    glow.addColorStop(1, 'rgba(201, 139, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - 10, cy - 12, 60, 60);

    // faceted gem body, darker outer shell with a brighter inner facet
    ctx.fillStyle = RESURRECTION_STONE_DARK;
    ctx.beginPath();
    ctx.moveTo(cx + 20, cy - 2);
    ctx.lineTo(cx + 33, cy + 16);
    ctx.lineTo(cx + 20, cy + 38);
    ctx.lineTo(cx + 7, cy + 16);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = RESURRECTION_GLOW;
    ctx.beginPath();
    ctx.moveTo(cx + 20, cy + 2);
    ctx.lineTo(cx + 29, cy + 16);
    ctx.lineTo(cx + 20, cy + 32);
    ctx.lineTo(cx + 11, cy + 16);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = RESURRECTION_GLOW_CORE;
    ctx.fillRect(cx + 17, cy + 10, 6, 10);

    // drifting sparkle motes
    ctx.fillRect(cx + 5, cy + 4, 2, 2);
    ctx.fillRect(cx + 35, cy + 24, 2, 2);
    ctx.fillRect(cx + 30, cy + 2, 2, 2);
    ctx.restore();
  }

  // Only one chest image is provided (no separate open/closed frames), so
  // all three animation frames reuse it; playChestAnimation's timing is
  // unchanged, it just holds on the same art for each step.
  const CHEST_FRAME_KEYS = ['chest', 'chest', 'chest'];

  function drawChestFrame(cx, cy, frame) {
    const sprite = preparedSprites[CHEST_FRAME_KEYS[Math.min(frame, CHEST_FRAME_KEYS.length - 1)]];
    if (!sprite) return;
    const size = 88;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(cx + 20, cy + 34, 20, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(sprite, cx + 20 - size / 2, cy + 20 - size / 2, size, size);
    ctx.restore();
  }

  function drawSkull(progress) {
    // progress: 0 (just emerging) -> 1 (fully risen)
    const cx = OFFSET + PLAYER_COL * TILE;
    const cy = OFFSET + PLAYER_ROW * TILE;
    const riseOffset = (1 - progress) * 22;
    const alpha = 0.35 + progress * 0.65;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = GREEN_LIGHT;
    ctx.fillRect(cx + 10, cy + 5 + riseOffset, 20, 16); // cranium
    ctx.fillRect(cx + 13, cy + 21 + riseOffset, 15, 6); // jaw
    ctx.fillStyle = GREEN_DARK;
    ctx.fillRect(cx + 14, cy + 10 + riseOffset, 5, 6); // left eye socket
    ctx.fillRect(cx + 21, cy + 10 + riseOffset, 5, 6); // right eye socket
    ctx.fillRect(cx + 19, cy + 17 + riseOffset, 3, 3); // nose
    ctx.restore();
  }
  // ---------- combat rendering ----------

  // Only used by renderCombat's silver/light-gray arena - the dark slate
  // frame (previously dark green, tuned for the old near-black background)
  // now reads as a deliberate dark-bordered widget against that lighter
  // backdrop instead of blending into it.
  function drawBar(x, y, w, h, pct) {
    pct = Math.max(0, Math.min(1, pct));
    ctx.fillStyle = '#1c2024';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#343a40';
    ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
    ctx.fillStyle = '#8fc96b';
    ctx.fillRect(x + 2, y + 2, (w - 4) * pct, h - 4);
    ctx.strokeStyle = COMBAT_NAME_COLOR;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
  }

  function wrapText(text, cx, y, maxWidth, lineHeight) {
    const words = text.split(' ');
    let line = '';
    let yy = y;
    for (const word of words) {
      const testLine = line + word + ' ';
      if (ctx.measureText(testLine).width > maxWidth && line !== '') {
        ctx.fillText(line, cx, yy);
        line = word + ' ';
        yy += lineHeight;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line, cx, yy);
  }

  // ---------- Pokemon-style combat layout ----------
  // Monster sits upper-right, player sits lower-left, both static by
  // default. A brief lunge-and-return animation nudges whichever
  // combatant just acted toward the other, then settles back to rest -
  // purely a positioning/animation layer on top of the existing combat
  // math, HP bars, and buttons, which are untouched.
  const COMBAT_MONSTER_POS = { x: CANVAS_SIZE - 130, y: 100 };
  const COMBAT_PLAYER_POS = { x: 120, y: 400 };
  const LUNGE_DISTANCE = 46;
  const LUNGE_STEP_MS = 45;
  const LUNGE_PROGRESS = [0.35, 0.75, 1, 0.6, 0.25, 0]; // out and back, ends at rest

  let combatAnim = null; // { who: 'player' | 'monster', progress: 0..1 } read by renderCombat
  let combatBusy = false; // true while a lunge sequence is playing, blocks re-entry

  function getLungeOffset(from, to, progress) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy) || 1;
    const t = LUNGE_DISTANCE * progress;
    return { x: (dx / dist) * t, y: (dy / dist) * t };
  }

  // Plays one combatant's lunge-and-return, re-rendering the (already
  // fully resolved) combat log at each step, then hands off to onComplete.
  function playLunge(who, log, onComplete) {
    const token = runToken;
    let i = 0;

    function step() {
      if (token !== runToken) return;
      combatAnim = { who, progress: LUNGE_PROGRESS[i] };
      renderCombat(log);
      i += 1;
      if (i < LUNGE_PROGRESS.length) {
        setTimeout(step, LUNGE_STEP_MS);
      } else {
        combatAnim = null;
        onComplete();
      }
    }

    step();
  }

  const HERO_COMBAT_HEIGHT = 160;

  function drawPlayerCombatSprite(px, py) {
    const feetY = py + 42;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(px, feetY, 25, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawHeroImage(px, feetY, HERO_COMBAT_HEIGHT);
  }

  // Monster art is a single image per kind, fit to a target height while
  // preserving its native aspect ratio - the same aspect-fit technique
  // drawHeroImage uses above. Bottom-anchored within a fixed safe box
  // instead of center-anchored at (mx, my), and both height and width are
  // capped (scaled down together, never cropped) rather than trusting
  // targetH alone: at the old center-anchored targetH=150, the basilisk's
  // bottom edge landed at y=175 (COMBAT_MONSTER_POS.y=100 + 75) - well
  // past the monster HP bar starting at y=155 - so the bar painted
  // directly over its tail coil, which is dense enough near its own crop's
  // bottom edge to read as a clipped/cut-off sprite. Bottom-anchoring pins
  // every tier's feet/base safely above the bar regardless of height, and
  // the width cap protects against unusually wide art running past the
  // canvas edge or the boss label.
  const COMBAT_MONSTER_BOTTOM = 150; // just above the monster HP bar at y=155
  const COMBAT_MONSTER_MAX_H = 130;
  const COMBAT_MONSTER_MAX_W = 220;

  function drawMonsterImageSprite(spriteKey, mx, my, targetH) {
    const sprite = preparedSprites[spriteKey];
    if (!sprite) return;
    const aspect = sprite.width / sprite.height;
    let h = Math.min(targetH, COMBAT_MONSTER_MAX_H);
    let w = h * aspect;
    if (w > COMBAT_MONSTER_MAX_W) {
      w = COMBAT_MONSTER_MAX_W;
      h = w / aspect;
    }
    // my carries the lunge-animation offset on top of the resting
    // COMBAT_MONSTER_POS.y - preserved here (rather than hard-coding an
    // absolute Y) so the lunge-toward-player animation still moves the
    // sprite exactly as before; only the anchor changed from center to
    // bottom-of-safe-box.
    const bottomY = COMBAT_MONSTER_BOTTOM + (my - COMBAT_MONSTER_POS.y);
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(mx, bottomY - h * 0.08, w * 0.32, h * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(sprite, mx - w / 2, bottomY - h, w, h);
    ctx.restore();
  }

  // Checked in tier order (slime < goblin < wraith < basilisk < scripted
  // checkpoint boss), each drawn a bit larger than the last so size itself
  // reads as a difficulty signal. m.spriteKey is only set on the scripted
  // per-biome checkpoint bosses built by buildBossMonster (Garden Warden
  // etc.) - checked first and separately from m.kind === 'basilisk', since
  // basilisk is itself a boss:true monster (an in-the-wild mini-boss from
  // buildMonsterProfile, not a checkpoint fight) but has no spriteKey of
  // its own, so routing it through the m.boss branch used to silently draw
  // nothing.
  function drawMonsterSprite(m, mx, my) {
    if (m.spriteKey) {
      drawMonsterImageSprite(m.spriteKey, mx, my, 190);
    } else if (m.kind === 'basilisk') {
      drawMonsterImageSprite('basilisk', mx, my, 150);
    } else if (m.kind === 'goblin') {
      drawMonsterImageSprite('goblin', mx, my, 110);
    } else if (m.kind === 'wraith') {
      drawMonsterImageSprite('wraith', mx, my, 130);
    } else {
      drawMonsterImageSprite('slime', mx, my, 96);
    }
  }

  function renderCombat(log) {
    const bg = ctx.createLinearGradient(0, 0, 0, CANVAS_SIZE);
    bg.addColorStop(0, COMBAT_BG_TOP);
    bg.addColorStop(1, COMBAT_BG_BOTTOM);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    ctx.textAlign = 'center';

    if (monster.boss) {
      ctx.font = "8px 'Press Start 2P', monospace";
      ctx.fillStyle = COMBAT_BOSS_LABEL;
      ctx.fillText('* BOSS *', CANVAS_SIZE / 2, 20);
    }

    ctx.font = "14px 'Press Start 2P', monospace";
    ctx.fillStyle = COMBAT_NAME_COLOR;
    ctx.fillText(monster.name.toUpperCase(), CANVAS_SIZE / 2, 36);

    const monsterOffset =
      combatAnim?.who === 'monster'
        ? getLungeOffset(COMBAT_MONSTER_POS, COMBAT_PLAYER_POS, combatAnim.progress)
        : { x: 0, y: 0 };
    const playerOffset =
      combatAnim?.who === 'player'
        ? getLungeOffset(COMBAT_PLAYER_POS, COMBAT_MONSTER_POS, combatAnim.progress)
        : { x: 0, y: 0 };

    drawMonsterSprite(monster, COMBAT_MONSTER_POS.x + monsterOffset.x, COMBAT_MONSTER_POS.y + monsterOffset.y);
    drawPlayerCombatSprite(COMBAT_PLAYER_POS.x + playerOffset.x, COMBAT_PLAYER_POS.y + playerOffset.y);

    // monster hp bar
    drawBar(CANVAS_SIZE / 2 - 100, 155, 200, 16, monster.hp / monster.maxHp);
    ctx.font = "8px 'Press Start 2P', monospace";
    ctx.fillStyle = COMBAT_TEXT_DARK;
    ctx.fillText(
      `MONSTER HP ${Math.max(0, monster.hp)}/${monster.maxHp}`,
      CANVAS_SIZE / 2,
      190
    );
    ctx.fillText(`TYPE ${monster.kind.toUpperCase()}`, CANVAS_SIZE / 2, 210);

    // player hp bar
    drawBar(CANVAS_SIZE / 2 - 100, 225, 200, 16, player.hp / getTotalMaxHp());
    // drawBar leaves ctx.fillStyle on its own last fill color (the bar's
    // green), so this must be reset explicitly rather than inherited.
    ctx.fillStyle = COMBAT_TEXT_DARK;
    ctx.fillText(
      `YOUR HP ${Math.max(0, player.hp)}/${getTotalMaxHp()}`,
      CANVAS_SIZE / 2,
      260
    );

    if (log) {
      ctx.font = "8px 'Press Start 2P', monospace";
      ctx.fillStyle = COMBAT_TEXT_DARK;
      wrapText(log, CANVAS_SIZE / 2, 300, 360, 13);
    }
  }

  // ---------- encounter intro effect (monster only) ----------

  const FLASH_ON_MS = 110;
  const FLASH_OFF_MS = 90;
  const FLASH_COUNT = 3;
  const SKULL_STEPS = 9;
  const SKULL_STEP_MS = 50;

  function playEncounterIntro(onComplete) {
    const token = runToken;
    let flashesLeft = FLASH_COUNT;

    function flashOn() {
      if (token !== runToken) return;
      ctx.fillStyle = '#fef3b6';
      ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
      setTimeout(flashOff, FLASH_ON_MS);
    }

    function flashOff() {
      if (token !== runToken) return;
      flashesLeft -= 1;
      render();
      if (flashesLeft > 0) {
        setTimeout(flashOn, FLASH_OFF_MS);
      } else {
        setTimeout(riseStep(0), 0);
      }
    }

    function riseStep(step) {
      return () => {
        if (token !== runToken) return;
        render();
        drawSkull(step / SKULL_STEPS);
        if (step < SKULL_STEPS) {
          setTimeout(riseStep(step + 1), SKULL_STEP_MS);
        } else {
          onComplete();
        }
      };
    }

    flashOn();
  }

  // ---------- chest opening animation ----------

  const CHEST_ANIM_FRAMES = 3;
  const CHEST_ANIM_FRAME_MS = 220;

  function playChestAnimation(onComplete) {
    const token = runToken;
    let frame = 0;

    function step() {
      if (token !== runToken) return;
      render();
      drawEncounterSprite((cx, cy) => drawChestFrame(cx, cy, frame));
      frame += 1;
      if (frame < CHEST_ANIM_FRAMES) {
        setTimeout(step, CHEST_ANIM_FRAME_MS);
      } else {
        onComplete();
      }
    }

    step();
  }

  // ---------- encounters ----------

  function pickEncounterType() {
    const roll = Math.random();
    let cumulative = 0;
    for (const entry of ENCOUNTER_TYPES) {
      cumulative += entry.weight;
      if (roll < cumulative) return entry.type;
    }
    return ENCOUNTER_TYPES[ENCOUNTER_TYPES.length - 1].type;
  }

  // Guaranteed early bonus never hands out the resurrection stone - that
  // one stays purely down to the rare encounter roll, not this safety net.
  function grantRandomBonus() {
    if (Math.random() < 0.5) {
      grantHealthFountain();
    } else {
      grantTreasureChest();
    }
  }

  function maybeTriggerEncounter() {
    // Bad-luck safety net: force a non-combat bonus once the player has
    // gone this deep without finding one, instead of leaving it to chance.
    if (bonusEncounterCount === 0 && depth >= GUARANTEED_BONUS_DEPTH) {
      grantRandomBonus();
      return;
    }

    if (Math.random() >= ENCOUNTER_CHANCE) return;

    const type = pickEncounterType();
    if (type === 'monster') {
      // Block input for the whole intro animation so a move can't slip
      // in and trigger a second encounter before combat actually opens.
      mode = 'encounter-intro';
      playEncounterIntro(startCombat);
    } else if (type === 'fountain') {
      grantHealthFountain();
    } else if (type === 'resurrectionStone') {
      // No stacking - a roll that lands here while one is already carried
      // is simply wasted (same as any other encounter roll that misses
      // ENCOUNTER_CHANCE), rather than granting a second stone.
      if (!player.hasResurrectionStone) grantResurrectionStone();
    } else {
      grantTreasureChest();
    }
  }

  function generateMonster() {
    return buildMonsterProfile(depth, getTotalMaxHp(), getTotalDmg());
  }

  function rollMonsterCounterDamage() {
    let dmgTaken = monster.dmg;
    let doubleHit = false;
    if (monster.doubleHitChance && Math.random() < monster.doubleHitChance) {
      dmgTaken *= 2;
      doubleHit = true;
    }
    return { dmgTaken, doubleHit };
  }

  function showCombatUI() {
    combatButtons.classList.remove('hidden');
  }

  function hideCombatUI() {
    combatButtons.classList.add('hidden');
    // Defensively drop focus so a stray Enter/Space press on a
    // now-hidden button can't replay an old action later.
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  function startCombat() {
    monster = generateMonster();
    mode = 'combat';
    showCombatUI();
    renderCombat(`${monster.name} blocks your path!`);
  }

  // Returns the next boss checkpoint to fire, without consuming it -
  // {atDepth, name, spriteKey}. See getBossCheckpoint() above - this just
  // looks up the next un-fired k, so checkpoints keep coming forever.
  function getPendingBossDef() {
    return getBossCheckpoint(nextBossCheckpointNumber);
  }

  function advanceBossCheckpoint() {
    nextBossCheckpointNumber += 1;
  }

  function buildBossMonster(def) {
    const totalMaxHp = getTotalMaxHp();
    const totalDmg = getTotalDmg();
    const hp = Math.max(
      15,
      Math.round(totalDmg * BOSS_TARGET_HITS + totalMaxHp * BOSS_HP_MAXHP_PAD + depth * BOSS_HP_DEPTH_PAD)
    );
    const dmgCap = Math.max(1, Math.round(totalMaxHp * BOSS_DMG_CAP_RATIO));
    const dmg = Math.max(1, Math.round(dmgCap * (0.75 + Math.random() * 0.25)));
    return {
      kind: 'boss',
      name: def.name,
      hp,
      maxHp: hp,
      dmg,
      doubleHitChance: 0, // never spike past the dmg cap above
      boss: true,
      spriteKey: def.spriteKey,
    };
  }

  // Fully heals the player right before the fight starts (per the "fair
  // boss fight" rule), then opens combat with flee disabled.
  function startBossCombat(def) {
    player.hp = getTotalMaxHp();
    monster = buildBossMonster(def);
    combatIsBoss = true;
    mode = 'combat';
    showCombatUI();
    fleeBtn.classList.add('hidden');
    updateStatsUI();
    playBossStartSound();
    renderCombat(`${monster.name} rises to block your path! Flee is disabled.`);
  }

  function startBossEncounter(def) {
    mode = 'encounter-intro';
    playEncounterIntro(() => startBossCombat(def));
  }

  // ---------- bonus portal ----------

  const PORTAL_BOSS_NAME = 'Portal Guardian';

  // Triggered directly from the move handler the instant the player steps
  // onto a portal tile (see the keydown handler below) - unconditional,
  // since the encounter's rarity already comes entirely from how few tiles
  // ever generate as a portal (PORTAL_CHANCE in getTile()), not from a
  // second chance roll at trigger time the way monster/fountain/chest
  // encounters work.
  function startPortalEncounter(returnPos) {
    portalReturnPos = returnPos;
    mode = 'encounter-intro';
    playPortalSound();
    playEncounterIntro(startPortalBossCombat);
  }

  // buildBossMonster() already scales entirely off the player's current
  // depth/maxHp/dmg and applies the same fair-fight dmg cap as a scripted
  // checkpoint boss - reused as-is here, just with the portal's own
  // name/sprite, so a portal boss is exactly "similar tier to a regular
  // level-end boss" by construction rather than a separately-tuned curve.
  function startPortalBossCombat() {
    player.hp = getTotalMaxHp();
    monster = buildBossMonster({ name: PORTAL_BOSS_NAME, spriteKey: 'portalBoss' });
    combatIsBoss = true;
    mode = 'combat';
    showCombatUI();
    fleeBtn.classList.add('hidden');
    updateStatsUI();
    playBossStartSound();
    renderCombat(`${monster.name} guards the portal! Flee is disabled.`);
  }

  function attack() {
    if (mode !== 'combat' || !monster || combatBusy) return;
    combatBusy = true;

    const dmg = getTotalDmg();
    monster.hp -= dmg;
    playAttackSound();
    let log = `You hit for ${dmg}.`;

    if (monster.hp <= 0) {
      monster.hp = 0;
      playLunge('player', log + ' Monster defeated!', () => {
        combatBusy = false;
        if (portalReturnPos) winPortalCombat();
        else if (combatIsBoss) winBossCombat();
        else winCombat();
      });
      return;
    }

    const { dmgTaken, doubleHit } = rollMonsterCounterDamage();
    player.hp -= dmgTaken;
    playHitSound();
    updateStatsUI();
    log += doubleHit
      ? ` ${monster.name} strikes twice for ${dmgTaken}!`
      : ` Monster hits back for ${dmgTaken}.`;

    const died = player.hp <= 0;
    if (died) {
      player.hp = 0;
      updateStatsUI();
    }

    // Player lunges in for the attack, then - since the monster survived -
    // the monster lunges back for its counter-hit, before settling to rest.
    playLunge('player', log, () => {
      playLunge('monster', log, () => {
        combatBusy = false;
        if (died) handleDeath();
      });
    });
  }

  function flee() {
    if (mode !== 'combat' || !monster || combatBusy || combatIsBoss) return;

    if (Math.random() < FLEE_SUCCESS_CHANCE) {
      monster = null;
      hideCombatUI();
      mode = 'explore';
      render();
      return;
    }

    combatBusy = true;
    const { dmgTaken, doubleHit } = rollMonsterCounterDamage();
    player.hp -= dmgTaken;
    playHitSound();
    updateStatsUI();
    const failMsg = doubleHit
      ? `Flee failed! ${monster.name} strikes twice for ${dmgTaken}!`
      : `Flee failed! Monster hits for ${dmgTaken}.`;

    const died = player.hp <= 0;
    if (died) {
      player.hp = 0;
      updateStatsUI();
    }

    playLunge('monster', failMsg, () => {
      combatBusy = false;
      if (died) handleDeath();
    });
  }

  function winCombat() {
    const xpGain = Math.round(5 + monster.maxHp * 0.5);
    const growth = applyXpGain(player, xpGain);
    player.xp = growth.xp;
    player.level = growth.level;
    player.maxHp = growth.maxHp;
    player.dmg = growth.dmg;
    // applyXpGain only knows about base maxHp, so a level-up's full-heal-to-
    // max needs re-deriving against the equipment-inclusive total here,
    // otherwise it would reset hp down to just the new base maxHp and
    // silently erase any equipped shield/armor pool.
    player.hp = growth.leveledUp ? getTotalMaxHp() : growth.hp;
    const drop = rollMonsterDrop(monster);
    monster = null;
    hideCombatUI();

    updateStatsUI();

    const afterLevelPopup = () => (drop ? handleItemDrop(drop, resumeExplore) : resumeExplore());

    if (growth.leveledUp) {
      playLevelUpSound();
      showPopup(`LEVEL UP! LV ${player.level}`, afterLevelPopup);
    } else {
      afterLevelPopup();
    }
  }

  // Guaranteed boss loot: rolls a random slot and prices it strictly above
  // whatever the player currently has equipped there, so it always resolves
  // as an upgrade through the normal handleItemDrop path below (never the
  // silent same-or-weaker discard normal monster drops can hit).
  function rollBossDrop() {
    const slot = EQUIP_SLOTS[Math.floor(Math.random() * EQUIP_SLOTS.length)];
    const current = getEquipBonus(slot);
    const value =
      slot === 'sword'
        ? Math.max(current + 2, Math.round(getTotalDmg() * 0.8 + 3))
        : Math.max(current + 4, Math.round(getTotalMaxHp() * 0.3 + 6));
    return { slot, value };
  }

  function winBossCombat() {
    const bossName = monster.name;
    const xpGain = Math.round(5 + monster.maxHp * 0.5);
    const bonusXp = Math.round(BOSS_BONUS_XP_BASE + depth * BOSS_BONUS_XP_PER_DEPTH + player.level * BOSS_BONUS_XP_PER_LEVEL);
    const growth = applyXpGain(player, xpGain + bonusXp);
    player.xp = growth.xp;
    player.level = growth.level;
    player.maxHp = growth.maxHp;
    player.dmg = growth.dmg;
    player.hp = growth.leveledUp ? getTotalMaxHp() : growth.hp;

    const drop = rollBossDrop();
    monster = null;
    combatIsBoss = false;
    hideCombatUI();
    fleeBtn.classList.remove('hidden');
    updateStatsUI();
    playBossVictorySound();

    const afterLevelPopup = () =>
      handleItemDrop(drop, () => showPopup(`+${bonusXp} BONUS XP!`, resumeExplore));

    showPopup(`${bossName} DEFEATED!`, () => {
      if (growth.leveledUp) {
        playLevelUpSound();
        showPopup(`LEVEL UP! LV ${player.level}`, afterLevelPopup);
      } else {
        afterLevelPopup();
      }
    });
  }

  // Same XP/level-up/guaranteed-drop shape as winBossCombat above, but with
  // a teleport-back epilogue instead of just resuming in place: the portal
  // tile is consumed (collapsed to a plain floor tile) and the player steps
  // back to wherever they entered the portal from, per the "on victory ...
  // teleport player back to previous maze position, portal tile removed"
  // rule. portalReturnPos is cleared here so attack()'s win dispatch stops
  // treating this fight as a portal fight.
  function winPortalCombat() {
    const bossName = monster.name;
    const xpGain = Math.round(5 + monster.maxHp * 0.5);
    const bonusXp = Math.round(BOSS_BONUS_XP_BASE + depth * BOSS_BONUS_XP_PER_DEPTH + player.level * BOSS_BONUS_XP_PER_LEVEL);
    const growth = applyXpGain(player, xpGain + bonusXp);
    player.xp = growth.xp;
    player.level = growth.level;
    player.maxHp = growth.maxHp;
    player.dmg = growth.dmg;
    player.hp = growth.leveledUp ? getTotalMaxHp() : growth.hp;

    const drop = rollBossDrop();
    monster = null;
    combatIsBoss = false;
    hideCombatUI();
    fleeBtn.classList.remove('hidden');
    updateStatsUI();
    playBossVictorySound();

    const returnPos = portalReturnPos;
    portalReturnPos = null;

    function teleportBack() {
      tiles.set(key(player.x, player.y), makeFloorTile(0, player.x, player.y));
      player.x = returnPos.x;
      player.y = returnPos.y;
      resumeExplore();
    }

    const afterLevelPopup = () =>
      handleItemDrop(drop, () =>
        showPopup(`+${bonusXp} BONUS XP!`, () => showPopup('THE PORTAL PULLS YOU BACK...', teleportBack))
      );

    showPopup(`${bossName} DEFEATED!`, () => {
      if (growth.leveledUp) {
        playLevelUpSound();
        showPopup(`LEVEL UP! LV ${player.level}`, afterLevelPopup);
      } else {
        afterLevelPopup();
      }
    });
  }

  // Auto-equips into an empty slot, upgrades an occupied slot only if the
  // dropped item is strictly stronger (announced with a popup), or discards
  // a same-or-weaker item silently - per the loot rules this game uses.
  function handleItemDrop(item, onDone) {
    const current = player.equipment[item.slot];

    if (!current) {
      player.equipment[item.slot] = item;
      healForEquipGain(item.slot, item.value);
      updateStatsUI();
      playItemSound();
      showItemPopup(item.slot, `${EQUIP_LABELS[item.slot]} found! +${item.value} ${EQUIP_STAT_LABEL[item.slot]}`, onDone);
      return;
    }

    if (item.value > current.value) {
      player.equipment[item.slot] = item;
      healForEquipGain(item.slot, item.value - current.value);
      updateStatsUI();
      playItemSound();
      showItemPopup(
        item.slot,
        `${EQUIP_LABELS[item.slot]} upgraded! ${current.value} -> ${item.value} ${EQUIP_STAT_LABEL[item.slot]}`,
        onDone
      );
      return;
    }

    onDone();
  }

  function resumeExplore() {
    mode = 'explore';
    render();
  }

  function grantTreasureChest() {
    bonusEncounterCount += 1;
    playChestSound();
    mode = 'popup'; // block movement for the whole opening animation
    playChestAnimation(() => {
      const hpGain = 10;
      const dmgGain = 2;
      player.maxHp += hpGain;
      player.hp = Math.min(getTotalMaxHp(), player.hp + hpGain);
      player.dmg += dmgGain;
      updateStatsUI();
      showPopup(`TREASURE CHEST! +${hpGain} MAX HP, +${dmgGain} DMG!`, resumeExplore);
    });
  }

  function grantHealthFountain() {
    bonusEncounterCount += 1;
    playFountainSound();
    render();
    drawEncounterSprite(drawFountainSprite);
    const healPct = 0.3 + Math.random() * 0.2; // 30-50% of max HP
    const healRoll = Math.max(1, Math.round(getTotalMaxHp() * healPct));
    const actualHeal = Math.min(healRoll, getTotalMaxHp() - player.hp);
    player.hp += actualHeal;
    updateStatsUI();
    const msg =
      actualHeal > 0
        ? `HEALTH FOUNTAIN! +${actualHeal} HP RESTORED!`
        : 'HEALTH FOUNTAIN! ALREADY AT FULL HP!';
    showPopup(msg, resumeExplore);
  }

  // Very rare (~0.4% per new tile, see ENCOUNTER_TYPES) and non-stacking -
  // maybeTriggerEncounter already guards against granting a second one
  // while player.hasResurrectionStone is true. Grants no stats; its whole
  // value is the one-time death save handled in handleDeath() below.
  function grantResurrectionStone() {
    bonusEncounterCount += 1;
    playResurrectionStoneSound();
    render();
    drawEncounterSprite(drawResurrectionStoneSprite);
    player.hasResurrectionStone = true;
    updateStatsUI();
    showPopup('STONE OF RESURRECTION! A second chance, should you fall...', resumeExplore);
  }

  function showPopup(text, onDone, duration = 1400) {
    const token = runToken;
    mode = 'popup';
    popupEl.classList.remove('popup-with-icon');
    popupEl.textContent = text;
    popupEl.classList.remove('hidden');
    setTimeout(() => {
      if (token !== runToken) return;
      popupEl.classList.add('hidden');
      onDone();
    }, duration);
  }

  // Same popup shell as showPopup, but with the dropped item's icon above
  // the text - used for the two loot-popup rules that actually show a
  // popup (an empty slot filled or an upgrade).
  function showItemPopup(slot, text, onDone, duration = 1800) {
    const token = runToken;
    mode = 'popup';
    popupEl.classList.add('popup-with-icon');
    popupEl.replaceChildren();
    const iconFrame = document.createElement('div');
    iconFrame.className = 'icon-frame';
    const icon = document.createElement('img');
    icon.src = EQUIP_ICONS[slot];
    icon.alt = EQUIP_LABELS[slot];
    iconFrame.appendChild(icon);
    const label = document.createElement('div');
    label.textContent = text;
    popupEl.append(iconFrame, label);
    popupEl.classList.remove('hidden');
    setTimeout(() => {
      if (token !== runToken) return;
      popupEl.classList.add('hidden');
      onDone();
    }, duration);
  }

  // ---------- game over / restart ----------

  // Called whenever player.hp has just hit 0, from either attack() or
  // flee() - offers the resurrection stone save (if carried) before
  // falling through to the normal game-over screen.
  function handleDeath() {
    if (player.hasResurrectionStone) {
      promptResurrection();
    } else {
      triggerGameOver();
    }
  }

  function promptResurrection() {
    mode = 'revive-prompt';
    hideCombatUI();
    reviveOverlay.classList.remove('hidden');
  }

  function declineResurrection() {
    reviveOverlay.classList.add('hidden');
    triggerGameOver();
  }

  // Consumes the stone, fully heals, and drops the player back into
  // explore mode at their current position/depth - whatever fight killed
  // them is over, win or lose, rather than resuming with 0 hp mid-combat.
  function acceptResurrection() {
    player.hasResurrectionStone = false;
    player.hp = getTotalMaxHp();
    monster = null;
    combatIsBoss = false;
    // Reviving out of a portal fight aborts it like any other fight - the
    // portal tile itself is left as-is (not consumed, not teleported back
    // through) so the player can walk back in for a rematch later.
    portalReturnPos = null;
    fleeBtn.classList.remove('hidden');
    reviveOverlay.classList.add('hidden');
    mode = 'explore';
    playReviveSound();
    updateStatsUI();
    render();
  }

  function triggerGameOver() {
    playGameOverSound();
    if (depth > bestDepth) {
      bestDepth = depth;
      localStorage.setItem('pixelMazeBestDepth', String(bestDepth));
    }
    mode = 'gameover';
    hideCombatUI();
    gameoverDepth.textContent = `YOU REACHED DEPTH: ${depth}`;
    gameoverOverlay.classList.remove('hidden');
    updateStatsUI();
  }

  function resetGame() {
    runToken += 1; // invalidate any in-flight animation/popup timers

    player.x = 0;
    player.y = 0;
    player.hp = 20;
    player.maxHp = 20;
    player.dmg = 3;
    player.xp = 0;
    player.level = 1;
    player.equipment = { sword: null, shield: null, armor: null };
    player.hasResurrectionStone = false;

    depth = 0;
    monster = null;
    mode = 'explore';
    bonusEncounterCount = 0;
    stepsSinceRegen = 0;
    combatAnim = null;
    combatBusy = false;
    combatIsBoss = false;
    portalReturnPos = null;
    nextBossCheckpointNumber = 1;
    fleeBtn.classList.remove('hidden');

    tiles.clear();
    visited.clear();
    visited.add(key(0, 0));

    gameoverOverlay.classList.add('hidden');
    reviveOverlay.classList.add('hidden');
    combatButtons.classList.add('hidden');
    popupEl.classList.add('hidden');
    popupEl.classList.remove('popup-with-icon');
    closeEquipPanel();

    ensureNotBoxedIn(player.x, player.y);
    updateStatsUI();
    render();
  }

  // ---------- input ----------

  // Shared by the keyboard handler and the touch D-pad below, so both
  // input sources drive the exact same step/encounter logic.
  function tryMove(dx, dy) {
    if (mode !== 'explore') return;

    const nx = player.x + dx;
    const ny = player.y + dy;

    const steppedTile = getTile(nx, ny);
    if (steppedTile.blocking) return;

    const prevX = player.x;
    const prevY = player.y;
    player.x = nx;
    player.y = ny;
    depth += 1;
    ensureNotBoxedIn(player.x, player.y);

    stepsSinceRegen += 1;
    if (stepsSinceRegen >= REGEN_INTERVAL) {
      stepsSinceRegen = 0;
      if (player.hp < getTotalMaxHp()) {
        player.hp = Math.min(getTotalMaxHp(), player.hp + 1);
      }
    }

    const k = key(nx, ny);
    const isNewTile = !visited.has(k);
    visited.add(k);

    updateStatsUI();
    render();
    playMoveSound();

    // Stepping onto a portal tile takes priority over everything else that
    // step - it's a deliberate, spatially-rare object rather than a per-
    // step probability roll, so once the player is standing on one the
    // fight is unconditional.
    if (steppedTile.kind === 'portal') {
      startPortalEncounter({ x: prevX, y: prevY });
      return;
    }

    // Boss checkpoints are keyed to depth (this game's step counter), not
    // to newly-explored tiles, so they fire the moment depth reaches the
    // threshold regardless of isNewTile - and take priority over a normal
    // encounter that step.
    const pendingBoss = getPendingBossDef();
    if (depth >= pendingBoss.atDepth) {
      advanceBossCheckpoint();
      startBossEncounter(pendingBoss);
      return;
    }

    if (isNewTile) {
      maybeTriggerEncounter();
    }
  }

  window.addEventListener('keydown', (e) => {
    if (equipPanelOpen) {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        closeEquipPanel();
      }
      return;
    }

    const move = KEY_MOVES[e.key];

    if (mode === 'start' && (e.key === 'Enter' || move)) {
      e.preventDefault();
      startGame();
      if (!move) return;
    }

    if (!move) return;
    e.preventDefault();

    tryMove(move[0], move[1]);
  });

  // D-pad buttons only render while mode === 'explore' (see updateStatsUI),
  // and are covered by the equip/start/gameover overlays otherwise, so
  // tryMove's own mode check is all the guarding they need. Movement
  // repeats on hold (like OS key-repeat does for the keyboard) rather than
  // requiring a tap per tile, since tap-only would make maze traversal
  // tedious on a touchscreen.
  const DPAD_REPEAT_DELAY = 350;
  const DPAD_REPEAT_INTERVAL = 140;

  function bindDpadButton(btn, dx, dy) {
    let repeatTimer = null;
    let repeatInterval = null;

    function stop() {
      clearTimeout(repeatTimer);
      clearInterval(repeatInterval);
      repeatTimer = null;
      repeatInterval = null;
    }

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      tryMove(dx, dy);
      stop();
      repeatTimer = setTimeout(() => {
        repeatInterval = setInterval(() => tryMove(dx, dy), DPAD_REPEAT_INTERVAL);
      }, DPAD_REPEAT_DELAY);
    });

    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('pointerleave', stop);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindDpadButton(dpadUpBtn, 0, -1);
  bindDpadButton(dpadDownBtn, 0, 1);
  bindDpadButton(dpadLeftBtn, -1, 0);
  bindDpadButton(dpadRightBtn, 1, 0);

  attackBtn.addEventListener('click', attack);
  fleeBtn.addEventListener('click', flee);
  restartBtn.addEventListener('click', () => {
    playButtonSound();
    resetGame();
  });
  reviveYesBtn.addEventListener('click', () => {
    playButtonSound();
    acceptResurrection();
  });
  reviveNoBtn.addEventListener('click', () => {
    playButtonSound();
    declineResurrection();
  });
  startBtn.addEventListener('click', () => {
    startGame();
  });
  muteBtn.addEventListener('click', toggleSound);
  equipBtn.addEventListener('click', () => {
    playButtonSound();
    openEquipPanel();
  });
  equipCloseBtn.addEventListener('click', () => {
    playButtonSound();
    closeEquipPanel();
  });
  equipOverlay.addEventListener('click', (e) => {
    if (e.target === equipOverlay) closeEquipPanel();
  });

  // ---------- init ----------

  function boot() {
    visited.add(key(0, 0));
    ensureNotBoxedIn(player.x, player.y);
    updateStatsUI();
    render();
  }

  // Preload sprite assets before the first render so there's no flicker or
  // missing tiles; if a file fails to load for some reason, still boot
  // rather than leaving the page stuck.
  loadTileAssets()
    .then(boot)
    .catch((err) => {
      console.error('Sprite assets failed to load:', err);
      boot();
    });

  window.__debug = {
    player,
    startCombat,
    startBossEncounter,
    getPendingBossDef,
    advanceBossCheckpoint,
    resetGame,
    attack,
    getTotalDmg,
    getTotalMaxHp,
    getBiomeDef,
    openEquipPanel,
    closeEquipPanel,
    handleDeath,
    acceptResurrection,
    declineResurrection,
    grantResurrectionStone,
    startPortalEncounter,
    jumpDepth(d) {
      depth = d;
      updateStatsUI();
      render();
    },
    placePortal(dx = 1, dy = 0) {
      const x = player.x + dx;
      const y = player.y + dy;
      tiles.set(key(x, y), { blocking: false, kind: 'portal' });
      render();
      return { x, y };
    },
    get mode() { return mode; },
    get monster() { return monster; },
    get depth() { return depth; },
  };
})();
