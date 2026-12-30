import {
  Particle,
  SkillType,
  Unit,
  UpdraftZone,
  WaterMode,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZiplineAnchor,
} from './types';
import { Terrain } from './terrain';
import { FluidSim } from './fluid';
import { SoundFX } from './audio';

export const WALK_SPEED = 36;
export const GRAVITY = 380;
export const MAX_FALL_SPEED = 220;
export const FLOAT_SPEED = 42;
export const CLIMB_SPEED = 30;
export const ZIPLINE_SPEED = 115;
export const SAFE_FALL_HEIGHT = 98;
export const MAX_STEP_UP = 6;
export const UNIT_HEIGHT = 14;

export interface UnitStepContext {
  terrain: Terrain;
  fluid: FluidSim;
  units: Unit[];
  updrafts: UpdraftZone[];
  ziplines: ZiplineAnchor[];
  exit: { x: number; y: number };
  waterMode: WaterMode;
  audio: SoundFX;
  spawnParticle: (p: Particle) => void;
  onUnitSaved: () => void;
  onUnitDied: () => void;
}

export function createUnit(id: number, x: number, y: number, dir: 1 | -1): Unit {
  return {
    id,
    x,
    y,
    vx: 0,
    vy: 0,
    dir,
    state: 'falling',
    isClimber: false,
    isFloater: false,
    bomberTimer: 0,
    fallStartY: y,
    animFrame: 0,
    actionTimer: 0,
    bricksLeft: 0,
    ziplineId: null,
    ziplineT: 0,
    ziplineCooldown: 0,
  };
}

export function canAssignSkill(unit: Unit, skill: SkillType): boolean {
  if (unit.state === 'saved' || unit.state === 'dead') return false;
  if (skill === 'climber') return !unit.isClimber;
  if (skill === 'floater') return !unit.isFloater;
  if (skill === 'bomber') return unit.bomberTimer <= 0;
  if (unit.state === 'blocking') return false;
  if (unit.state === 'ziplining') return false;
  if (skill === 'blocker') return unit.state === 'walking' || unit.state === 'building' || unit.state === 'bashing' || unit.state === 'mining' || unit.state === 'digging';
  if (skill === 'builder') return unit.state !== 'falling' && unit.state !== 'floating' && unit.state !== 'climbing' && unit.state !== 'building';
  if (skill === 'basher') return unit.state !== 'falling' && unit.state !== 'floating' && unit.state !== 'climbing' && unit.state !== 'bashing';
  if (skill === 'miner') return unit.state !== 'falling' && unit.state !== 'floating' && unit.state !== 'climbing' && unit.state !== 'mining';
  if (skill === 'digger') return unit.state !== 'falling' && unit.state !== 'floating' && unit.state !== 'climbing' && unit.state !== 'digging';
  if (skill === 'zipline') return unit.state === 'walking' || unit.state === 'climbing' || unit.state === 'building';
  return false;
}

export function tryCastZipline(
  unit: Unit,
  terrain: Terrain,
  nextId: number
): ZiplineAnchor | null {
  const startX = unit.x + unit.dir * 4;
  const startY = unit.y - 10;
  const slopes = [0.06, 0.16, -0.05];
  const maxDist = 300;
  const minDist = 26;

  for (const slope of slopes) {
    for (let dist = 8; dist <= maxDist; dist += 2) {
      const tx = startX + unit.dir * dist;
      const ty = startY + dist * slope;
      if (tx < 4 || tx >= WORLD_WIDTH - 4 || ty < 4 || ty >= WORLD_HEIGHT - 4) break;
      if (terrain.isSolid(tx, ty)) {
        if (dist >= minDist) {
          return {
            id: nextId,
            x1: startX,
            y1: startY,
            x2: tx - unit.dir * 2,
            y2: ty,
            dir: unit.dir,
          };
        }
        break;
      }
    }
  }
  return null;
}

