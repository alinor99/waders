import {
  FLUID_CELL,
  FLUID_COLS,
  FLUID_ROWS,
  Material,
  Particle,
  WaterPool,
  WaterSource,
  WaterSwitch,
} from './types';
import { Terrain } from './terrain';

const MAX_MASS = 1.0;
const MIN_MASS = 0.005;
const MAX_COMPRESS = 0.04;
const MIN_FLOW = 0.002;

export interface FluidStepCallbacks {
  onLavaCooled?: (x: number, y: number) => void;
  onSwitchTriggered?: (sw: WaterSwitch) => void;
  spawnParticle?: (p: Particle) => void;
}

export class FluidSim {
  readonly cols = FLUID_COLS;
  readonly rows = FLUID_ROWS;
  readonly cellSize = FLUID_CELL;

  mass: Float32Array;
  private nextMass: Float32Array;
  flowX: Float32Array;
  private nextFlowX: Float32Array;
  private blocked: Uint8Array;
  private tickParity = 0;

  constructor() {
    const total = this.cols * this.rows;
    this.mass = new Float32Array(total);
    this.nextMass = new Float32Array(total);
    this.flowX = new Float32Array(total);
    this.nextFlowX = new Float32Array(total);
    this.blocked = new Uint8Array(total);
  }

  clear(): void {
    this.mass.fill(0);
    this.nextMass.fill(0);
    this.flowX.fill(0);
    this.nextFlowX.fill(0);
  }

  seedPools(pools: WaterPool[], terrain: Terrain): void {
    for (const pool of pools) {
      const c0 = Math.max(0, Math.floor(pool.x / this.cellSize));
      const r0 = Math.max(0, Math.floor(pool.y / this.cellSize));
      const c1 = Math.min(this.cols, Math.ceil((pool.x + pool.w) / this.cellSize));
      const r1 = Math.min(this.rows, Math.ceil((pool.y + pool.h) / this.cellSize));
      for (let r = r0; r < r1; r++) {
        for (let c = c0; c < c1; c++) {
          if (!this.isCellSolid(c, r, terrain)) {
            this.mass[r * this.cols + c] = MAX_MASS;
          }
        }
      }
    }
  }

  addWaterAtPixel(x: number, y: number, amount: number): void {
    const c = Math.floor(x / this.cellSize);
    const r = Math.floor(y / this.cellSize);
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return;
    const idx = r * this.cols + c;
    this.mass[idx] = Math.min(MAX_MASS + MAX_COMPRESS, this.mass[idx] + amount);
  }

