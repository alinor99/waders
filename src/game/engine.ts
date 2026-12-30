import { SoundFX } from './audio';
import { FluidSim } from './fluid';
import { LEVELS } from './levels';
import { Terrain } from './terrain';
import {
  DoorSpec,
  GameHUDState,
  GameSnapshot,
  LevelConfig,
  Particle,
  SkillType,
  Unit,
  UpdraftZone,
  WaterSource,
  WaterSwitch,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZiplineAnchor,
} from './types';
import { assignSkillToUnit, canAssignSkill, createUnit, stepUnit } from './units';

const FIXED_DT = 1 / 60;
const SNAPSHOT_INTERVAL_TICKS = 120; // ~2 seconds of simulation time
const MAX_SNAPSHOTS = 30;

export class GameEngine {
  readonly terrain = new Terrain();
  readonly fluid = new FluidSim();
  readonly audio = new SoundFX();

  private level: LevelConfig = LEVELS[0];
  private units: Unit[] = [];
  private ziplines: ZiplineAnchor[] = [];
  private doors: DoorSpec[] = [];
  private waterSwitches: WaterSwitch[] = [];
  private waterSources: WaterSource[] = [];
  private updrafts: UpdraftZone[] = [];
  private particles: Particle[] = [];

  private skills: Record<SkillType, number> = {
    climber: 0,
    floater: 0,
    bomber: 0,
    blocker: 0,
    builder: 0,
    basher: 0,
    miner: 0,
    digger: 0,
    zipline: 0,
  };

  private selectedSkill: SkillType = 'digger';
  private releaseRate = 35;
  private paused = false;
  private speed: 1 | 2 | 4 = 1;
  private status: 'playing' | 'won' | 'lost' = 'playing';

  private tick = 0;
  private timeRemaining = 180;
  private spawnedCount = 0;
  private savedCount = 0;
  private deadCount = 0;
  private spawnAccumulator = 0;
  private nextUnitId = 1;
  private nextZiplineId = 1;
  private simAccumulator = 0;
  private nukeArmed = false;

  private snapshots: GameSnapshot[] = [];
  private pointerX = -100;
  private pointerY = -100;
  private pointerInside = false;
  private hoveredUnit: Unit | null = null;

  private onHUDUpdate?: (state: GameHUDState) => void;
  private onLevelComplete?: (levelId: number, savedPct: number) => void;

  constructor(
    onHUDUpdate?: (state: GameHUDState) => void,
    onLevelComplete?: (levelId: number, savedPct: number) => void
  ) {
    this.onHUDUpdate = onHUDUpdate;
    this.onLevelComplete = onLevelComplete;
  }

  loadLevel(levelIndex: number): void {
    const cfg = LEVELS[levelIndex] ?? LEVELS[0];
    this.level = cfg;

    this.terrain.setTheme(cfg.theme);
    this.terrain.clear();
    cfg.buildTerrain(this.terrain.getBuilderAPI());

    this.doors = cfg.doors.map((d) => ({ ...d, open: false }));
    for (const door of this.doors) {
      this.terrain.applyDoorState(door);
    }
    this.terrain.rebuildVisuals();

    this.waterSwitches = cfg.waterSwitches.map((sw) => ({
      ...sw,
      fillRatio: 0,
      triggered: false,
    }));
    this.waterSources = (cfg.waterSources ?? []).map((s) => ({
      ...s,
      emitted: 0,
    }));
    this.updrafts = cfg.updrafts.map((u) => ({ ...u }));

    this.fluid.clear();
    this.fluid.seedPools(cfg.waterPools, this.terrain);

    this.units = [];
    this.ziplines = [];
    this.particles = [];
    this.skills = { ...cfg.skills };
    this.releaseRate = cfg.defaultReleaseRate;
    this.paused = false;
    this.speed = 1;
    this.status = 'playing';
    this.tick = 0;
    this.timeRemaining = cfg.timeLimitSec;
    this.spawnedCount = 0;
    this.savedCount = 0;
    this.deadCount = 0;
    this.spawnAccumulator = 0.85; // First unit spawns quickly
    this.nextUnitId = 1;
    this.nextZiplineId = 1;
    this.simAccumulator = 0;
    this.nukeArmed = false;
    this.snapshots = [];

    // Pick first available skill
    const firstAvail = (Object.keys(this.skills) as SkillType[]).find(
      (k) => this.skills[k] > 0
    );
    if (firstAvail) this.selectedSkill = firstAvail;

    this.captureSnapshot();
    this.emitHUD();
  }