export function assignSkillToUnit(
  unit: Unit,
  skill: SkillType,
  terrain: Terrain,
  ziplines: ZiplineAnchor[],
  nextZiplineId: () => number,
  audio: SoundFX
): boolean {
  if (!canAssignSkill(unit, skill)) return false;

  switch (skill) {
    case 'climber':
      unit.isClimber = true;
      audio.assignSkill();
      return true;
    case 'floater':
      unit.isFloater = true;
      audio.assignSkill();
      return true;
    case 'bomber':
      unit.bomberTimer = 5.0;
      audio.assignSkill();
      return true;
    case 'blocker':
      unit.state = 'blocking';
      unit.vx = 0;
      unit.vy = 0;
      audio.assignSkill();
      return true;
    case 'builder':
      unit.state = 'building';
      unit.bricksLeft = 12;
      unit.actionTimer = 0.08;
      audio.assignSkill();
      return true;
    case 'basher':
      unit.state = 'bashing';
      unit.actionTimer = 0.05;
      audio.assignSkill();
      return true;
    case 'miner':
      unit.state = 'mining';
      unit.actionTimer = 0.05;
      audio.assignSkill();
      return true;
    case 'digger':
      unit.state = 'digging';
      unit.actionTimer = 0.05;
      audio.assignSkill();
      return true;
    case 'zipline': {
      const anchor = tryCastZipline(unit, terrain, nextZiplineId());
      if (!anchor) return false;
      ziplines.push(anchor);
      unit.state = 'ziplining';
      unit.ziplineId = anchor.id;
      unit.ziplineT = 0;
      unit.ziplineCooldown = 0;
      audio.ziplineAnchor();
      return true;
    }
  }
}

export function stepUnit(u: Unit, dt: number, ctx: UnitStepContext): void {
  if (u.state === 'saved' || u.state === 'dead') return;

  u.animFrame += dt * 10;
  if (u.ziplineCooldown > 0) u.ziplineCooldown = Math.max(0, u.ziplineCooldown - dt);

  // Bomber countdown ticks concurrently with any state
  if (u.bomberTimer > 0) {
    u.bomberTimer -= dt;
    if (u.bomberTimer <= 0) {
      detonateUnit(u, ctx);
      return;
    }
  }

  // Off-screen abyss death
  if (u.y > WORLD_HEIGHT + 16) {
    killUnit(u, ctx, false);
    return;
  }

  // Hazard contact check (lava / spikes)
  if (
    ctx.terrain.isHazard(u.x, u.y - 2) ||
    ctx.terrain.isHazard(u.x, u.y - 8) ||
    ctx.terrain.isHazard(u.x, u.y + 1)
  ) {
    killUnit(u, ctx, true, '#ff6b35');
    return;
  }

  // Exit portal check
  const dxExit = Math.abs(u.x - ctx.exit.x);
  const dyExit = Math.abs(u.y - ctx.exit.y);
  if (dxExit <= 14 && dyExit <= 18 && u.state !== 'blocking') {
    u.state = 'saved';
    ctx.audio.unitSaved();
    ctx.onUnitSaved();
    for (let i = 0; i < 10; i++) {
      ctx.spawnParticle({
        x: ctx.exit.x + (Math.random() - 0.5) * 14,
        y: ctx.exit.y - 10 + (Math.random() - 0.5) * 10,
        vx: (Math.random() - 0.5) * 50,
        vy: -30 - Math.random() * 55,
        life: 0.5 + Math.random() * 0.35,
        maxLife: 0.85,
        color: '#6fffe9',
        size: 2.5,
        gravity: 40,
      });
    }
    return;
  }

  // Water interaction check
  const footWater = ctx.fluid.getWaterAtPixel(u.x, u.y - 3);
  const torsoWater = ctx.fluid.getWaterAtPixel(u.x, u.y - 9);
  if (ctx.waterMode === 'hazard' && torsoWater.mass > 0.55) {
    killUnit(u, ctx, true, '#38bdf8');
    return;
  }
  if (
    ctx.waterMode !== 'hazard' &&
    u.state !== 'ziplining' &&
    u.state !== 'blocking' &&
    u.state !== 'climbing' &&
    (footWater.mass > 0.42 || torsoWater.mass > 0.25)
  ) {
    u.state = 'swimming';
  }

  // Zipline pickup check for walking/falling units
  if (
    (u.state === 'walking' || u.state === 'falling' || u.state === 'floating') &&
    u.ziplineCooldown <= 0
  ) {
    for (const z of ctx.ziplines) {
      const dist = Math.hypot(u.x - z.x1, u.y - 10 - z.y1);
      if (dist <= 11) {
        u.state = 'ziplining';
        u.ziplineId = z.id;
        u.ziplineT = 0;
        u.dir = z.dir;
        u.fallStartY = u.y;
        break;
      }
    }
  }

  switch (u.state) {
    case 'walking':
      stepWalking(u, dt, ctx);
      break;
    case 'falling':
      stepFalling(u, dt, ctx);
      break;
    case 'floating':
      stepFloating(u, dt, ctx);
      break;
    case 'climbing':
      stepClimbing(u, dt, ctx);
      break;
    case 'blocking':
      stepBlocking(u, ctx);
      break;
    case 'building':
      stepBuilding(u, dt, ctx);
      break;
    case 'bashing':
      stepBashing(u, dt, ctx);
      break;
    case 'mining':
      stepMining(u, dt, ctx);
      break;
    case 'digging':
      stepDigging(u, dt, ctx);
      break;
    case 'ziplining':
      stepZiplining(u, dt, ctx);
      break;
    case 'swimming':
      stepSwimming(u, dt, ctx);
      break;
  }
}

