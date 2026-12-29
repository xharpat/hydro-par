import { COLS, ROWS, DIR_VEC, oppositePort, PIPE_TYPES, MODIFIERS } from './constants.js';
import { getChannelsAt, getChannelIndexForPort, getPortsAt } from './pipes.js';

/**
 * Checks whether a single port on tile (c, r) is matched to:
 * - The Top Supply Valve
 * - A Bottom Collection Tank (or secondary sub-tank)
 * - A matching opposite port on the neighbor tile
 */
export function isPortMatched(grid, levelMeta, c, r, port) {
  const { dc, dr } = DIR_VEC[port];
  const nc = c + dc;
  const nr = r + dr;

  // Connected to top supply valve?
  if (nr === -1 && nc === levelMeta.supplyCol && port === 0) {
    return true;
  }

  // Connected to any bottom tank?
  if (nr === ROWS && port === 4 && levelMeta.tanks.some((t) => t.col === nc)) {
    return true;
  }

  // Out of bounds elsewhere -> open leak risk
  if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) {
    return false;
  }

  const neighbor = grid[nr][nc];
  if (!neighbor) return false;
  const opp = oppositePort(port);
  return getChannelIndexForPort(neighbor, opp) !== -1;
}

/**
 * Counts how many ports across the entire board are currently open (unmatched).
 */
export function countOpenPorts(grid, levelMeta) {
  let open = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const tile = grid[r][c];
      if (!tile) continue;
      for (const p of getPortsAt(tile)) {
        if (!isPortMatched(grid, levelMeta, c, r, p)) {
          open++;
        }
      }
    }
  }
  return open;
}

/**
 * Precomputes the complete step-by-step pressurized water wavefront (BFS)
 * from the Top Supply Valve through all connected pipe channels.
 *
 * Returns:
 * {
 *   waves: Array<Array<{ c, r, channelIndex, entryPort, exitPorts }>>,
 *   leaks: Array<{ c, r, port, waveIndex }>,
 *   tanksReached: Array<{ col, waveIndex }>,
 *   gaugesReached: Array<{ c, r, waveIndex }>,
 *   allGaugesCount: number,
 *   won: boolean,
 * }
 */
export function computeFlowPlan(grid, levelMeta) {
  const visited = new Set(); // key: `${c},${r},${channelIndex}`
  const waves = [];
  const leaks = [];
  const tanksReachedMap = new Map();
  const gaugesReachedMap = new Map();

  let allGaugesCount = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (grid[r][c]?.modifier === MODIFIERS.GAUGE) allGaugesCount++;
    }
  }

  // Starting entry from Top Supply Valve into (supplyCol, 0) via port N (0)
  const startCol = levelMeta.supplyCol;
  const startTile = grid[0]?.[startCol];
  if (!startTile || getChannelIndexForPort(startTile, 0) === -1) {
    leaks.push({ c: startCol, r: -1, port: 4, waveIndex: 0 });
    return {
      waves,
      leaks,
      tanksReached: [],
      gaugesReached: [],
      allGaugesCount,
      won: false,
    };
  }

  let frontier = [{ c: startCol, r: 0, entryPort: 0 }];
  let waveIndex = 0;

  while (frontier.length > 0 && waveIndex < 200) {
    const currentWave = [];
    const nextFrontier = [];

    for (const item of frontier) {
      const { c, r, entryPort } = item;
      const tile = grid[r]?.[c];
      if (!tile) continue;

      const chIdx = getChannelIndexForPort(tile, entryPort);
      if (chIdx === -1) continue;

      const key = `${c},${r},${chIdx}`;
      if (visited.has(key)) continue;
      visited.add(key);

      const channels = getChannelsAt(tile);
      const exitPorts = channels[chIdx].filter((p) => p !== entryPort);

      currentWave.push({ c, r, channelIndex: chIdx, entryPort, exitPorts });

      if (tile.modifier === MODIFIERS.GAUGE) {
        const gKey = `${c},${r}`;
        if (!gaugesReachedMap.has(gKey)) {
          gaugesReachedMap.set(gKey, { c, r, waveIndex });
        }
      }

      // A Dead-End Cap simply seals the line — no exits, no leak
      if (tile.type === PIPE_TYPES.CAP) continue;

      for (const p of exitPorts) {
        const { dc, dr } = DIR_VEC[p];
        const nc = c + dc;
        const nr = r + dr;

        // Reached supply valve backflow (sealed supply)
        if (nr === -1 && nc === levelMeta.supplyCol && p === 0) {
          continue;
        }

        // Reached a bottom collection tank?
        if (nr === ROWS && p === 4 && levelMeta.tanks.some((t) => t.col === nc)) {
          if (!tanksReachedMap.has(nc)) {
            tanksReachedMap.set(nc, { col: nc, waveIndex });
          }
          continue;
        }

        // Out of bounds elsewhere -> leak!
        if (nc < 0 || nc >= COLS || nr < 0 || nr >= ROWS) {
          leaks.push({ c, r, port: p, waveIndex });
          continue;
        }

        const neighbor = grid[nr][nc];
        if (!neighbor) {
          leaks.push({ c, r, port: p, waveIndex });
          continue;
        }

        const opp = oppositePort(p);
        const nChIdx = getChannelIndexForPort(neighbor, opp);
        if (nChIdx === -1) {
          leaks.push({ c, r, port: p, waveIndex });
          continue;
        }

        const nKey = `${nc},${nr},${nChIdx}`;
        if (!visited.has(nKey)) {
          nextFrontier.push({ c: nc, r: nr, entryPort: opp });
        }
      }
    }

    if (currentWave.length > 0) {
      waves.push(currentWave);
      waveIndex++;
    }
    frontier = nextFrontier;
  }

  const tanksReached = Array.from(tanksReachedMap.values());
  const gaugesReached = Array.from(gaugesReachedMap.values());
  const allTanksFilled = levelMeta.tanks.every((t) => tanksReachedMap.has(t.col));
  const allGaugesFilled = gaugesReached.length === allGaugesCount;
  const won = leaks.length === 0 && allTanksFilled && allGaugesFilled;

  return {
    waves,
    leaks,
    tanksReached,
    gaugesReached,
    allGaugesCount,
    won,
  };
}