  restartLevel(): void {
    const idx = LEVELS.findIndex((l) => l.id === this.level.id);
    this.loadLevel(idx >= 0 ? idx : 0);
  }

  getLevel(): LevelConfig {
    return this.level;
  }

  setSelectedSkill(skill: SkillType): void {
    this.selectedSkill = skill;
    this.nukeArmed = false;
    this.updateHoveredUnit();
    this.emitHUD();
  }

  adjustReleaseRate(delta: number): void {
    this.releaseRate = Math.max(1, Math.min(99, this.releaseRate + delta));
    this.emitHUD();
  }

  togglePause(): void {
    if (this.status !== 'playing') return;
    this.paused = !this.paused;
    this.emitHUD();
  }

  cycleSpeed(): void {
    this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1;
    this.emitHUD();
  }

  triggerNuke(): void {
    if (this.status !== 'playing') return;
    if (!this.nukeArmed) {
      this.nukeArmed = true;
      this.emitHUD();
      return;
    }
    this.nukeArmed = false;
    this.spawnedCount = this.level.totalUnits; // Stop further spawns
    for (const u of this.units) {
      if (u.state !== 'saved' && u.state !== 'dead' && u.bomberTimer <= 0) {
        u.bomberTimer = 0.4 + Math.random() * 1.4;
      }
    }
    this.audio.assignSkill();
    this.emitHUD();
  }

  stepBack(): boolean {
    if (this.snapshots.length <= 1) return false;
    // Discard current or latest snapshot if very recent, then pop previous
    const snap = this.snapshots.pop();
    const target =
      snap && this.tick - snap.tick < 40 && this.snapshots.length > 0
        ? this.snapshots[this.snapshots.length - 1]
        : snap;
    if (!target) return false;

    this.tick = target.tick;
    this.timeRemaining = target.timeRemaining;
    this.releaseRate = target.releaseRate;
    this.spawnedCount = target.spawnedCount;
    this.savedCount = target.savedCount;
    this.deadCount = target.deadCount;
    this.spawnAccumulator = target.spawnAccumulator;
    this.nextUnitId = target.nextUnitId;
    this.nextZiplineId = target.nextZiplineId;
    this.skills = { ...target.skills };
    this.units = target.units.map((u) => ({ ...u }));
    this.ziplines = target.ziplines.map((z) => ({ ...z }));
    this.doors = target.doors.map((d) => ({ ...d }));
    this.waterSwitches = target.waterSwitches.map((sw) => ({ ...sw }));
    this.terrain.restoreMaterials(target.terrainMaterials);
    this.fluid.restoreState(target.fluidMass, target.fluidFlowX);
    this.waterSources.forEach((src, i) => {
      src.emitted = target.sourceEmitted[i] ?? 0;
    });
    this.particles = [];
    this.status = 'playing';
    this.nukeArmed = false;
    this.audio.rewind();
    this.updateHoveredUnit();
    this.emitHUD();
    return true;
  }

  setPointer(x: number, y: number, inside: boolean): void {
    this.pointerX = x;
    this.pointerY = y;
    this.pointerInside = inside;
    this.updateHoveredUnit();
  }

  handleCanvasClick(x: number, y: number): boolean {
    if (this.status !== 'playing') return false;
    this.pointerX = x;
    this.pointerY = y;
    this.pointerInside = true;
    this.updateHoveredUnit();

    const target = this.hoveredUnit;
    if (!target) return false;
    if (this.skills[this.selectedSkill] <= 0) return false;

    const assigned = assignSkillToUnit(
      target,
      this.selectedSkill,
      this.terrain,
      this.ziplines,
      () => this.nextZiplineId++,
      this.audio
    );
    if (assigned) {
      this.skills[this.selectedSkill]--;
      this.nukeArmed = false;
      this.emitHUD();
    }
    return assigned;
  }

  update(frameDt: number): void {
    const clampedDt = Math.min(0.05, frameDt);

    // Update cosmetic particles slightly even if finished
    this.updateParticles(this.paused ? 0 : clampedDt * this.speed);

    if (this.paused || this.status !== 'playing') {
      this.updateHoveredUnit();
      return;
    }

    this.simAccumulator += clampedDt * this.speed;
    let steps = 0;
    const maxSteps = 8;

    while (this.simAccumulator >= FIXED_DT && steps < maxSteps) {
      this.stepSimulation(FIXED_DT);
      this.simAccumulator -= FIXED_DT;
      steps++;
      if (this.status !== 'playing') break;
    }

    this.updateHoveredUnit();
    if (this.tick % 6 === 0) {
      this.emitHUD();
    }
  }

