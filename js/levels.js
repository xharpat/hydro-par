import { COLS, ROWS, DIR_VEC, oppositePort, PIPE_TYPES, MODIFIERS } from './constants.js';
import { makeTile, minTapsToMatch, getMoveCost, channelSignature } from './pipes.js';
import { computeFlowPlan } from './simulation.js';

/**
 * Helper to create an empty 8x10 grid and place tiles cleanly.
 * Each tile spec: [col, row, type, targetRot, startRot, modifier?, rotStep?]
 */
function buildLevel(meta, placements) {
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  let par = 0;

  for (const item of placements) {
    const [c, r, type, targetRot, startRot, modifier = MODIFIERS.STANDARD, rotStep] = item;
    const tile = makeTile({
      type,
      rot: startRot,
      targetRot,
      modifier,
      rotStep,
    });
    grid[r][c] = tile;
    par += minTapsToMatch(tile, startRot, targetRot) * getMoveCost(tile);
  }

  return {
    ...meta,
    grid,
    par,
  };
}

/**
 * Places harmless decoy pipes on empty cells that are NOT on the solved path.
 * They make visual path-reading dramatically harder without changing Par or causing leaks
 * (in the solved state, water never enters them!).
 */
function generateDecoyPlacements(occupiedKeys, count, rng = Math.random) {
  const decoyTypes = [
    PIPE_TYPES.STRAIGHT,
    PIPE_TYPES.ELBOW90,
    PIPE_TYPES.BEND45,
    PIPE_TYPES.BEND45_M,
    PIPE_TYPES.TEE,
    PIPE_TYPES.CROSS,
    PIPE_TYPES.CAP,
  ];
  const empties = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (!occupiedKeys.has(`${c},${r}`)) empties.push([c, r]);
    }
  }
  // Shuffle empties
  for (let i = empties.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [empties[i], empties[j]] = [empties[j], empties[i]];
  }
  const out = [];
  for (let i = 0; i < Math.min(count, empties.length); i++) {
    const [c, r] = empties[i];
    const type = decoyTypes[Math.floor(rng() * decoyTypes.length)];
    const rotStep = (type === PIPE_TYPES.STRAIGHT || type === PIPE_TYPES.BEND45 || type === PIPE_TYPES.BEND45_M || type === PIPE_TYPES.CAP) ? 1 : 2;
    const rot = (Math.floor(rng() * (8 / rotStep)) * rotStep) & 7;
    const modifier = rng() < 0.2 ? MODIFIERS.RUSTED : MODIFIERS.STANDARD;
    // targetRot === startRot so decoys contribute 0 to Par!
    out.push([c, r, type, rot, rot, modifier, rotStep]);
  }
  return out;
}

/**
 * Deterministic PRNG so handcrafted sector decoys are consistent every reload.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 6 handcrafted progressive levels with decoy pipes, tight routing,
 * 45° bends, Dead-End Caps, Over/Under Bridges, Rusted Pipes, and Pressure Gauges!
 */
