import { LevelConfig, Material } from './types';

export const LEVELS: LevelConfig[] = [
  // 1. Simple Drop — Teaches Digger + Floater
  {
    id: 1,
    name: 'Simple Drop',
    subtitle: 'Excavation Basics',
    hint: 'Assign a Digger on the upper shelf, and give Floaters to units before they drop to the cavern floor.',
    tags: ['Digger', 'Floater'],
    totalUnits: 10,
    requiredSaved: 8,
    timeLimitSec: 180,
    defaultReleaseRate: 35,
    waterMode: 'buoyant',
    skills: {
      climber: 0,
      floater: 12,
      bomber: 2,
      blocker: 2,
      builder: 2,
      basher: 0,
      miner: 0,
      digger: 5,
      zipline: 0,
    },
    spawner: { x: 220, y: 88, dir: 1 },
    exit: { x: 760, y: 416 },
    updrafts: [],
    doors: [],
    waterSwitches: [],
    waterPools: [],
    theme: {
      skyTop: '#16212c',
      skyBottom: '#233642',
      dirtPrimary: '#946744',
      dirtSecondary: '#65442b',
      dirtHighlight: '#729b50',
      accent: '#f59e0b',
    },
    buildTerrain: (t) => {
      // Steel frame walls
      t.fillRect(0, 0, 28, 540, Material.STEEL);
      t.fillRect(932, 0, 28, 540, Material.STEEL);

      // Upper starting plateau enclosed by walls so units pace safely
      t.fillRect(90, 165, 370, 48, Material.DIRT);
      t.fillRect(90, 88, 28, 80, Material.DIRT);
      t.fillRect(432, 88, 28, 80, Material.DIRT);

      // Decorative rock pillar on right
      t.fillRect(580, 110, 110, 28, Material.DIRT);
      t.fillRect(620, 138, 30, 85, Material.DIRT);

      // Main cavern floor (far below — lethal drop without Floater)
      t.fillRect(28, 416, 904, 124, Material.DIRT);
      t.fillRect(28, 512, 904, 28, Material.STEEL);

      // Small decorative steps near exit
      t.fillRect(640, 412, 24, 4, Material.DIRT);
      t.fillRect(675, 410, 28, 6, Material.DIRT);
      t.carveCircle(180, 470, 22);
      t.carveCircle(520, 480, 26);
    },
  },

  // 2. The Gap — Teaches Builder + Blocker
  {
    id: 2,
    name: 'The Gap',
    subtitle: 'Hold & Bridge',
    hint: 'Place a Blocker near the cliff edge to hold the crowd, then send a Builder across the spike chasm.',
    tags: ['Builder', 'Blocker'],
    totalUnits: 12,
    requiredSaved: 10,
    timeLimitSec: 210,
    defaultReleaseRate: 38,
    waterMode: 'buoyant',
    skills: {
      climber: 0,
      floater: 2,
      bomber: 2,
      blocker: 4,
      builder: 8,
      basher: 2,
      miner: 0,
      digger: 2,
      zipline: 0,
    },
    spawner: { x: 155, y: 170, dir: 1 },
    exit: { x: 785, y: 270 },
    updrafts: [],
    doors: [],
    waterSwitches: [],
    waterPools: [],
    theme: {
      skyTop: '#1a2029',
      skyBottom: '#2d353c',
      dirtPrimary: '#9d6c47',
      dirtSecondary: '#6b472d',
      dirtHighlight: '#839d52',
      accent: '#f97316',
    },
    buildTerrain: (t) => {
      t.fillRect(0, 0, 28, 540, Material.STEEL);
      t.fillRect(932, 0, 28, 540, Material.STEEL);

      // Left starting cliff
      t.fillRect(28, 285, 322, 255, Material.DIRT);
      t.fillRect(58, 155, 26, 130, Material.DIRT);

      // Chasm floor with spikes
      t.fillRect(350, 468, 125, 72, Material.STEEL);
      t.drawSpikes(352, 448, 121, 20);

      // Right exit cliff (slightly elevated to reward a diagonal stair)
      t.fillRect(475, 270, 457, 270, Material.DIRT);
      t.fillRect(872, 165, 28, 105, Material.DIRT);

      // Subterranean decorative pockets
      t.carveCircle(180, 390, 34);
      t.carveCircle(680, 395, 40);
      t.fillRect(28, 514, 904, 26, Material.STEEL);
    },
  },

  // 3. Updraft Canyon — Teaches Climber + Updrafts + Zipline
  {
    id: 3,
    name: 'Updraft Canyon',
    subtitle: 'Ride the Wind & Zip',
    hint: 'Give Floaters to ride the rising updraft up to the high ledge (or use Climbers), then fire a Zipline across the canyon.',
    tags: ['Climber', 'Updrafts', 'Zipline'],
    totalUnits: 10,
    requiredSaved: 8,
    timeLimitSec: 210,
    defaultReleaseRate: 32,
    waterMode: 'buoyant',
    skills: {
      climber: 5,
      floater: 12,
      bomber: 2,
      blocker: 3,
      builder: 3,
      basher: 2,
      miner: 0,
      digger: 0,
      zipline: 4,
    },
    spawner: { x: 118, y: 295, dir: 1 },
    exit: { x: 842, y: 220 },
    updrafts: [
      { x: 235, y: 148, w: 118, h: 292, strength: 105 },
    ],
    doors: [],
    waterSwitches: [],
    waterPools: [],
    theme: {
      skyTop: '#132634',
      skyBottom: '#22475a',
      dirtPrimary: '#8c694b',
      dirtSecondary: '#5b412e',
      dirtHighlight: '#679c73',
      accent: '#38bdf8',
    },
    buildTerrain: (t) => {
      t.fillRect(0, 0, 28, 540, Material.STEEL);
      t.fillRect(932, 0, 28, 540, Material.STEEL);

      // Left starting shelf (steps down into updraft shaft so Floaters deploy parachute immediately)
      t.fillRect(28, 378, 207, 162, Material.DIRT);
      t.fillRect(46, 260, 24, 118, Material.DIRT);

      // Updraft vent floor
      t.fillRect(235, 444, 130, 96, Material.STEEL);

      // Central canyon tower (climbable on left, top platform at y=200)
      t.fillRect(365, 200, 175, 340, Material.DIRT);
      t.fillRect(365, 444, 175, 96, Material.STEEL);

      // Wide chasm floor with spikes
      t.fillRect(540, 472, 205, 68, Material.STEEL);
      t.drawSpikes(542, 452, 201, 20);

      // Far right exit cliff (perfect zipline target wall)
      t.fillRect(745, 220, 187, 320, Material.DIRT);
      t.fillRect(745, 220, 18, 80, Material.STEEL);
      t.fillRect(904, 125, 28, 95, Material.DIRT);
    },
  },

  // 4. Mixed Excavation — Combines Basher, Miner, Bomber, and Steel barriers
  {
    id: 4,
    name: 'Mixed Excavation',
    subtitle: 'Iron & Bedrock',
    hint: 'Bash through the upper wall, Mine past the steel floor plate, and breach the lower dirt plug with a Bomber or Basher.',
    tags: ['Basher', 'Miner', 'Bomber', 'Steel'],
    totalUnits: 12,
    requiredSaved: 9,
    timeLimitSec: 240,
    defaultReleaseRate: 36,
    waterMode: 'buoyant',
    skills: {
      climber: 2,
      floater: 6,
      bomber: 4,
      blocker: 3,
      builder: 3,
      basher: 6,
      miner: 6,
      digger: 4,
      zipline: 1,
    },
    spawner: { x: 125, y: 80, dir: 1 },
    exit: { x: 155, y: 440 },
    updrafts: [],
    doors: [],
    waterSwitches: [],
    waterPools: [
      { x: 690, y: 205, w: 68, h: 36 },
    ],
    theme: {
      skyTop: '#1c1b22',
      skyBottom: '#2f2928',
      dirtPrimary: '#8a5d42',
      dirtSecondary: '#593927',
      dirtHighlight: '#a58458',
      accent: '#eab308',
    },
    buildTerrain: (t) => {
      t.fillRect(0, 0, 28, 540, Material.STEEL);
      t.fillRect(932, 0, 28, 540, Material.STEEL);

      // Top tier floor + blocking dirt wall
      t.fillRect(28, 152, 820, 44, Material.DIRT);
      t.fillRect(290, 76, 86, 76, Material.DIRT); // Bash through this!

      // Steel floor armor blocking naive digging after the wall
      t.fillRect(390, 152, 165, 22, Material.STEEL);

      // Right wall bounce
      t.fillRect(830, 70, 28, 190, Material.STEEL);

      // Small water pocket carved into the middle rock mass
      t.fillRect(670, 196, 110, 62, Material.DIRT);
      t.carveRect(686, 202, 76, 40);

      // Middle tier (walk left)
      t.fillRect(190, 296, 742, 46, Material.DIRT);
      t.fillRect(580, 296, 140, 20, Material.STEEL); // Forces mining or bashing left

      // Dirt plug blocking the middle-left chute (Bomber or Basher)
      t.fillRect(310, 226, 62, 70, Material.DIRT);
      t.fillRect(310, 210, 62, 16, Material.STEEL);

      // Safe step shelf on far left descending to bottom floor
      t.fillRect(120, 368, 95, 22, Material.DIRT);

      // Bottom exit cavern floor
      t.fillRect(28, 440, 904, 100, Material.DIRT);
      t.fillRect(28, 514, 904, 26, Material.STEEL);
      t.fillRect(465, 412, 26, 28, Material.DIRT);
    },
  },

  // 5. The Floodgate — Dynamic Water, Lava Cooling to Obsidian, and Water-Switch Basin
  {
    id: 5,
    name: 'The Floodgate',
    subtitle: 'Quench & Unlock',
    hint: 'Dig or Bash the reservoir to pour water onto the lava pit (forming a walkable obsidian bridge) and fill the basin to unlock the exit door.',
    tags: ['Water', 'Lava → Obsidian', 'Water Switch'],
    totalUnits: 10,
    requiredSaved: 7,
    timeLimitSec: 260,
    defaultReleaseRate: 28,
    waterMode: 'buoyant',
    skills: {
      climber: 3,
      floater: 10,
      bomber: 3,
      blocker: 3,
      builder: 4,
      basher: 5,
      miner: 4,
      digger: 5,
      zipline: 2,
    },
    spawner: { x: 112, y: 102, dir: 1 },
    exit: { x: 848, y: 344 },
    updrafts: [],
    doors: [
      {
        id: 'exit-gate',
        x: 748,
        y: 274,
        w: 22,
        h: 70,
        color: '#38bdf8',
      },
    ],
    waterSwitches: [
      {
        id: 'basin-switch',
        x: 520,
        y: 348,
        w: 116,
        h: 58,
        threshold: 0.42,
        linkedDoorIds: ['exit-gate'],
        color: '#38bdf8',
      },
    ],
    waterPools: [
      // Huge overhead reservoir ready to be breached
      { x: 286, y: 94, w: 284, h: 76 },
    ],
    waterSources: [
      // Gentle refill trickle inside the reservoir so players never run dry
      { x: 430, y: 98, rate: 0.45, maxTotal: 420 },
    ],
    theme: {
      skyTop: '#161b26',
      skyBottom: '#292228',
      dirtPrimary: '#7d5b49',
      dirtSecondary: '#4d362b',
      dirtHighlight: '#67946f',
      accent: '#38bdf8',
    },
    buildTerrain: (t) => {
      t.fillRect(0, 0, 28, 540, Material.STEEL);
      t.fillRect(932, 0, 28, 540, Material.STEEL);

      // Upper-left spawn catwalk leading right to the reservoir dam
      t.fillRect(28, 174, 240, 26, Material.DIRT);
      // Safe stepping ledges on the far left down to the main walkway (y = 344)
      t.fillRect(28, 258, 118, 24, Material.DIRT);

      // Overhead Water Reservoir walls & destructible dirt plugs
      // Left dam wall (destructible dirt so Basher or Bomber can breach)
      t.fillRect(268, 92, 18, 82, Material.DIRT);
      // Bottom of reservoir: destructible dirt floor right above the lava & basin
      t.fillRect(268, 174, 316, 26, Material.DIRT);
      // Right steel wall of reservoir
      t.fillRect(570, 82, 18, 118, Material.STEEL);

      // Guide funnel divider so right-side breaches also channel toward basin
      t.fillRect(570, 200, 18, 24, Material.DIRT);

      // Main lower walkway (left approach)
      t.fillRect(28, 344, 244, 196, Material.DIRT);

      // Lava pit directly under the left/center of the reservoir (cools to walkable obsidian!)
      t.fillRect(272, 346, 206, 36, Material.LAVA);
      t.fillRect(266, 382, 218, 20, Material.STEEL);
      t.fillRect(266, 402, 218, 138, Material.DIRT);

      // Small obsidian/dirt divider lip between lava pit and water-switch basin
      t.fillRect(478, 344, 38, 196, Material.DIRT);

      // Recessed Water-Switch Basin (y: 344..410, x: 516..640)
      // Once filled, unlocks exit-gate AND lets buoyant units wade right across!
      t.fillRect(516, 410, 124, 20, Material.STEEL);
      t.fillRect(516, 430, 124, 110, Material.DIRT);

      // Right exit platform & ceiling above the locked gate
      t.fillRect(640, 344, 292, 196, Material.DIRT);
      t.fillRect(720, 232, 212, 42, Material.STEEL); // Forces units through the door

      // Bottom bedrock
      t.fillRect(28, 514, 904, 26, Material.STEEL);
    },
  },
];