function hasGroundBelow(x: number, y: number, terrain: Terrain): boolean {
  return (
    terrain.isSolid(x, y) ||
    terrain.isSolid(x - 2, y) ||
    terrain.isSolid(x + 2, y)
  );
}

function hitsBlocker(u: Unit, nextX: number, units: Unit[]): boolean {
  for (const other of units) {
    if (other.id === u.id || other.state !== 'blocking') continue;
    const dx = other.x - nextX;
    const dy = Math.abs(other.y - u.y);
    if (dy <= 10 && Math.abs(dx) <= 7 && Math.sign(dx) === u.dir) {
      return true;
    }
  }
  return false;
}

function stepWalking(u: Unit, dt: number, ctx: UnitStepContext): void {
  const terrain = ctx.terrain;

  // Ensure unit is supported; if not, check small step-down (up to 4px) or start falling
  if (!hasGroundBelow(u.x, u.y, terrain)) {
    let steppedDown = false;
    for (let dy = 1; dy <= 4; dy++) {
      if (hasGroundBelow(u.x, u.y + dy, terrain)) {
        u.y += dy;
        steppedDown = true;
        break;
      }
    }
    if (!steppedDown) {
      u.state = 'falling';
      u.vy = 0;
      u.fallStartY = u.y;
      return;
    }
  }

  const move = u.dir * WALK_SPEED * dt;
  const nextX = u.x + move;

  // Check blocker turnaround
  if (hitsBlocker(u, nextX, ctx.units)) {
    u.dir = (u.dir === 1 ? -1 : 1) as 1 | -1;
    return;
  }

  // Check wall at nextX
  const frontX = nextX + u.dir * 3;
  const blockedAtFoot = terrain.isSolid(frontX, u.y - 2);
  const blockedAtMid = terrain.isSolid(frontX, u.y - 7);

  if (blockedAtFoot || blockedAtMid) {
    // Try stepping up up to MAX_STEP_UP pixels
    let climbed = false;
    for (let step = 1; step <= MAX_STEP_UP; step++) {
      if (
        !terrain.isSolid(frontX, u.y - step - 1) &&
        !terrain.isSolid(frontX, u.y - step - 6) &&
        !terrain.isSolid(frontX, u.y - step - 12)
      ) {
        u.x = nextX;
        u.y -= step;
        climbed = true;
        break;
      }
    }
    if (!climbed) {
      if (u.isClimber && !terrain.isSolid(u.x, u.y - UNIT_HEIGHT - 2)) {
        u.state = 'climbing';
        u.x = Math.floor(u.x);
      } else {
        u.dir = (u.dir === 1 ? -1 : 1) as 1 | -1;
      }
    }
  } else {
    u.x = nextX;
  }
}

function findUpdraft(x: number, y: number, updrafts: UpdraftZone[]): UpdraftZone | null {
  for (const z of updrafts) {
    if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) {
      return z;
    }
  }
  return null;
}

function stepFalling(u: Unit, dt: number, ctx: UnitStepContext): void {
  const terrain = ctx.terrain;
  const fallDist = u.y - u.fallStartY;

  // Deploy parachute if Floater and fell > 24px or inside an updraft
  if (u.isFloater && (fallDist > 24 || findUpdraft(u.x, u.y - 6, ctx.updrafts))) {
    u.state = 'floating';
    u.vy = Math.min(u.vy, FLOAT_SPEED);
    return;
  }

  u.vy = Math.min(MAX_FALL_SPEED, u.vy + GRAVITY * dt);
  const dy = u.vy * dt;
  const steps = Math.max(1, Math.ceil(Math.abs(dy)));
  const stepY = dy / steps;

  for (let i = 0; i < steps; i++) {
    u.y += stepY;
    if (hasGroundBelow(u.x, u.y, terrain)) {
      const totalFall = u.y - u.fallStartY;
      u.vy = 0;
      if (totalFall > SAFE_FALL_HEIGHT && !u.isFloater) {
        killUnit(u, ctx, true, '#ef4444');
      } else {
        u.state = 'walking';
      }
      return;
    }
  }
}