  private stepSimulation(dt: number): void {
    this.tick++;
    this.timeRemaining = Math.max(0, this.timeRemaining - dt);

    // Spawner logic: releaseRate 1 => 3.2s interval, 99 => 0.35s interval
    if (this.spawnedCount < this.level.totalUnits) {
      const interval = 3.2 - ((this.releaseRate - 1) / 98) * 2.85;
      this.spawnAccumulator += dt / interval;
      if (this.spawnAccumulator >= 1) {
        this.spawnAccumulator -= 1;
        this.units.push(
          createUnit(
            this.nextUnitId++,
            this.level.spawner.x,
            this.level.spawner.y + 12,
            this.level.spawner.dir
          )
        );
        this.spawnedCount++;
      }
    }

    // Fluid cellular automata step
    this.fluid.step(this.terrain, this.waterSources, this.waterSwitches, {
      onLavaCooled: () => this.audio.lavaHiss(),
      onSwitchTriggered: (sw) => {
        this.audio.switchUnlock();
        for (const doorId of sw.linkedDoorIds) {
          const door = this.doors.find((d) => d.id === doorId);
          if (door && !door.open) {
            door.open = true;
            this.terrain.applyDoorState(door);
          }
        }
      },
      spawnParticle: (p) => this.spawnParticle(p),
    });

    // Step all units
    const stepCtx = {
      terrain: this.terrain,
      fluid: this.fluid,
      units: this.units,
      updrafts: this.updrafts,
      ziplines: this.ziplines,
      exit: this.level.exit,
      waterMode: this.level.waterMode,
      audio: this.audio,
      spawnParticle: (p: Particle) => this.spawnParticle(p),
      onUnitSaved: () => {
        this.savedCount++;
      },
      onUnitDied: () => {
        this.deadCount++;
      },
    };

    for (const u of this.units) {
      stepUnit(u, dt, stepCtx);
    }

    // Updraft ambient wind particles
    for (const z of this.updrafts) {
      if (Math.random() < 0.35) {
        this.spawnParticle({
          x: z.x + Math.random() * z.w,
          y: z.y + z.h - 4,
          vx: (Math.random() - 0.5) * 10,
          vy: -z.strength * (0.9 + Math.random() * 0.4),
          life: (z.h / z.strength) * 0.85,
          maxLife: z.h / z.strength,
          color: 'rgba(186, 230, 253, 0.55)',
          size: 2,
          gravity: 0,
        });
      }
    }

    // Periodic rewind snapshot (~2 seconds)
    if (this.tick % SNAPSHOT_INTERVAL_TICKS === 0) {
      this.captureSnapshot();
    }

    // Check win / loss conditions
    const activeCount = this.units.filter(
      (u) => u.state !== 'saved' && u.state !== 'dead'
    ).length;
    const allDone =
      this.spawnedCount >= this.level.totalUnits && activeCount === 0;

    if (allDone || this.timeRemaining <= 0) {
      if (this.savedCount >= this.level.requiredSaved) {
        this.status = 'won';
        this.audio.win();
        const pct = Math.round((this.savedCount / this.level.totalUnits) * 100);
        this.onLevelComplete?.(this.level.id, pct);
      } else {
        this.status = 'lost';
        this.audio.lose();
      }
      this.emitHUD();
    }
  }

  private captureSnapshot(): void {
    const fluidCopy = this.fluid.cloneState();
    this.snapshots.push({
      tick: this.tick,
      timeRemaining: this.timeRemaining,
      releaseRate: this.releaseRate,
      spawnedCount: this.spawnedCount,
      savedCount: this.savedCount,
      deadCount: this.deadCount,
      spawnAccumulator: this.spawnAccumulator,
      nextUnitId: this.nextUnitId,
      nextZiplineId: this.nextZiplineId,
      skills: { ...this.skills },
      units: this.units.map((u) => ({ ...u })),
      ziplines: this.ziplines.map((z) => ({ ...z })),
      doors: this.doors.map((d) => ({ ...d })),
      waterSwitches: this.waterSwitches.map((sw) => ({ ...sw })),
      terrainMaterials: this.terrain.cloneMaterials(),
      fluidMass: fluidCopy.mass,
      fluidFlowX: fluidCopy.flowX,
      sourceEmitted: this.waterSources.map((s) => s.emitted ?? 0),
    });
    if (this.snapshots.length > MAX_SNAPSHOTS) {
      this.snapshots.shift();
    }
  }