  getWaterAtPixel(x: number, y: number): { mass: number; flowX: number } {
    const c = Math.floor(x / this.cellSize);
    const r = Math.floor(y / this.cellSize);
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) {
      return { mass: 0, flowX: 0 };
    }
    const idx = r * this.cols + c;
    return { mass: this.mass[idx], flowX: this.flowX[idx] };
  }

  cloneState(): { mass: Float32Array; flowX: Float32Array } {
    return {
      mass: this.mass.slice(),
      flowX: this.flowX.slice(),
    };
  }

  restoreState(mass: Float32Array, flowX: Float32Array): void {
    this.mass.set(mass);
    this.flowX.set(flowX);
  }

  private isCellSolid(c: number, r: number, terrain: Terrain): boolean {
    const px = c * this.cellSize;
    const py = r * this.cellSize;
    // Sample 4 corners of the 4x4 cell; if >=3 are solid, treat cell as blocked
    let solidCount = 0;
    if (terrain.isSolid(px + 1, py + 1)) solidCount++;
    if (terrain.isSolid(px + 2, py + 1)) solidCount++;
    if (terrain.isSolid(px + 1, py + 2)) solidCount++;
    if (terrain.isSolid(px + 2, py + 2)) solidCount++;
    return solidCount >= 3;
  }

  private cellHasLava(c: number, r: number, terrain: Terrain): boolean {
    const px = c * this.cellSize;
    const py = r * this.cellSize;
    return (
      terrain.get(px + 1, py + 1) === Material.LAVA ||
      terrain.get(px + 2, py + 2) === Material.LAVA ||
      terrain.get(px + 1, py + 3) === Material.LAVA ||
      terrain.get(px + 3, py + 1) === Material.LAVA
    );
  }

  step(
    terrain: Terrain,
    sources: WaterSource[] | undefined,
    switches: WaterSwitch[],
    callbacks: FluidStepCallbacks
  ): void {
    // Emit from active water sources
    if (sources) {
      for (const src of sources) {
        const emitted = src.emitted ?? 0;
        if (src.maxTotal !== undefined && emitted >= src.maxTotal) continue;
        this.addWaterAtPixel(src.x, src.y, src.rate);
        src.emitted = emitted + src.rate;
      }
    }

    // Run 2 cellular automata substeps per game tick for responsive flowing
    for (let sub = 0; sub < 2; sub++) {
      this.substep(terrain, callbacks);
    }

    // Evaluate water-switch basins
    for (const sw of switches) {
      const c0 = Math.max(0, Math.floor(sw.x / this.cellSize));
      const r0 = Math.max(0, Math.floor(sw.y / this.cellSize));
      const c1 = Math.min(this.cols, Math.ceil((sw.x + sw.w) / this.cellSize));
      const r1 = Math.min(this.rows, Math.ceil((sw.y + sw.h) / this.cellSize));
      let totalCells = 0;
      let sumMass = 0;
      for (let r = r0; r < r1; r++) {
        const row = r * this.cols;
        for (let c = c0; c < c1; c++) {
          if (!this.blocked[row + c]) {
            totalCells++;
            sumMass += Math.min(1, this.mass[row + c]);
          }
        }
      }
      sw.fillRatio = totalCells > 0 ? Math.min(1, sumMass / totalCells) : 0;
      if (!sw.triggered && sw.fillRatio >= sw.threshold) {
        sw.triggered = true;
        callbacks.onSwitchTriggered?.(sw);
      }
    }
  }

  private substep(terrain: Terrain, callbacks: FluidStepCallbacks): void {
    const cols = this.cols;
    const rows = this.rows;
    const mass = this.mass;
    const next = this.nextMass;
    const nextFlow = this.nextFlowX;
    const blocked = this.blocked;

    next.set(mass);
    nextFlow.fill(0);

    // Refresh solid mask & displace any water inside newly-built terrain
    for (let r = 0; r < rows; r++) {
      const row = r * cols;
      for (let c = 0; c < cols; c++) {
        const idx = row + c;
        const solid = this.isCellSolid(c, r, terrain) ? 1 : 0;
        blocked[idx] = solid;
        if (solid && mass[idx] > 0) {
          // Push displaced water upward if possible
          if (r > 0 && !blocked[idx - cols]) {
            next[idx - cols] += mass[idx];
          }
          next[idx] = 0;
        }
      }
    }

    this.tickParity ^= 1;
    const leftToRight = this.tickParity === 0;

    for (let r = rows - 1; r >= 0; r--) {
      const row = r * cols;
      for (let i = 0; i < cols; i++) {
        const c = leftToRight ? i : cols - 1 - i;
        const idx = row + c;
        if (blocked[idx]) continue;

        let remaining = mass[idx];
        if (remaining < MIN_MASS) {
          if (remaining > 0) next[idx] = 0;
          continue;
        }

        // Lava cooling check (current cell and below/sides)
        const checkLava =
          this.cellHasLava(c, r, terrain) ||
          (r + 1 < rows && this.cellHasLava(c, r + 1, terrain)) ||
          (c > 0 && this.cellHasLava(c - 1, r, terrain)) ||
          (c + 1 < cols && this.cellHasLava(c + 1, r, terrain));

        if (checkLava) {
          const wx = c * this.cellSize + 2;
          const wy = r * this.cellSize + 4;
          const cooled = terrain.coolLavaRegion(wx, wy, 7);
          if (cooled > 0) {
            const consumed = Math.min(remaining, 0.14);
            remaining -= consumed;
            next[idx] -= consumed;
            callbacks.onLavaCooled?.(wx, wy);
            callbacks.spawnParticle?.({
              x: wx + (Math.random() - 0.5) * 6,
              y: wy - 2,
              vx: (Math.random() - 0.5) * 24,
              vy: -32 - Math.random() * 28,
              life: 0.45 + Math.random() * 0.35,
              maxLife: 0.8,
              color: 'rgba(226, 238, 245, 0.85)',
              size: 2.5 + Math.random() * 2,
              gravity: -18,
            });
            if (remaining < MIN_MASS) continue;
          }
        }

        // Drain off bottom of world
        if (r === rows - 1) {
          next[idx] = 0;
          continue;
        }

        // 1. Flow straight down
        const downIdx = idx + cols;
        if (!blocked[downIdx]) {
          const target = next[downIdx];
          const stable = getStableState(remaining + target);
          let flow = Math.max(0, Math.min(remaining, stable - target));
          if (flow > MIN_FLOW) {
            flow *= 0.88;
            next[idx] -= flow;
            next[downIdx] += flow;
            remaining -= flow;
          }
        }
        if (remaining < MIN_MASS) continue;

        // 2. Flow diagonally down-left / down-right for natural pouring
        const firstDir = leftToRight ? -1 : 1;
        for (let d = 0; d < 2; d++) {
          const dc = d === 0 ? firstDir : -firstDir;
          const nc = c + dc;
          if (nc < 0 || nc >= cols) continue;
          const diagIdx = downIdx + dc;
          if (!blocked[diagIdx] && !blocked[idx + dc]) {
            const avail = MAX_MASS - next[diagIdx];
            if (avail > MIN_FLOW) {
              const flow = Math.min(remaining * 0.45, avail * 0.55);
              if (flow > MIN_FLOW) {
                next[idx] -= flow;
                next[diagIdx] += flow;
                nextFlow[diagIdx] += dc * flow * 2.2;
                nextFlow[idx] += dc * flow * 1.4;
                remaining -= flow;
              }
            }
          }
        }
        if (remaining < MIN_MASS) continue;

        // 3. Horizontal dispersion / leveling
        for (let d = 0; d < 2; d++) {
          const dc = d === 0 ? firstDir : -firstDir;
          const nc = c + dc;
          if (nc < 0 || nc >= cols) continue;
          const sideIdx = idx + dc;
          if (!blocked[sideIdx]) {
            const diff = remaining - next[sideIdx];
            if (diff > MIN_FLOW) {
              const flow = Math.min(remaining * 0.4, diff * 0.38);
              if (flow > MIN_FLOW) {
                next[idx] -= flow;
                next[sideIdx] += flow;
                nextFlow[sideIdx] += dc * flow * 3.0;
                nextFlow[idx] += dc * flow * 1.5;
                remaining -= flow;
              }
            }
          }
        }

        // 4. Upward pressure release if over-compressed
        if (r > 0 && remaining > MAX_MASS) {
          const upIdx = idx - cols;
          if (!blocked[upIdx]) {
            const excess = (remaining - MAX_MASS) * 0.65;
            if (excess > MIN_FLOW) {
              next[idx] -= excess;
              next[upIdx] += excess;
            }
          }
        }
      }
    }

    // Clamp tiny values and swap buffers
    for (let i = 0; i < next.length; i++) {
      if (next[i] < MIN_MASS) {
        next[i] = 0;
        nextFlow[i] = 0;
      } else if (next[i] > MAX_MASS + MAX_COMPRESS) {
        next[i] = MAX_MASS + MAX_COMPRESS;
      }
      // Smooth horizontal flow velocity for unit pushing
      this.flowX[i] = this.flowX[i] * 0.65 + nextFlow[i] * 0.35;
    }

    const tmp = this.mass;
    this.mass = this.nextMass;
    this.nextMass = tmp;
  }

  render(ctx: CanvasRenderingContext2D, timeSec: number): void {
    const cols = this.cols;
    const rows = this.rows;
    const cs = this.cellSize;
    const mass = this.mass;

    // Draw translucent water body
    ctx.save();
    for (let r = 0; r < rows; r++) {
      const row = r * cols;
      const py = r * cs;
      for (let c = 0; c < cols; c++) {
        const m = mass[row + c];
        if (m < 0.04) continue;

        const aboveM = r > 0 ? mass[row - cols + c] : 0;
        const fillH = aboveM > 0.25 ? cs : Math.max(1.5, Math.min(cs, m * cs * 1.15));
        const yTop = py + (cs - fillH);
        const depthAlpha = Math.min(0.82, 0.42 + m * 0.36);

        ctx.fillStyle = `rgba(34, 168, 232, ${depthAlpha.toFixed(2)})`;
        ctx.fillRect(c * cs, yTop, cs, fillH + 0.5);

        // Surface highlight & animated foam shimmer on exposed top cells
        if (aboveM < 0.08) {
          const shimmer = 0.55 + 0.35 * Math.sin(timeSec * 5.2 + c * 0.45);
          ctx.fillStyle = `rgba(182, 238, 255, ${shimmer.toFixed(2)})`;
          ctx.fillRect(c * cs, yTop, cs, 1.4);
        }
      }
    }
    ctx.restore();
  }
}

function getStableState(totalMass: number): number {
  if (totalMass <= MAX_MASS) return totalMass;
  if (totalMass < 2 * MAX_MASS + MAX_COMPRESS) {
    return (MAX_MASS * MAX_MASS + totalMass * MAX_COMPRESS) / (MAX_MASS + MAX_COMPRESS);
  }
  return (totalMass + MAX_COMPRESS) / 2;
}