function stepFloating(u: Unit, dt: number, ctx: UnitStepContext): void {
  const terrain = ctx.terrain;
  const updraft = findUpdraft(u.x, u.y - 6, ctx.updrafts);

  if (updraft) {
    // Lift smoothly upward in the wind column + slight forward drift to reach ledges
    u.vy += (-updraft.strength - u.vy) * Math.min(1, dt * 8);
    const driftX = u.x + u.dir * 22 * dt;
    if (!terrain.isSolid(driftX + u.dir * 3, u.y - 6)) {
      u.x = driftX;
    } else if (u.isClimber) {
      u.state = 'climbing';
      return;
    }
    const nextY = u.y + u.vy * dt;
    if (u.vy < 0 && terrain.isSolid(u.x, nextY - UNIT_HEIGHT)) {
      u.vy = 0;
    } else {
      u.y = nextY;
    }
    u.fallStartY = u.y;
    return;
  }

  // Gentle parachute descent
  u.vy += (FLOAT_SPEED - u.vy) * Math.min(1, dt * 10);
  const dy = u.vy * dt;
  const steps = Math.max(1, Math.ceil(Math.abs(dy)));
  const stepY = dy / steps;
  for (let i = 0; i < steps; i++) {
    u.y += stepY;
    if (hasGroundBelow(u.x, u.y, terrain)) {
      u.vy = 0;
      u.state = 'walking';
      u.fallStartY = u.y;
      return;
    }
  }
}

function stepClimbing(u: Unit, dt: number, ctx: UnitStepContext): void {
  const terrain = ctx.terrain;
  const wallX = u.x + u.dir * 4;

  // Hit ceiling? Fall back and turn around
  if (terrain.isSolid(u.x, u.y - UNIT_HEIGHT - 2)) {
    u.dir = (u.dir === 1 ? -1 : 1) as 1 | -1;
    u.state = 'falling';
    u.vy = 0;
    u.fallStartY = u.y;
    return;
  }

  u.y -= CLIMB_SPEED * dt;

  // Reached top of wall? Hoist over onto ledge!
  if (!terrain.isSolid(wallX, u.y - 4) && !terrain.isSolid(wallX, u.y - 10)) {
    u.x += u.dir * 6;
    u.y -= 1;
    u.state = 'walking';
    u.fallStartY = u.y;
  }
}

function stepBlocking(u: Unit, ctx: UnitStepContext): void {
  // If floor beneath blocker is dug away, resume falling
  if (!hasGroundBelow(u.x, u.y, ctx.terrain)) {
    u.state = 'falling';
    u.vy = 0;
    u.fallStartY = u.y;
  }
}

function stepBuilding(u: Unit, dt: number, ctx: UnitStepContext): void {
  const terrain = ctx.terrain;
  if (!hasGroundBelow(u.x, u.y, terrain)) {
    u.state = 'falling';
    u.vy = 0;
    u.fallStartY = u.y;
    return;
  }

  u.actionTimer -= dt;
  if (u.actionTimer > 0) return;

  if (u.bricksLeft <= 0) {
    u.state = 'walking';
    return;
  }

  // Check headroom & forward wall before laying brick
  const nextX = u.x + u.dir * 6;
  const nextY = u.y - 3;
  if (
    terrain.isSolid(nextX + u.dir * 3, nextY - 12) ||
    terrain.isSolid(nextX + u.dir * 4, nextY - 6)
  ) {
    u.dir = (u.dir === 1 ? -1 : 1) as 1 | -1;
    u.state = 'walking';
    return;
  }

  const brickX = u.dir === 1 ? u.x - 1 : u.x - 11;
  terrain.placeBridgeBrick(brickX, u.y - 3, 12, 3);
  u.x = nextX;
  u.y = nextY;
  u.bricksLeft--;
  ctx.audio.buildBrick(u.bricksLeft < 3);
  u.actionTimer = 0.34;
}