  private updateHoveredUnit(): void {
    if (!this.pointerInside) {
      this.hoveredUnit = null;
      return;
    }
    let best: Unit | null = null;
    let bestScore = Infinity;

    for (const u of this.units) {
      if (u.state === 'saved' || u.state === 'dead') continue;
      const dist = Math.hypot(u.x - this.pointerX, u.y - 8 - this.pointerY);
      if (dist > 22) continue;
      // Prioritize units that can accept the currently selected skill
      const eligible = canAssignSkill(u, this.selectedSkill) ? 0 : 12;
      const score = dist + eligible;
      if (score < bestScore) {
        bestScore = score;
        best = u;
      }
    }
    this.hoveredUnit = best;
  }

  private spawnParticle(p: Particle): void {
    if (this.particles.length >= 260) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private updateParticles(dt: number): void {
    if (dt <= 0) return;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  getHUDState(): GameHUDState {
    const activeCount = this.units.filter(
      (u) => u.state !== 'saved' && u.state !== 'dead'
    ).length;

    let hoveredUnitText = '';
    if (this.hoveredUnit) {
      const badges = [
        this.hoveredUnit.isClimber ? 'C' : '',
        this.hoveredUnit.isFloater ? 'F' : '',
      ]
        .filter(Boolean)
        .join('');
      hoveredUnitText = `${this.hoveredUnit.state.toUpperCase()}${badges ? ` [${badges}]` : ''}`;
    }

    return {
      levelId: this.level.id,
      levelName: this.level.name,
      levelSubtitle: this.level.subtitle,
      hint: this.level.hint,
      status: this.status,
      paused: this.paused,
      speed: this.speed,
      releaseRate: this.releaseRate,
      selectedSkill: this.selectedSkill,
      skills: { ...this.skills },
      totalUnits: this.level.totalUnits,
      spawnedCount: this.spawnedCount,
      activeCount,
      savedCount: this.savedCount,
      requiredSaved: this.level.requiredSaved,
      deadCount: this.deadCount,
      timeRemaining: this.timeRemaining,
      rewindCount: Math.max(0, this.snapshots.length - 1),
      hoveredUnitText,
      nukeArmed: this.nukeArmed,
      waterMode: this.level.waterMode,
    };
  }

  private emitHUD(): void {
    this.onHUDUpdate?.(this.getHUDState());
  }

  render(ctx: CanvasRenderingContext2D, nowMs: number): void {
    const timeSec = nowMs * 0.001;
    this.terrain.syncCanvas();

    // 1. Subterranean background gradient + subtle cavern strata
    const bg = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
    bg.addColorStop(0, this.level.theme.skyTop);
    bg.addColorStop(1, this.level.theme.skyBottom);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Subtle background cavern silhouettes
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let i = 0; i < 6; i++) {
      const rx = ((i * 193 + this.level.id * 71) % WORLD_WIDTH) - 40;
      const rw = 110 + (i % 3) * 45;
      ctx.fillRect(rx, 0, rw, WORLD_HEIGHT);
    }

    // 2. Updraft zones (behind terrain/units)
    for (const z of this.updrafts) {
      const grad = ctx.createLinearGradient(0, z.y + z.h, 0, z.y);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.24)');
      grad.addColorStop(0.7, 'rgba(186, 230, 253, 0.12)');
      grad.addColorStop(1, 'rgba(186, 230, 253, 0.02)');
      ctx.fillStyle = grad;
      ctx.fillRect(z.x, z.y, z.w, z.h);

      // Animated rising wind chevrons
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.35)';
      ctx.lineWidth = 1.5;
      for (let col = 0; col < 3; col++) {
        const cx = z.x + ((col + 0.5) / 3) * z.w;
        const offset = ((timeSec * 85 + col * 42) % z.h);
        const cy = z.y + z.h - offset;
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy + 5);
        ctx.lineTo(cx, cy - 3);
        ctx.lineTo(cx + 8, cy + 5);
        ctx.stroke();
      }
    }

    // 3. Water-switch basin markers (behind fluid)
    for (const sw of this.waterSwitches) {
      ctx.save();
      ctx.strokeStyle = sw.triggered ? '#4ade80' : 'rgba(56, 189, 248, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(sw.x, sw.y, sw.w, sw.h);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 4. Destructible terrain offscreen canvas
    ctx.drawImage(this.terrain.canvas, 0, 0);

    // 4b. Water-switch fill meter badges (above terrain)
    for (const sw of this.waterSwitches) {
      ctx.save();
      const pct = Math.min(100, Math.round((sw.fillRatio / sw.threshold) * 100));
      const label = sw.triggered ? 'GATE UNLOCKED' : `BASIN ${pct}%`;
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(12, 18, 24, 0.88)';
      ctx.fillRect(sw.x + sw.w / 2 - 46, sw.y + sw.h + 10, 92, 16);
      ctx.strokeStyle = sw.triggered ? '#4ade80' : 'rgba(56, 189, 248, 0.65)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sw.x + sw.w / 2 - 46, sw.y + sw.h + 10, 92, 16);
      ctx.fillStyle = sw.triggered ? '#4ade80' : '#7dd3fc';
      ctx.fillText(label, sw.x + sw.w / 2, sw.y + sw.h + 22);
      ctx.restore();
    }

    // 5. Dynamic fluid simulation layer
    this.fluid.render(ctx, timeSec);

    // 6. Spawner trapdoor & Exit portal
    this.renderSpawner(ctx, timeSec);
    this.renderExit(ctx, timeSec);

    // 7. Door status indicator
    for (const door of this.doors) {
      if (!door.open) {
        ctx.strokeStyle = door.color;
        ctx.lineWidth = 2;
        ctx.strokeRect(door.x + 1, door.y + 1, door.w - 2, door.h - 2);
      } else {
        ctx.strokeStyle = 'rgba(74, 222, 128, 0.35)';
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(door.x + 1, door.y + 1, door.w - 2, door.h - 2);
        ctx.setLineDash([]);
      }
    }

    // 8. Ziplines
    for (const z of this.ziplines) {
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(z.x1, z.y1);
      ctx.lineTo(z.x2, z.y2);
      ctx.stroke();

      // Anchor bolts
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(z.x1, z.y1, 4, 0, Math.PI * 2);
      ctx.arc(z.x2, z.y2, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 9. Units
    for (const u of this.units) {
      if (u.state === 'saved' || u.state === 'dead') continue;
      this.renderUnit(ctx, u, timeSec);
    }

    // 10. Particles
    for (const p of this.particles) {
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // 11. Hover crosshair & unit highlight
    if (this.pointerInside && this.status === 'playing') {
      this.renderCursorAndHover(ctx);
    }

    // 12. Tactical Pause banner overlay inside canvas
    if (this.paused && this.status === 'playing') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(WORLD_WIDTH / 2 - 124, 14, 248, 28);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(WORLD_WIDTH / 2 - 124, 14, 248, 28);
      ctx.fillStyle = '#fde68a';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('TACTICAL PAUSE — ASSIGN SKILLS', WORLD_WIDTH / 2, 32);
      ctx.restore();
    }
  }

  private renderSpawner(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const { x, y } = this.level.spawner;
    ctx.save();
    // Overhead hatch frame
    ctx.fillStyle = '#334155';
    ctx.fillRect(x - 20, y - 10, 40, 12);
    ctx.fillStyle = '#64748b';
    ctx.fillRect(x - 16, y - 8, 32, 4);

    // Open hatch flaps
    const pulse = this.spawnedCount < this.level.totalUnits ? Math.sin(timeSec * 6) * 2 : 0;
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(x - 18, y + 2, 6, 8 + pulse);
    ctx.fillRect(x + 12, y + 2, 6, 8 + pulse);

    // Glowing drop aperture
    ctx.fillStyle = 'rgba(251, 191, 36, 0.28)';
    ctx.fillRect(x - 11, y + 2, 22, 6);
    ctx.restore();
  }

  private renderExit(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const { x, y } = this.level.exit;
    ctx.save();
    // Stone archway
    ctx.fillStyle = '#475569';
    ctx.fillRect(x - 18, y - 34, 36, 34);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x - 20, y - 38, 40, 6);

    // Glowing portal interior
    const glow = 0.65 + 0.25 * Math.sin(timeSec * 4.5);
    const grad = ctx.createRadialGradient(x, y - 15, 2, x, y - 15, 16);
    grad.addColorStop(0, `rgba(111, 255, 233, ${glow.toFixed(2)})`);
    grad.addColorStop(1, 'rgba(13, 148, 136, 0.85)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y - 14, 12, Math.PI, 0);
    ctx.lineTo(x + 12, y);
    ctx.lineTo(x - 12, y);
    ctx.closePath();
    ctx.fill();

    // Exit sign
    ctx.fillStyle = '#5eead4';
    ctx.font = '700 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('EXIT', x, y - 42);
    ctx.restore();
  }

  private renderUnit(ctx: CanvasRenderingContext2D, u: Unit, timeSec: number): void {
    const x = Math.round(u.x);
    const y = Math.round(u.y);
    ctx.save();

    // Parachute when floating
    if (u.state === 'floating') {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - 9, y - 18);
      ctx.lineTo(x - 2, y - 10);
      ctx.moveTo(x + 9, y - 18);
      ctx.lineTo(x + 2, y - 10);
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(x, y - 18, 10, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(x, y - 18, 10, Math.PI * 1.25, Math.PI * 1.75);
      ctx.lineTo(x, y - 18);
      ctx.closePath();
      ctx.fill();
    }

    // Zipline pulley handle
    if (u.state === 'ziplining') {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y - 15);
      ctx.lineTo(x, y - 10);
      ctx.stroke();
    }

    // Tunic color reflects active role
    let tunic = '#38bdf8'; // Classic bright cyan-blue wader coat
    if (u.state === 'blocking') tunic = '#ef4444';
    else if (u.state === 'building') tunic = '#f59e0b';
    else if (u.state === 'bashing' || u.state === 'mining' || u.state === 'digging') tunic = '#fb923c';
    else if (u.state === 'swimming') tunic = '#22d3ee';
    else if (u.isClimber || u.isFloater) tunic = '#34d399';

    // Legs (animated stride)
    const stride =
      u.state === 'walking' || u.state === 'climbing'
        ? Math.sin(u.animFrame * 1.6) * 2.5
        : 0;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x - 3 + stride, y - 4, 2.5, 4);
    ctx.fillRect(x + 0.5 - stride, y - 4, 2.5, 4);

    // Body / coat
    ctx.fillStyle = tunic;
    ctx.fillRect(x - 3.5, y - 10, 7, 6.5);

    // Blocker outstretched arms
    if (u.state === 'blocking') {
      ctx.fillStyle = '#fca5a5';
      ctx.fillRect(x - 6.5, y - 9, 3, 2);
      ctx.fillRect(x + 3.5, y - 9, 3, 2);
    }

    // Head
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(x - 2.5, y - 14, 5, 4);

    // Hair / cap (facing direction dot)
    ctx.fillStyle = u.isClimber ? '#a3e635' : '#2dd4bf';
    ctx.fillRect(x - 3, y - 15.5, 6, 2.2);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(u.dir === 1 ? x + 1 : x - 2, y - 12.5, 1.4, 1.4);

    // Tool hint for diggers/miners/bashers
    if (u.state === 'bashing' || u.state === 'mining' || u.state === 'digging') {
      const swing = Math.sin(timeSec * 22) * 3;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(x + u.dir * 4, y - 9 + swing, 3, 2);
    }

    // Bomber countdown number above head
    if (u.bomberTimer > 0) {
      const sec = Math.ceil(u.bomberTimer);
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(String(sec), x + 1, y - 19);
      ctx.fillStyle = sec <= 2 ? '#ef4444' : '#fde047';
      ctx.fillText(String(sec), x, y - 20);
    }

    ctx.restore();
  }

  private renderCursorAndHover(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    const x = this.pointerX;
    const y = this.pointerY;

    if (this.hoveredUnit) {
      const u = this.hoveredUnit;
      const eligible =
        this.skills[this.selectedSkill] > 0 &&
        canAssignSkill(u, this.selectedSkill);
      ctx.strokeStyle = eligible ? '#4ade80' : '#f87171';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(u.x - 9, u.y - 19, 18, 22);
    }

    // Crisp crosshair at cursor
    ctx.strokeStyle = this.hoveredUnit ? '#fde047' : 'rgba(248, 250, 252, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x - 8, y);
    ctx.lineTo(x - 3, y);
    ctx.moveTo(x + 3, y);
    ctx.lineTo(x + 8, y);
    ctx.moveTo(x, y - 8);
    ctx.lineTo(x, y - 3);
    ctx.moveTo(x, y + 3);
    ctx.lineTo(x, y + 8);
    ctx.stroke();
    ctx.restore();
  }
}
