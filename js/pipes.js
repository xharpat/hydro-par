import { PIPE_TYPES, MODIFIERS, rotatePort } from './constants.js';

/**
 * Base channel definitions for each pipe type at rot = 0.
 * Most pipes have 1 shared chamber. BRIDGE has 2 independent channels.
 */
export function getBaseChannels(type) {
  switch (type) {
    case PIPE_TYPES.STRAIGHT:
      return [[0, 4]]; // N <-> S (rot=1 -> NE<->SW, rot=2 -> E<->W, rot=3 -> SE<->NW)
    case PIPE_TYPES.ELBOW90:
      return [[0, 2]]; // N <-> E
    case PIPE_TYPES.BEND45:
      return [[0, 3]]; // N <-> SE (gentle 45-deg deflection)
    case PIPE_TYPES.BEND45_M:
      return [[0, 5]]; // N <-> SW (mirrored gentle 45-deg deflection)
    case PIPE_TYPES.TEE:
      return [[0, 2, 4]]; // N, E, S
    case PIPE_TYPES.CROSS:
      return [[0, 2, 4, 6]]; // N, E, S, W (mixed)
    case PIPE_TYPES.CAP:
      return [[0]]; // N dead-end cap
    case PIPE_TYPES.BRIDGE:
      return [[0, 4], [2, 6]]; // Channel 0 (lower): N<->S, Channel 1 (upper): E<->W
    default:
      return [];
  }
}

export function defaultRotStep(type) {
  switch (type) {
    case PIPE_TYPES.STRAIGHT:
    case PIPE_TYPES.BEND45:
    case PIPE_TYPES.BEND45_M:
    case PIPE_TYPES.CAP:
      return 1; // 45 deg
    case PIPE_TYPES.ELBOW90:
    case PIPE_TYPES.TEE:
    case PIPE_TYPES.CROSS:
    case PIPE_TYPES.BRIDGE:
    default:
      return 2; // 90 deg
  }
}

export function getChannelsAt(tile, rotOverride = null) {
  const rot = rotOverride === null ? tile.rot : rotOverride;
  return getBaseChannels(tile.type).map((ch) =>
    ch.map((p) => rotatePort(p, rot))
  );
}

export function getPortsAt(tile, rotOverride = null) {
  const set = new Set();
  for (const ch of getChannelsAt(tile, rotOverride)) {
    for (const p of ch) set.add(p);
  }
  return Array.from(set);
}

export function getChannelIndexForPort(tile, port) {
  const channels = getChannelsAt(tile);
  for (let i = 0; i < channels.length; i++) {
    if (channels[i].includes(port)) return i;
  }
  return -1;
}

export function getMoveCost(tile) {
  if (!tile || tile.type === PIPE_TYPES.EMPTY) return 0;
  if (tile.modifier === MODIFIERS.LOCKED) return 0;
  if (tile.modifier === MODIFIERS.RUSTED) return 2;
  return 1;
}

/**
 * Returns a canonical signature of a tile's channel topology (ignoring rotation order).
 */
export function channelSignature(tile, rot) {
  const channels = getChannelsAt(tile, rot)
    .map((ch) => [...ch].sort((a, b) => a - b).join(','))
    .sort()
    .join('|');
  return channels;
}

/**
 * Computes exact minimum clockwise taps from `fromRot` to reach an orientation
 * equivalent to `targetRot` using `tile.rotStep`.
 */
export function minTapsToMatch(tile, fromRot, targetRot) {
  if (!tile || tile.type === PIPE_TYPES.EMPTY) return 0;
  if (tile.modifier === MODIFIERS.LOCKED) return 0;
  const targetSig = channelSignature(tile, targetRot);
  const step = tile.rotStep || defaultRotStep(tile.type);
  for (let taps = 0; taps < 8; taps++) {
    const r = (fromRot + taps * step) & 7;
    if (channelSignature(tile, r) === targetSig) return taps;
  }
  return 0;
}

export function makeTile(spec) {
  if (!spec || spec.type === PIPE_TYPES.EMPTY) return null;
  const rotStep = spec.rotStep ?? defaultRotStep(spec.type);
  const modifier = spec.modifier ?? MODIFIERS.STANDARD;
  return {
    type: spec.type,
    rot: (spec.rot ?? 0) & 7,
    targetRot: (spec.targetRot ?? spec.rot ?? 0) & 7,
    rotStep,
    modifier,
    visualAngle: ((spec.rot ?? 0) & 7) * (Math.PI / 4),
    // Runtime water states per channel index: 0 = dry, 0..1 = filled
    channelFill: getBaseChannels(spec.type).map(() => 0),
    channelFlowFrom: getBaseChannels(spec.type).map(() => -1),
    channelWaterDir: getBaseChannels(spec.type).map(() => 0),
    pressurized: false,
    shakeTime: 0,
    highlightPulse: 0,
  };
}

export function cloneTile(tile) {
  if (!tile) return null;
  return {
    ...tile,
    channelFill: [...tile.channelFill],
    channelFlowFrom: [...tile.channelFlowFrom],
    channelWaterDir: [...tile.channelWaterDir],
  };
}