function stepBashing(u: Unit, dt: number, ctx: UnitStepContext): void {
  const terrain = ctx.terrain;
  if (!hasGroundBelow(u.x, u.y, terrain)) {
    u.state = 'falling';
    u.vy = 0;
    u.fallStartY = u.y;
    return;
  }

  u.actionTimer -= dt;
  if (u.actionTimer > 0) return;
  u.actionTimer = 0.2;

  const frontStart = u.dir === 1 ? u.x + 2 : u.x - 11;
  // Check for steel barrier
  for (let py = u.y - 13; py <= u.y - 2; py += 3) {
    if (terrain.isSteel(u.x + u.dir * 7, py)) {
      ctx.audio.steelClink();
      u.dir = (u.dir === 1 ? -1 : 1) as 1 | -1;
      u.state = 'walking';
      return;
    }
  }

  const removed = terrain.carveRect(frontStart, u.y - 15, 10, 15);
  if (removed > 0) {
    u.x += u.dir * 4.5;
    ctx.audio.dig();
    spawnDirtChips(u.x + u.dir * 5, u.y - 7, ctx.spawnParticle);
  } else {
    // Check slightly further ahead before stopping
    const peek = terrain.carveRect(frontStart + u.dir * 4, u.y - 15, 6, 15);
    if (peek > 0) {
      u.x += u.dir * 4.5;
      ctx.audio.dig();
    } else {
      u.state = 'walking';
    }
  }
}

function stepMining(u: Unit, dt: number, ctx: UnitStepContext): void {
  const terrain = ctx.terrain;
  if (!hasGroundBelow(u.x, u.y, terrain)) {
    u.state = 'falling';
    u.vy = 0;
    u.fallStartY = u.y;
    return;
  }

  u.actionTimer -= dt;
  if (u.actionTimer > 0) return;
  u.actionTimer = 0.24;

  // Check for steel diagonally down-forward
  const checkX = u.x + u.dir * 7;
  const checkY = u.y + 3;
  if (terrain.isSteel(checkX, checkY) || terrain.isSteel(checkX, u.y - 5)) {
    ctx.audio.steelClink();
    u.dir = (u.dir === 1 ? -1 : 1) as 1 | -1;
    u.state = 'walking';
    return;
  }

  const carveX = u.dir === 1 ? u.x - 1 : u.x - 12;
  const removed = terrain.carveRect(carveX, u.y - 13, 13, 17);
  if (removed > 0) {
    u.x += u.dir * 4.5;
    u.y += 3;
    ctx.audio.dig();
    spawnDirtChips(u.x + u.dir * 4, u.y - 3, ctx.spawnParticle);
  } else {
    u.state = 'walking';
  }
}

function stepDigging(u: Unit, dt: number, ctx: UnitStepContext): void {
  const terrain = ctx.terrain;
  u.actionTimer -= dt;
  if (u.actionTimer > 0) return;
  u.actionTimer = 0.19;

  // Check for steel below
  for (let dx = -6; dx <= 6; dx += 3) {
    if (terrain.isSteel(u.x + dx, u.y + 2)) {
      ctx.audio.steelClink();
      u.state = 'walking';
      return;
    }
  }

  const removed = terrain.carveRect(u.x - 8, u.y - 1, 16, 5);
  if (removed > 0) {
    u.y += 3.5;
    ctx.audio.dig();
    spawnDirtChips(u.x, u.y, ctx.spawnParticle);
  } else {
    u.state = 'falling';
    u.vy = 0;
    u.fallStartY = u.y;
  }
}

function stepZiplining(u: Unit, dt: number, ctx: UnitStepContext): void {
  const z = ctx.ziplines.find((item) => item.id === u.ziplineId);
  if (!z) {
    u.state = 'falling';
    u.fallStartY = u.y;
    return;
  }
  const len = Math.max(1, Math.hypot(z.x2 - z.x1, z.y2 - z.y1));
  u.ziplineT += (ZIPLINE_SPEED * dt) / len;
  if (u.ziplineT >= 1) {
    u.x = z.x2 - z.dir * 4;
    u.y = z.y2 + 8;
    // Snap safely onto top of landing ledge if embedded
    for (let up = 0; up < 16; up++) {
      if (!ctx.terrain.isSolid(u.x, u.y - 2) && !ctx.terrain.isSolid(u.x, u.y - 10)) {
        break;
      }
      u.y -= 1;
    }
    u.state = 'falling';
    u.vy = 0;
    u.fallStartY = u.y;
    u.ziplineId = null;
    u.ziplineCooldown = 0.7;
    return;
  }
  u.x = z.x1 + (z.x2 - z.x1) * u.ziplineT;
  u.y = z.y1 + (z.y2 - z.y1) * u.ziplineT + 10;
  u.fallStartY = u.y;
}