export const HANDCRAFTED_LEVELS = [
  // ── Level 1: First Flow (Warm-up + light decoys) ─────────────────────
  {
    id: 1,
    name: 'Sector 01 — First Flow',
    hint: 'Ignore unused decoy pipes! Route cleanly from the supply valve to the bottom tank.',
    supplyCol: 3,
    tanks: [{ col: 4, label: 'MAIN' }],
    decoyCount: 10,
    decoySeed: 101,
    placements: [
      [3, 0, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [3, 1, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [3, 2, PIPE_TYPES.ELBOW90,  0, 6, MODIFIERS.STANDARD, 2],
      [4, 2, PIPE_TYPES.ELBOW90,  4, 2, MODIFIERS.STANDARD, 2],
      [4, 3, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [4, 4, PIPE_TYPES.ELBOW90,  0, 0, MODIFIERS.LOCKED, 2],
      [5, 4, PIPE_TYPES.ELBOW90,  4, 6, MODIFIERS.STANDARD, 2],
      [5, 5, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [5, 6, PIPE_TYPES.ELBOW90,  6, 4, MODIFIERS.STANDARD, 2],
      [4, 6, PIPE_TYPES.ELBOW90,  2, 0, MODIFIERS.STANDARD, 2],
      [4, 7, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [4, 8, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [4, 9, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
    ],
  },

  // ── Level 2: Forty-Five (45° bends + 18 decoys) ──────────────────────
  {
    id: 2,
    name: 'Sector 02 — Forty-Five',
    hint: '45° bends use 8 orientations. Watch out for decoy diagonal pipes cluttering the slate!',
    supplyCol: 2,
    tanks: [{ col: 5, label: 'MAIN' }],
    decoyCount: 18,
    decoySeed: 202,
    placements: [
      [2, 0, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [2, 1, PIPE_TYPES.BEND45,   0, 5, MODIFIERS.STANDARD, 1],
      [3, 2, PIPE_TYPES.STRAIGHT, 3, 0, MODIFIERS.STANDARD, 1],
      [4, 3, PIPE_TYPES.BEND45_M, 7, 4, MODIFIERS.STANDARD, 1],
      [4, 4, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [4, 5, PIPE_TYPES.ELBOW90,  0, 4, MODIFIERS.STANDARD, 2],
      [5, 5, PIPE_TYPES.ELBOW90,  4, 0, MODIFIERS.STANDARD, 2],
      [5, 6, PIPE_TYPES.BEND45_M, 0, 5, MODIFIERS.STANDARD, 1],
      [4, 7, PIPE_TYPES.BEND45,   1, 6, MODIFIERS.STANDARD, 1],
      [4, 8, PIPE_TYPES.BEND45,   0, 5, MODIFIERS.STANDARD, 1],
      [5, 9, PIPE_TYPES.BEND45_M, 7, 4, MODIFIERS.STANDARD, 1],
    ],
  },

  // ── Level 3: Seal the Branch (Tees + Caps + 20 decoys) ───────────────
  {
    id: 3,
    name: 'Sector 03 — Seal the Branch',
    hint: 'Every Tee branch must be sealed with a Dead-End Cap. Decoy caps are scattered to fool you!',
    supplyCol: 3,
    tanks: [{ col: 3, label: 'MAIN' }],
    decoyCount: 20,
    decoySeed: 303,
    placements: [
      [3, 0, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [3, 1, PIPE_TYPES.TEE,      0, 4, MODIFIERS.STANDARD, 2],
      [4, 1, PIPE_TYPES.STRAIGHT, 2, 0, MODIFIERS.STANDARD, 2],
      [5, 1, PIPE_TYPES.CAP,      6, 2, MODIFIERS.STANDARD, 1],
      [3, 2, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [3, 3, PIPE_TYPES.TEE,      4, 0, MODIFIERS.STANDARD, 2],
      [2, 3, PIPE_TYPES.CAP,      2, 6, MODIFIERS.STANDARD, 1],
      [3, 4, PIPE_TYPES.ELBOW90,  6, 2, MODIFIERS.STANDARD, 2],
      [2, 4, PIPE_TYPES.ELBOW90,  2, 6, MODIFIERS.STANDARD, 2],
      [2, 5, PIPE_TYPES.TEE,      0, 4, MODIFIERS.STANDARD, 2],
      [3, 5, PIPE_TYPES.ELBOW90,  4, 0, MODIFIERS.STANDARD, 2],
      [2, 6, PIPE_TYPES.CAP,      0, 4, MODIFIERS.STANDARD, 1],
      [3, 6, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [3, 7, PIPE_TYPES.TEE,      0, 4, MODIFIERS.STANDARD, 2],
      [4, 7, PIPE_TYPES.CAP,      6, 3, MODIFIERS.STANDARD, 1],
      [3, 8, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [3, 9, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
    ],
  },

  // ── Level 4: Over / Under (Bridge + 2 Tanks + 22 decoys) ─────────────
  {
    id: 4,
    name: 'Sector 04 — Over / Under',
    hint: 'Cross the Over/Under Bridge without mixing streams to fill BOTH tanks through the clutter.',
    supplyCol: 3,
    tanks: [
      { col: 3, label: 'MAIN' },
      { col: 5, label: 'SUB' },
    ],
    decoyCount: 22,
    decoySeed: 404,
    placements: [
      [3, 0, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [3, 1, PIPE_TYPES.TEE,      4, 0, MODIFIERS.STANDARD, 2],

      // MAIN stream (col 3 straight down through BRIDGE vertical channel)
      [3, 2, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [3, 3, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [3, 4, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [3, 5, PIPE_TYPES.BRIDGE,   0, 0, MODIFIERS.LOCKED, 2],
      [3, 6, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [3, 7, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [3, 8, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [3, 9, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],

      // SUB stream (west loop across bridge horizontal channel to Tank col 5)
      [2, 1, PIPE_TYPES.STRAIGHT, 2, 0, MODIFIERS.STANDARD, 2],
      [1, 1, PIPE_TYPES.ELBOW90,  2, 6, MODIFIERS.STANDARD, 2],
      [1, 2, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [1, 3, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [1, 4, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [1, 5, PIPE_TYPES.ELBOW90,  0, 4, MODIFIERS.STANDARD, 2],
      [2, 5, PIPE_TYPES.STRAIGHT, 2, 0, MODIFIERS.STANDARD, 2],
      [4, 5, PIPE_TYPES.STRAIGHT, 2, 0, MODIFIERS.STANDARD, 2],
      [5, 5, PIPE_TYPES.ELBOW90,  4, 0, MODIFIERS.STANDARD, 2],
      [5, 6, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [5, 7, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [5, 8, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [5, 9, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
    ],
  },

  // ── Level 5: Heavy Iron (Rusted Pipes + Cross + 24 decoys) ───────────
  {
    id: 5,
    name: 'Sector 05 — Heavy Iron',
    hint: 'Rusted pipes cost 2 moves per turn! Plan every Cross Junction & Dead-End Cap before tapping.',
    supplyCol: 4,
    tanks: [{ col: 4, label: 'MAIN' }],
    decoyCount: 24,
    decoySeed: 505,
    placements: [
      [4, 0, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [4, 1, PIPE_TYPES.ELBOW90,  6, 2, MODIFIERS.RUSTED, 2],
      [3, 1, PIPE_TYPES.ELBOW90,  2, 6, MODIFIERS.STANDARD, 2],
      [3, 2, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [3, 3, PIPE_TYPES.ELBOW90,  0, 4, MODIFIERS.RUSTED, 2],
      [4, 3, PIPE_TYPES.CROSS,    0, 0, MODIFIERS.LOCKED, 2],
      [5, 3, PIPE_TYPES.STRAIGHT, 2, 0, MODIFIERS.STANDARD, 2],
      [6, 3, PIPE_TYPES.CAP,      6, 2, MODIFIERS.STANDARD, 1],
      [4, 2, PIPE_TYPES.CAP,      4, 1, MODIFIERS.RUSTED, 1],
      [4, 4, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.RUSTED, 2],
      [4, 5, PIPE_TYPES.ELBOW90,  0, 4, MODIFIERS.STANDARD, 2],
      [5, 5, PIPE_TYPES.ELBOW90,  4, 0, MODIFIERS.STANDARD, 2],
      [5, 6, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [5, 7, PIPE_TYPES.ELBOW90,  6, 2, MODIFIERS.RUSTED, 2],
      [4, 7, PIPE_TYPES.ELBOW90,  2, 6, MODIFIERS.STANDARD, 2],
      [4, 8, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [4, 9, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
    ],
  },

  // ── Level 6: Full Pressure (All mechanics + 28 decoys!) ──────────────
  {
    id: 6,
    name: 'Sector 06 — Full Pressure',
    hint: 'Master Sector: Pressurize BOTH Gauges, fill BOTH Tanks, seal every branch, and beat Par!',
    supplyCol: 3,
    tanks: [
      { col: 2, label: 'MAIN' },
      { col: 5, label: 'SUB' },
    ],
    decoyCount: 28,
    decoySeed: 606,
    placements: [
      [3, 0, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [3, 1, PIPE_TYPES.TEE,      0, 4, MODIFIERS.RUSTED, 2],
      // Left branch down to Main Tank (col 2) with Gauge 1
      [3, 2, PIPE_TYPES.BEND45_M, 0, 5, MODIFIERS.STANDARD, 1],
      [2, 3, PIPE_TYPES.BEND45,   1, 6, MODIFIERS.GAUGE, 1],
      [2, 4, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
      [2, 5, PIPE_TYPES.TEE,      4, 0, MODIFIERS.STANDARD, 2],
      [1, 5, PIPE_TYPES.CAP,      2, 6, MODIFIERS.STANDARD, 1],
      [2, 6, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [2, 7, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.RUSTED, 2],
      [2, 8, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [2, 9, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],

      // Right branch across to Sub Tank (col 5) with Gauge 2
      [4, 1, PIPE_TYPES.STRAIGHT, 2, 0, MODIFIERS.STANDARD, 2],
      [5, 1, PIPE_TYPES.ELBOW90,  4, 0, MODIFIERS.STANDARD, 2],
      [5, 2, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.GAUGE, 2],
      [5, 3, PIPE_TYPES.TEE,      0, 4, MODIFIERS.STANDARD, 2],
      [6, 3, PIPE_TYPES.CAP,      6, 3, MODIFIERS.STANDARD, 1],
      [5, 4, PIPE_TYPES.STRAIGHT, 0, 0, MODIFIERS.LOCKED, 2],
      [5, 5, PIPE_TYPES.BEND45,   0, 5, MODIFIERS.STANDARD, 1],
      [6, 6, PIPE_TYPES.BEND45_M, 7, 4, MODIFIERS.STANDARD, 1],
      [6, 7, PIPE_TYPES.BEND45_M, 0, 5, MODIFIERS.RUSTED, 1],
      [5, 8, PIPE_TYPES.BEND45,   1, 6, MODIFIERS.STANDARD, 1],
      [5, 9, PIPE_TYPES.STRAIGHT, 0, 2, MODIFIERS.STANDARD, 2],
    ],
  },
];

export function instantiateHandcraftedLevel(index) {
  const def = HANDCRAFTED_LEVELS[index];
  const occupied = new Set(def.placements.map((p) => `${p[0]},${p[1]}`));
  const rng = mulberry32(def.decoySeed || (index + 1) * 997);
  const decoys = generateDecoyPlacements(occupied, def.decoyCount || 0, rng);

  return buildLevel(
    {
      id: def.id,
      name: def.name,
      hint: def.hint,
      supplyCol: def.supplyCol,
      tanks: def.tanks.map((t) => ({ ...t })),
      isProcedural: false,
    },
    [...def.placements, ...decoys]
  );
}

/**
 * Finds a pipe type and targetRot matching a pair of ports [pIn, pOut].
 */
function resolvePipeForPorts(pIn, pOut) {
  const diff = (pOut - pIn + 8) & 7;
  if (diff === 4) {
    return { type: PIPE_TYPES.STRAIGHT, rot: pIn, rotStep: (pIn % 2 === 0) ? 2 : 1 };
  }
  if (diff === 2) {
    return { type: PIPE_TYPES.ELBOW90, rot: pIn, rotStep: 2 };
  }
  if (diff === 6) {
    return { type: PIPE_TYPES.ELBOW90, rot: pOut, rotStep: 2 };
  }
  if (diff === 3) {
    return { type: PIPE_TYPES.BEND45, rot: pIn, rotStep: 1 };
  }
  if (diff === 5) {
    return { type: PIPE_TYPES.BEND45_M, rot: pIn, rotStep: 1 };
  }
  return null;
}

const DIFFICULTY_CFG = {
  easy: { label: 'EASY', minLen: 14, maxBranches: 2, decoys: 20, rustProb: 0.26, lockProb: 0.15, gauges: 1, minPar: 10 },
  hard: { label: 'HARD', minLen: 17, maxBranches: 3, decoys: 30, rustProb: 0.34, lockProb: 0.10, gauges: 1, minPar: 14 },
  expert: { label: 'EXPERT', minLen: 21, maxBranches: 4, decoys: 42, rustProb: 0.42, lockProb: 0.08, gauges: 2, minPar: 22 },
};

/**
 * Procedural Level Generator with difficulty scaling:
 * Builds a guaranteed-valid winding path with Dead-End Cap branches, Pressure Gauge(s),
 * Rusted Pipes, and harmless Decoy pipes so Par is always guaranteed solvable!
 */
export function generateProceduralLevel(seedId = Date.now(), difficulty = 'hard') {
  const cfg = DIFFICULTY_CFG[difficulty] || DIFFICULTY_CFG.hard;

  for (let attempt = 0; attempt < 120; attempt++) {
    const supplyCol = 1 + Math.floor(Math.random() * (COLS - 2));
    const tankCol = 1 + Math.floor(Math.random() * (COLS - 2));

    const path = [];
    const used = new Set();
    let c = supplyCol;
    let r = 0;
    path.push({ c, r });
    used.add(`${c},${r}`);

    let ok = true;
    let guard = 0;
    while ((c !== tankCol || r !== ROWS - 1) && guard++ < 95) {
      const candidates = [];
      const rowLeft = (ROWS - 1) - r;
      const colDiff = tankCol - c;

      if (r < ROWS - 1) candidates.push({ dc: 0, dr: 1, w: difficulty === 'easy' ? 2.1 : difficulty === 'hard' ? 1.8 : 1.35 });
      if (r > 0 && r < ROWS - 1) {
        if (colDiff > 0 && c < COLS - 1) candidates.push({ dc: 1, dr: 0, w: 2.3 });
        if (colDiff < 0 && c > 0) candidates.push({ dc: -1, dr: 0, w: 2.3 });
        // Stronger sideways meandering on hard/expert
        const wander = difficulty === 'expert' ? 2.6 : difficulty === 'hard' ? 1.8 : 1.3;
        if (c > 0 && Math.random() < (difficulty === 'expert' ? 0.65 : 0.45)) candidates.push({ dc: -1, dr: 0, w: wander });
        if (c < COLS - 1 && Math.random() < (difficulty === 'expert' ? 0.65 : 0.45)) candidates.push({ dc: 1, dr: 0, w: wander });
      }
      if (r === ROWS - 1 && colDiff !== 0) {
        candidates.push({ dc: Math.sign(colDiff), dr: 0, w: 5 });
      }

      const valid = candidates.filter((m) => {
        const nc = c + m.dc;
        const nr = r + m.dr;
        if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) return false;
        if (used.has(`${nc},${nr}`)) return false;
        if (nr === ROWS - 1 && Math.abs(nc - tankCol) > 0 && rowLeft <= 1) {
          return Math.abs(nc - tankCol) < Math.abs(c - tankCol);
        }
        return true;
      });

      if (valid.length === 0) {
        ok = false;
        break;
      }

      const totalW = valid.reduce((s, m) => s + m.w, 0);
      let pick = Math.random() * totalW;
      let chosen = valid[0];
      for (const m of valid) {
        pick -= m.w;
        if (pick <= 0) { chosen = m; break; }
      }
      c += chosen.dc;
      r += chosen.dr;
      path.push({ c, r });
      used.add(`${c},${r}`);
    }

    if (!ok || path.length < cfg.minLen) continue;

    const placements = [];
    const dirBetween = (a, b) => {
      const dc = b.c - a.c;
      const dr = b.r - a.r;
      return DIR_VEC.findIndex((v) => v.dc === dc && v.dr === dr);
    };

    const gaugeIndices = new Set();
    if (cfg.gauges >= 1) {
      gaugeIndices.add(Math.floor(path.length * 0.35));
    }
    if (cfg.gauges >= 2) {
      gaugeIndices.add(Math.floor(path.length * 0.7));
    }
    let branchesAdded = 0;

    for (let i = 0; i < path.length; i++) {
      const cur = path[i];
      const pIn = i === 0 ? 0 : oppositePort(dirBetween(path[i - 1], cur));
      const pOut = i === path.length - 1 ? 4 : dirBetween(cur, path[i + 1]);

      const spec = resolvePipeForPorts(pIn, pOut);
      if (!spec) { ok = false; break; }

      let modifier = MODIFIERS.STANDARD;
      if (gaugeIndices.has(i)) {
        modifier = MODIFIERS.GAUGE;
      } else if (i > 0 && i < path.length - 1 && Math.random() < cfg.lockProb) {
        modifier = MODIFIERS.LOCKED;
      } else if (Math.random() < cfg.rustProb) {
        modifier = MODIFIERS.RUSTED;
      }

      if (
        branchesAdded < cfg.maxBranches &&
        i >= 1 &&
        i <= path.length - 2 &&
        spec.type === PIPE_TYPES.STRAIGHT &&
        spec.rot % 2 === 0 &&
        modifier !== MODIFIERS.LOCKED &&
        modifier !== MODIFIERS.GAUGE
      ) {
        const sidePort = Math.random() < 0.5 ? 2 : 6;
        const vec = DIR_VEC[sidePort];
        const bc = cur.c + vec.dc;
        const br = cur.r + vec.dr;
        if (bc >= 0 && bc < COLS && br >= 0 && br < ROWS && !used.has(`${bc},${br}`)) {
          const teeRot = sidePort === 2 ? 0 : 4;
          placements.push([cur.c, cur.r, PIPE_TYPES.TEE, teeRot, teeRot, modifier, 2]);
          placements.push([bc, br, PIPE_TYPES.CAP, oppositePort(sidePort), oppositePort(sidePort), MODIFIERS.STANDARD, 1]);
          used.add(`${bc},${br}`);
          branchesAdded++;
          continue;
        }
      }

      placements.push([cur.c, cur.r, spec.type, spec.rot, spec.rot, modifier, spec.rotStep]);
    }

    if (!ok) continue;

    // Add decoy pipes outside the solved path
    const decoys = generateDecoyPlacements(used, cfg.decoys);
    const allSolved = [...placements, ...decoys];

    const solvedLevel = buildLevel(
      {
        id: 'R',
        name: `${cfg.label} Sector — #${String(seedId % 1000).padStart(3, '0')}`,
        hint: `${cfg.label} Mode: ${cfg.decoys} decoys, ${branchesAdded} branch cap(s), ${gaugeIndices.size} gauge(s). Beat Par!`,
        supplyCol,
        tanks: [{ col: tankCol, label: 'MAIN' }],
        isProcedural: true,
      },
      allSolved
    );

    const check = computeFlowPlan(solvedLevel.grid, solvedLevel);
    if (!check.won) continue;

    // Scramble unlocked path tiles aggressively
    const scrambledPlacements = placements.map((p) => {
      const [col, row, type, targetRot, , modifier, rotStep] = p;
      if (modifier === MODIFIERS.LOCKED) {
        return [col, row, type, targetRot, targetRot, modifier, rotStep];
      }
      const step = rotStep ?? 2;
      const tempTile = makeTile({ type, rot: targetRot, targetRot, modifier, rotStep: step });
      const targetSig = channelSignature(tempTile, targetRot);
      let startRot = targetRot;
      const tries = 1 + Math.floor(Math.random() * 4);
      for (let t = 1; t <= tries; t++) {
        const cand = (targetRot + t * step) & 7;
        if (channelSignature(tempTile, cand) !== targetSig) {
          startRot = cand;
        }
      }
      return [col, row, type, targetRot, startRot, modifier, step];
    });

    const finalLevel = buildLevel(
      {
        id: 'R',
        name: `${cfg.label} Sector — #${String(seedId % 1000).padStart(3, '0')}`,
        hint: `${cfg.label} Mode: ${cfg.decoys} decoys, ${branchesAdded} branch cap(s), ${gaugeIndices.size} gauge(s). Beat Par!`,
        supplyCol,
        tanks: [{ col: tankCol, label: 'MAIN' }],
        isProcedural: true,
      },
      [...scrambledPlacements, ...decoys]
    );

    if (finalLevel.par >= cfg.minPar) {
      return finalLevel;
    }
  }

  return instantiateHandcraftedLevel(5);
}
