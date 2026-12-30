export const WORLD_WIDTH = 960;
export const WORLD_HEIGHT = 540;
export const FLUID_CELL = 4;
export const FLUID_COLS = WORLD_WIDTH / FLUID_CELL; // 240
export const FLUID_ROWS = WORLD_HEIGHT / FLUID_CELL; // 135

export const Material = {
  EMPTY: 0,
  DIRT: 1,
  STEEL: 2,
  LAVA: 3,
  SPIKES: 4,
  OBSIDIAN: 5,
  BRIDGE: 6,
  DOOR: 7,
} as const;

export type MaterialType = (typeof Material)[keyof typeof Material];

export type SkillType =
  | 'climber'
  | 'floater'
  | 'bomber'
  | 'blocker'
  | 'builder'
  | 'basher'
  | 'miner'
  | 'digger'
  | 'zipline';

export const SKILL_ORDER: SkillType[] = [
  'climber',
  'floater',
  'bomber',
  'blocker',
  'builder',
  'basher',
  'miner',
  'digger',
  'zipline',
];

export const SKILL_META: Record<
  SkillType,
  { name: string; key: string; short: string; desc: string }
> = {
  climber: {
    name: 'Climber',
    key: '1',
    short: 'CLMB',
    desc: 'Permanent: scales vertical walls',
  },
  floater: {
    name: 'Floater',
    key: '2',
    short: 'FLOT',
    desc: 'Permanent: parachute & rides updrafts',
  },
  bomber: {
    name: 'Bomber',
    key: '3',
    short: 'BOMB',
    desc: '5s countdown, blasts crater in dirt',
  },
  blocker: {
    name: 'Blocker',
    key: '4',
    short: 'BLCK',
    desc: 'Stands firm and turns units around',
  },
  builder: {
    name: 'Builder',
    key: '5',
    short: 'BULD',
    desc: 'Builds 12-brick diagonal staircase',
  },
  basher: {
    name: 'Basher',
    key: '6',
    short: 'BASH',
    desc: 'Digs horizontally through terrain',
  },
  miner: {
    name: 'Miner',
    key: '7',
    short: 'MINE',
    desc: 'Digs diagonally downward',
  },
  digger: {
    name: 'Digger',
    key: '8',
    short: 'DIG',
    desc: 'Digs straight downward',
  },
  zipline: {
    name: 'Zipline',
    key: '9',
    short: 'ZIP',
    desc: 'Fires an anchor cable across gaps',
  },
};

export type UnitState =
  | 'walking'
  | 'falling'
  | 'floating'
  | 'climbing'
  | 'blocking'
  | 'building'
  | 'bashing'
  | 'mining'
  | 'digging'
  | 'ziplining'
  | 'swimming'
  | 'saved'
  | 'dead';

export interface Unit {
  id: number;
  x: number; // center bottom x
  y: number; // foot y (pixel directly below unit is y)
  vx: number;
  vy: number;
  dir: 1 | -1;
  state: UnitState;
  isClimber: boolean;
  isFloater: boolean;
  bomberTimer: number; // > 0 when armed (seconds)
  fallStartY: number;
  animFrame: number;
  actionTimer: number;
  bricksLeft: number;
  ziplineId: number | null;
  ziplineT: number;
  ziplineCooldown: number;
}

export interface UpdraftZone {
  x: number;
  y: number;
  w: number;
  h: number;
  strength: number; // upward lift px/sec
}

export interface DoorSpec {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  open: boolean;
  color: string;
}

export interface WaterSwitch {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  threshold: number; // 0..1 average cell fill required
  fillRatio: number;
  triggered: boolean;
  linkedDoorIds: string[];
  color: string;
}

export interface WaterPool {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface WaterSource {
  x: number;
  y: number;
  rate: number; // mass per tick
  maxTotal?: number;
  emitted?: number;
}

export interface ZiplineAnchor {
  id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dir: 1 | -1;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  gravity: number;
}

export type WaterMode = 'buoyant' | 'current' | 'hazard';

export interface LevelConfig {
  id: number;
  name: string;
  subtitle: string;
  hint: string;
  tags: string[];
  totalUnits: number;
  requiredSaved: number;
  timeLimitSec: number;
  defaultReleaseRate: number;
  waterMode: WaterMode;
  skills: Record<SkillType, number>;
  spawner: { x: number; y: number; dir: 1 | -1 };
  exit: { x: number; y: number };
  updrafts: UpdraftZone[];
  doors: Omit<DoorSpec, 'open'>[];
  waterSwitches: Omit<WaterSwitch, 'fillRatio' | 'triggered'>[];
  waterPools: WaterPool[];
  waterSources?: WaterSource[];
  theme: {
    skyTop: string;
    skyBottom: string;
    dirtPrimary: string;
    dirtSecondary: string;
    dirtHighlight: string;
    accent: string;
  };
  buildTerrain: (terrain: TerrainBuilderAPI) => void;
}

export interface TerrainBuilderAPI {
  fillRect(x: number, y: number, w: number, h: number, mat: MaterialType): void;
  fillCircle(cx: number, cy: number, r: number, mat: MaterialType): void;
  fillPolygon(points: Array<[number, number]>, mat: MaterialType): void;
  carveRect(x: number, y: number, w: number, h: number): void;
  carveCircle(cx: number, cy: number, r: number): void;
  drawSpikes(x: number, y: number, w: number, h: number): void;
}

export interface GameSnapshot {
  tick: number;
  timeRemaining: number;
  releaseRate: number;
  spawnedCount: number;
  savedCount: number;
  deadCount: number;
  spawnAccumulator: number;
  nextUnitId: number;
  nextZiplineId: number;
  skills: Record<SkillType, number>;
  units: Unit[];
  ziplines: ZiplineAnchor[];
  doors: DoorSpec[];
  waterSwitches: WaterSwitch[];
  terrainMaterials: Uint8Array;
  fluidMass: Float32Array;
  fluidFlowX: Float32Array;
  sourceEmitted: number[];
}

export interface GameHUDState {
  levelId: number;
  levelName: string;
  levelSubtitle: string;
  hint: string;
  status: 'playing' | 'won' | 'lost';
  paused: boolean;
  speed: 1 | 2 | 4;
  releaseRate: number;
  selectedSkill: SkillType;
  skills: Record<SkillType, number>;
  totalUnits: number;
  spawnedCount: number;
  activeCount: number;
  savedCount: number;
  requiredSaved: number;
  deadCount: number;
  timeRemaining: number;
  rewindCount: number;
  hoveredUnitText: string;
  nukeArmed: boolean;
  waterMode: WaterMode;
}
