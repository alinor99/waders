import {
  DoorSpec,
  Material,
  MaterialType,
  TerrainBuilderAPI,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './types';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hash2D(x: number, y: number): number {
  let n = (x * 374761393 + y * 668265263) | 0;
  n = ((n ^ (n >> 13)) * 1274126177) | 0;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

export interface TerrainTheme {
  dirtPrimary: string;
  dirtSecondary: string;
  dirtHighlight: string;
}

export class Terrain {
  readonly width = WORLD_WIDTH;
  readonly height = WORLD_HEIGHT;
  materials: Uint8Array;
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly imageData: ImageData;
  private dirty = true;

  private dirtRgb: [number, number, number] = [122, 86, 56];
  private dirtDarkRgb: [number, number, number] = [84, 57, 36];
  private dirtTopRgb: [number, number, number] = [106, 148, 72];

  constructor() {
    this.materials = new Uint8Array(this.width * this.height);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize offscreen terrain canvas');
    this.ctx = ctx;
    this.imageData = this.ctx.createImageData(this.width, this.height);
  }

  setTheme(theme: TerrainTheme): void {
    this.dirtRgb = hexToRgb(theme.dirtPrimary);
    this.dirtDarkRgb = hexToRgb(theme.dirtSecondary);
    this.dirtTopRgb = hexToRgb(theme.dirtHighlight);
  }

  clear(): void {
    this.materials.fill(Material.EMPTY);
    this.dirty = true;
  }

  getBuilderAPI(): TerrainBuilderAPI {
    return {
      fillRect: (x, y, w, h, mat) => this.fillRect(x, y, w, h, mat),
      fillCircle: (cx, cy, r, mat) => this.fillCircle(cx, cy, r, mat),
      fillPolygon: (pts, mat) => this.fillPolygon(pts, mat),
      carveRect: (x, y, w, h) => this.carveRect(x, y, w, h, true),
      carveCircle: (cx, cy, r) => this.carveCircle(cx, cy, r, true),
      drawSpikes: (x, y, w, h) => this.drawSpikes(x, y, w, h),
    };
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  get(x: number, y: number): MaterialType {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= this.width) return Material.STEEL;
    if (iy < 0) return Material.EMPTY;
    if (iy >= this.height) return Material.EMPTY;
    return this.materials[iy * this.width + ix] as MaterialType;
  }

  isSolid(x: number, y: number): boolean {
    const m = this.get(x, y);
    return (
      m === Material.DIRT ||
      m === Material.STEEL ||
      m === Material.OBSIDIAN ||
      m === Material.BRIDGE ||
      m === Material.DOOR
    );
  }

  isDestructible(x: number, y: number): boolean {
    const m = this.get(x, y);
    return m === Material.DIRT || m === Material.OBSIDIAN || m === Material.BRIDGE;
  }

  isSteel(x: number, y: number): boolean {
    return this.get(x, y) === Material.STEEL;
  }

  isLava(x: number, y: number): boolean {
    return this.get(x, y) === Material.LAVA;
  }

  isHazard(x: number, y: number): boolean {
    const m = this.get(x, y);
    return m === Material.LAVA || m === Material.SPIKES;
  }

  setPixel(x: number, y: number, mat: MaterialType): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return;
    const idx = iy * this.width + ix;
    if (this.materials[idx] === mat) return;
    this.materials[idx] = mat;
    this.writeVisualPixel(ix, iy, mat);
    this.dirty = true;
  }

  fillRect(x: number, y: number, w: number, h: number, mat: MaterialType): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      const row = py * this.width;
      for (let px = x0; px < x1; px++) {
        this.materials[row + px] = mat;
      }
    }
    this.dirty = true;
  }

  fillCircle(cx: number, cy: number, r: number, mat: MaterialType): void {
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + r));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + r));
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      const row = py * this.width;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        if (dx * dx + dy * dy <= r2) {
          this.materials[row + px] = mat;
        }
      }
    }
    this.dirty = true;
  }

  fillPolygon(points: Array<[number, number]>, mat: MaterialType): void {
    if (points.length < 3) return;
    let minX = this.width;
    let minY = this.height;
    let maxX = 0;
    let maxY = 0;
    for (const [px, py] of points) {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    const x0 = Math.max(0, Math.floor(minX));
    const y0 = Math.max(0, Math.floor(minY));
    const x1 = Math.min(this.width - 1, Math.ceil(maxX));
    const y1 = Math.min(this.height - 1, Math.ceil(maxY));

    for (let py = y0; py <= y1; py++) {
      const row = py * this.width;
      for (let px = x0; px <= x1; px++) {
        if (pointInPolygon(px + 0.5, py + 0.5, points)) {
          this.materials[row + px] = mat;
        }
      }
    }
    this.dirty = true;
  }

  drawSpikes(x: number, y: number, w: number, h: number): void {
    const toothWidth = 8;
    const x0 = Math.max(0, Math.floor(x));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y0 = Math.max(0, Math.floor(y));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let px = x0; px < x1; px++) {
      const local = (px - x0) % toothWidth;
      const distFromPeak = Math.abs(local - toothWidth / 2) / (toothWidth / 2);
      const toothTop = y0 + Math.floor(distFromPeak * (y1 - y0));
      for (let py = toothTop; py < y1; py++) {
        this.materials[py * this.width + px] = Material.SPIKES;
      }
    }
    this.dirty = true;
  }

  carveRect(x: number, y: number, w: number, h: number, force = false): number {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    let removed = 0;
    for (let py = y0; py < y1; py++) {
      const row = py * this.width;
      for (let px = x0; px < x1; px++) {
        const idx = row + px;
        const m = this.materials[idx];
        if (
          force ||
          m === Material.DIRT ||
          m === Material.OBSIDIAN ||
          m === Material.BRIDGE
        ) {
          if (m !== Material.EMPTY) {
            this.materials[idx] = Material.EMPTY;
            this.writeVisualPixel(px, py, Material.EMPTY);
            removed++;
          }
        }
      }
    }
    if (removed > 0) this.dirty = true;
    return removed;
  }

  carveCircle(cx: number, cy: number, r: number, force = false): number {
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + r));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + r));
    let removed = 0;
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      const row = py * this.width;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        if (dx * dx + dy * dy <= r2) {
          const idx = row + px;
          const m = this.materials[idx];
          if (
            force ||
            m === Material.DIRT ||
            m === Material.OBSIDIAN ||
            m === Material.BRIDGE
          ) {
            if (m !== Material.EMPTY) {
              this.materials[idx] = Material.EMPTY;
              this.writeVisualPixel(px, py, Material.EMPTY);
              removed++;
            }
          }
        }
      }
    }
    if (removed > 0) this.dirty = true;
    return removed;
  }

  placeBridgeBrick(x: number, y: number, w: number, h: number): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      const row = py * this.width;
      for (let px = x0; px < x1; px++) {
        const idx = row + px;
        if (this.materials[idx] === Material.EMPTY) {
          this.materials[idx] = Material.BRIDGE;
          this.writeVisualPixel(px, py, Material.BRIDGE);
        }
      }
    }
    this.dirty = true;
  }

  /** Converts lava pixels in a radius to walkable obsidian rock. Returns count converted. */
  coolLavaRegion(cx: number, cy: number, radius: number): number {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + radius));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + radius));
    let cooled = 0;
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      const row = py * this.width;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        if (dx * dx + dy * dy <= r2) {
          const idx = row + px;
          if (this.materials[idx] === Material.LAVA) {
            this.materials[idx] = Material.OBSIDIAN;
            this.writeVisualPixel(px, py, Material.OBSIDIAN);
            cooled++;
          }
        }
      }
    }
    if (cooled > 0) this.dirty = true;
    return cooled;
  }

  applyDoorState(door: DoorSpec): void {
    const mat = door.open ? Material.EMPTY : Material.DOOR;
    const x0 = Math.max(0, Math.floor(door.x));
    const y0 = Math.max(0, Math.floor(door.y));
    const x1 = Math.min(this.width, Math.ceil(door.x + door.w));
    const y1 = Math.min(this.height, Math.ceil(door.y + door.h));
    for (let py = y0; py < y1; py++) {
      const row = py * this.width;
      for (let px = x0; px < x1; px++) {
        this.materials[row + px] = mat;
        this.writeVisualPixel(px, py, mat);
      }
    }
    this.dirty = true;
  }

  cloneMaterials(): Uint8Array {
    return this.materials.slice();
  }

  restoreMaterials(snapshot: Uint8Array): void {
    this.materials.set(snapshot);
    this.rebuildVisuals();
  }

  rebuildVisuals(): void {
    for (let y = 0; y < this.height; y++) {
      const row = y * this.width;
      for (let x = 0; x < this.width; x++) {
        this.writeVisualPixel(x, y, this.materials[row + x] as MaterialType);
      }
    }
    this.ctx.putImageData(this.imageData, 0, 0);
    this.dirty = false;
  }

  syncCanvas(): void {
    if (!this.dirty) return;
    this.ctx.putImageData(this.imageData, 0, 0);
    this.dirty = false;
  }

  private writeVisualPixel(x: number, y: number, mat: MaterialType): void {
    const data = this.imageData.data;
    const p = (y * this.width + x) * 4;

    if (mat === Material.EMPTY) {
      data[p] = 0;
      data[p + 1] = 0;
      data[p + 2] = 0;
      data[p + 3] = 0;
      return;
    }

    const n = hash2D(x, y);

    if (mat === Material.DIRT) {
      // Check if near surface (mossy/grassy top crust)
      const above1 = y >= 1 ? this.materials[(y - 1) * this.width + x] : Material.EMPTY;
      const above4 = y >= 4 ? this.materials[(y - 4) * this.width + x] : Material.EMPTY;
      if (above1 === Material.EMPTY || above4 === Material.EMPTY) {
        const shade = 0.88 + n * 0.24;
        data[p] = Math.min(255, this.dirtTopRgb[0] * shade);
        data[p + 1] = Math.min(255, this.dirtTopRgb[1] * shade);
        data[p + 2] = Math.min(255, this.dirtTopRgb[2] * shade);
        data[p + 3] = 255;
      } else {
        // Stratified earthy bands + subtle pebbles
        const band = Math.sin(y * 0.16 + Math.sin(x * 0.04) * 2.2) * 0.5 + 0.5;
        const mix = band * 0.6 + n * 0.4;
        const pebble = n > 0.94 ? 1.18 : n < 0.05 ? 0.78 : 1.0;
        data[p] = Math.min(
          255,
          (this.dirtDarkRgb[0] + (this.dirtRgb[0] - this.dirtDarkRgb[0]) * mix) * pebble
        );
        data[p + 1] = Math.min(
          255,
          (this.dirtDarkRgb[1] + (this.dirtRgb[1] - this.dirtDarkRgb[1]) * mix) * pebble
        );
        data[p + 2] = Math.min(
          255,
          (this.dirtDarkRgb[2] + (this.dirtRgb[2] - this.dirtDarkRgb[2]) * mix) * pebble
        );
        data[p + 3] = 255;
      }
      return;
    }

    if (mat === Material.STEEL) {
      // Riveted industrial steel plates (16x16 tiles)
      const tx = x & 15;
      const ty = y & 15;
      const border = tx === 0 || ty === 0 || tx === 15 || ty === 15;
      const rivet =
        (tx === 3 || tx === 12) && (ty === 3 || ty === 12);
      const diag = ((x + y) & 7) === 0 ? 6 : 0;
      let base = 104 + diag + (n - 0.5) * 10;
      if (border) base = tx === 0 || ty === 0 ? 138 : 66;
      if (rivet) base = 168;
      data[p] = Math.max(0, Math.min(255, base * 0.92));
      data[p + 1] = Math.max(0, Math.min(255, base * 0.98));
      data[p + 2] = Math.max(0, Math.min(255, base * 1.08));
      data[p + 3] = 255;
      return;
    }

    if (mat === Material.LAVA) {
      const wave = Math.sin(x * 0.14 + y * 0.18) * 0.5 + 0.5;
      const hot = wave * 0.65 + n * 0.35;
      data[p] = Math.min(255, 225 + hot * 30);
      data[p + 1] = Math.min(255, 58 + hot * 125);
      data[p + 2] = Math.min(255, 14 + hot * 24);
      data[p + 3] = 255;
      return;
    }

    if (mat === Material.SPIKES) {
      const sheen = ((x + y) & 3) === 0 ? 225 : 168;
      data[p] = sheen;
      data[p + 1] = sheen + 8;
      data[p + 2] = Math.min(255, sheen + 24);
      data[p + 3] = 255;
      return;
    }

    if (mat === Material.OBSIDIAN) {
      // Dark volcanic glass with subtle cyan-slate fracture lines
      const crack = ((x * 3 + y * 5) & 15) === 0 && n > 0.45;
      if (crack) {
        data[p] = 74;
        data[p + 1] = 102;
        data[p + 2] = 122;
      } else {
        const v = 34 + n * 24;
        data[p] = v * 0.95;
        data[p + 1] = v * 1.02;
        data[p + 2] = v * 1.24;
      }
      data[p + 3] = 255;
      return;
    }

    if (mat === Material.BRIDGE) {
      // Warm timber/amber planks
      const edge = y % 3 === 0;
      const grain = (n - 0.5) * 18;
      data[p] = Math.min(255, (edge ? 236 : 196) + grain);
      data[p + 1] = Math.min(255, (edge ? 184 : 138) + grain);
      data[p + 2] = Math.min(255, (edge ? 98 : 66) + grain);
      data[p + 3] = 255;
      return;
    }

    if (mat === Material.DOOR) {
      const stripe = ((x + y) >> 2) & 1;
      data[p] = stripe ? 224 : 56;
      data[p + 1] = stripe ? 156 : 64;
      data[p + 2] = stripe ? 42 : 76;
      data[p + 3] = 255;
    }
  }
}

function pointInPolygon(x: number, y: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-7) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