function stepSwimming(u: Unit, dt: number, ctx: UnitStepContext): void {
  const terrain = ctx.terrain;
  const footW = ctx.fluid.getWaterAtPixel(u.x, u.y - 2);
  const torsoW = ctx.fluid.getWaterAtPixel(u.x, u.y - 8);
  const headW = ctx.fluid.getWaterAtPixel(u.x, u.y - 12);

  if (footW.mass < 0.18 && torsoW.mass < 0.12) {
    u.state = hasGroundBelow(u.x, u.y, terrain) ? 'walking' : 'falling';
    u.fallStartY = u.y;
    return;
  }

  // Buoyancy: float gently toward water surface
  if (headW.mass > 0.2 || torsoW.mass > 0.45) {
    const upY = u.y - 34 * dt;
    if (!terrain.isSolid(u.x, upY - UNIT_HEIGHT)) {
      u.y = upY;
    }
  } else if (footW.mass < 0.45 && !hasGroundBelow(u.x, u.y, terrain)) {
    u.y += 18 * dt;
  }

  // Horizontal swim + fluid current push
  const currentPush =
    ctx.waterMode === 'current' ? (footW.flowX + torsoW.flowX) * 65 : (footW.flowX + torsoW.flowX) * 28;
  const vx = u.dir * 26 + currentPush;
  const nextX = u.x + vx * dt;
  const moveDir = vx >= 0 ? 1 : -1;

  if (!terrain.isSolid(nextX + moveDir * 3, u.y - 6)) {
    u.x = nextX;
  } else {
    // Try stepping out onto bank
    let climbed = false;
    for (let step = 1; step <= MAX_STEP_UP + 2; step++) {
      if (
        !terrain.isSolid(nextX + moveDir * 3, u.y - step - 2) &&
        !terrain.isSolid(nextX + moveDir * 3, u.y - step - 10)
      ) {
        u.x = nextX;
        u.y -= step;
        climbed = true;
        break;
      }
    }
    if (!climbed) {
      u.dir = (u.dir === 1 ? -1 : 1) as 1 | -1;
    }
  }
  u.fallStartY = u.y;
}

function detonateUnit(u: Unit, ctx: UnitStepContext): void {
  ctx.terrain.carveCircle(u.x, u.y - 6, 23);
  ctx.audio.explosion();
  u.state = 'dead';
  ctx.onUnitDied();

  const colors = ['#fbbf24', '#f97316', '#ef4444', '#a8764c'];
  for (let i = 0; i < 26; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 35 + Math.random() * 135;
    ctx.spawnParticle({
      x: u.x,
      y: u.y - 6,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 35,
      life: 0.4 + Math.random() * 0.45,
      maxLife: 0.85,
      color: colors[i % colors.length],
      size: 2.2 + Math.random() * 2.5,
      gravity: 240,
    });
  }
}

function killUnit(
  u: Unit,
  ctx: UnitStepContext,
  particles: boolean,
  color = '#ef4444'
): void {
  u.state = 'dead';
  ctx.audio.splat();
  ctx.onUnitDied();
  if (!particles) return;
  for (let i = 0; i < 12; i++) {
    ctx.spawnParticle({
      x: u.x,
      y: u.y - 5,
      vx: (Math.random() - 0.5) * 90,
      vy: -25 - Math.random() * 75,
      life: 0.35 + Math.random() * 0.3,
      maxLife: 0.65,
      color,
      size: 2 + Math.random() * 1.8,
      gravity: 260,
    });
  }
}

function spawnDirtChips(x: number, y: number, spawn: (p: Particle) => void): void {
  for (let i = 0; i < 3; i++) {
    spawn({
      x: x + (Math.random() - 0.5) * 6,
      y: y + (Math.random() - 0.5) * 4,
      vx: (Math.random() - 0.5) * 55,
      vy: -20 - Math.random() * 45,
      life: 0.28 + Math.random() * 0.2,
      maxLife: 0.48,
      color: i === 0 ? '#c28b59' : '#7a5234',
      size: 2,
      gravity: 260,
    });
  }
}
