export const COLS = 8;
export const ROWS = 10;

// 8-directional compass ports:
// 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW
export const DIR_NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export const DIR_VEC = [
  { dc: 0, dr: -1 },  // 0: N
  { dc: 1, dr: -1 },  // 1: NE
  { dc: 1, dr: 0 },   // 2: E
  { dc: 1, dr: 1 },   // 3: SE
  { dc: 0, dr: 1 },   // 4: S
  { dc: -1, dr: 1 },  // 5: SW
  { dc: -1, dr: 0 },  // 6: W
  { dc: -1, dr: -1 }, // 7: NW
];

// Normalized endpoint coordinates relative to a tile center (-0.5..+0.5)
export const PORT_OFFSET = [
  { x: 0, y: -0.5 },    // N
  { x: 0.5, y: -0.5 },  // NE
  { x: 0.5, y: 0 },     // E
  { x: 0.5, y: 0.5 },   // SE
  { x: 0, y: 0.5 },     // S
  { x: -0.5, y: 0.5 },  // SW
  { x: -0.5, y: 0 },    // W
  { x: -0.5, y: -0.5 }, // NW
];

export const oppositePort = (p) => (p + 4) & 7;
export const rotatePort = (p, rot) => (p + rot + 80) & 7;

export const PIPE_TYPES = {
  EMPTY: 'empty',
  STRAIGHT: 'straight',
  ELBOW90: 'elbow90',
  BEND45: 'bend45',
  BEND45_M: 'bend45_m',
  TEE: 'tee',
  CROSS: 'cross',
  CAP: 'cap',
  BRIDGE: 'bridge',
};

export const MODIFIERS = {
  STANDARD: 'standard',
  LOCKED: 'locked',
  RUSTED: 'rusted',
  GAUGE: 'gauge',
};
