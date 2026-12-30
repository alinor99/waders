import './style.css';
import { GameEngine } from './game/engine';
import { LEVELS } from './game/levels';
import {
  GameHUDState,
  SKILL_META,
  SKILL_ORDER,
  SkillType,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './game/types';

const STORAGE_KEY = 'waders_progress_v1';

interface ProgressMap {
  [levelId: number]: number; // best saved percentage
}

function loadProgress(): ProgressMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ProgressMap) : {};
  } catch {
    return {};
  }
}

function saveProgress(levelId: number, pct: number): void {
  const prog = loadProgress();
  if (!prog[levelId] || pct > prog[levelId]) {
    prog[levelId] = pct;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prog));
    } catch {
      // Ignore storage quota errors
    }
  }
}

const SKILL_ICONS: Record<SkillType, string> = {
  climber: `<svg class="skill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 20V4"/><path d="M12 18l-4-4 4-4"/><path d="M16 14l-4-4 4-4"/></svg>`,
  floater: `<svg class="skill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12a8 8 0 0 1 16 0Z"/><path d="M6 12l6 8 6-8"/></svg>`,
  bomber: `<svg class="skill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="14" r="6"/><path d="M15 9l3-3"/><path d="M18 4l2 2"/></svg>`,
  blocker: `<svg class="skill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="6" r="2.5"/><path d="M4 12h16"/><path d="M12 10v10"/></svg>`,
  builder: `<svg class="skill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19h5v-4h5v-4h6"/></svg>`,
  basher: `<svg class="skill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12h13"/><path d="M13 7l5 5-5 5"/></svg>`,
  miner: `<svg class="skill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 5l13 13"/><path d="M12 18h6v-6"/></svg>`,
  digger: `<svg class="skill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4v14"/><path d="M7 13l5 5 5-5"/></svg>`,
  zipline: `<svg class="skill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="5" cy="7" r="2"/><circle cx="19" cy="17" r="2"/><path d="M7 8.5L17 15.5"/></svg>`,
};

class WadersApp {
  private readonly root: HTMLElement;
  private readonly engine: GameEngine;
  private screen: 'menu' | 'play' = 'menu';
  private rafId = 0;
  private lastTime = 0;
  private summaryShownForStatus: 'playing' | 'won' | 'lost' = 'playing';

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private summaryDialog: HTMLDialogElement | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.engine = new GameEngine(
      (state) => this.syncHUD(state),
      (levelId, pct) => saveProgress(levelId, pct)
    );
    this.bindGlobalKeys();
    this.renderMenu();
  }

  private renderMenu(): void {
    this.screen = 'menu';
    cancelAnimationFrame(this.rafId);
    const progress = loadProgress();

    this.root.innerHTML = `
      <main class="menu-screen">
        <header class="menu-header">
          <div>
            <h1 class="brand-title">wader<span>s</span></h1>
            <p class="brand-tagline">Lemmings-style excavation meets dynamic fluid physics.</p>
          </div>
          <div class="menu-controls-hint">
            <div>1-9 Select Skill &middot; Space Tactical Pause</div>
            <div>Z Rewind (~2s) &middot; F Speed &middot; R Restart &middot; M Mute</div>
          </div>
        </header>

        <section class="level-grid" aria-label="Level Select">
          ${LEVELS.map((lvl, idx) => {
            const best = progress[lvl.id];
            const goalPct = Math.round((lvl.requiredSaved / lvl.totalUnits) * 100);
            return `
              <button class="level-card" data-level-idx="${idx}" id="level-card-${lvl.id}">
                <div class="level-card-top">
                  <span class="level-num">Level 0${lvl.id}</span>
                  ${best !== undefined ? `<span class="level-badge">Cleared ${best}%</span>` : ''}
                </div>
                <h2>${lvl.name}</h2>
                <p class="level-sub">${lvl.subtitle} — ${lvl.hint}</p>
                <div class="level-tags">
                  ${lvl.tags.map((tag) => `<span class="tag">${tag}</span>`).join('')}
                </div>
                <div class="level-stats-row">
                  <span>Units: ${lvl.totalUnits}</span>
                  <span>Goal: ${lvl.requiredSaved} (${goalPct}%)</span>
                  <span>Time: ${formatTime(lvl.timeLimitSec)}</span>
                </div>
              </button>
            `;
          }).join('')}
        </section>
      </main>
    `;

    this.root.querySelectorAll<HTMLButtonElement>('.level-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.levelIdx ?? 0);
        this.startLevel(idx);
      });
    });
  }

  private startLevel(levelIdx: number): void {
    this.screen = 'play';
    this.summaryShownForStatus = 'playing';

    this.root.innerHTML = `
      <div class="game-shell">
        <header class="top-bar">
          <div class="top-left">
            <button type="button" class="btn-ghost" id="btn-levels">Levels</button>
            <div class="level-heading">
              <h1 id="hud-level-name"></h1>
              <span class="sub" id="hud-level-sub"></span>
            </div>
          </div>
          <div class="top-metrics">
            <span class="metric">OUT <strong id="hud-out">0/0</strong></span>
            <span class="metric" id="hud-saved-wrap">SAVED <strong id="hud-saved">0/0</strong></span>
            <span class="metric" id="hud-timer-wrap">TIME <strong id="hud-timer">0:00</strong></span>
          </div>
        </header>

        <div class="hint-strip">
          <span id="hud-hint"></span>
          <span class="hover-readout" id="hud-hover"></span>
        </div>

        <main class="canvas-stage">
          <canvas id="game-canvas" width="${WORLD_WIDTH}" height="${WORLD_HEIGHT}"></canvas>
        </main>

        <footer class="hud-deck">
          <div class="hud-group">
            <div class="rr-control" title="Release Rate (- / +)">
              <button type="button" class="rr-btn" id="btn-rr-down" aria-label="Decrease release rate">-</button>
              <div class="rr-readout">
                <span class="rr-label">RATE</span>
                <span class="rr-val" id="hud-rr">35</span>
              </div>
              <button type="button" class="rr-btn" id="btn-rr-up" aria-label="Increase release rate">+</button>
            </div>
          </div>

          <div class="skill-bar" role="toolbar" aria-label="Skills">
            ${SKILL_ORDER.map((skill) => {
              const meta = SKILL_META[skill];
              return `
                <button
                  type="button"
                  class="skill-btn"
                  data-skill="${skill}"
                  id="skill-${skill}"
                  title="${meta.name} (${meta.key}) — ${meta.desc}"
                >
                  <span class="skill-key">${meta.key}</span>
                  <span class="skill-count" id="count-${skill}">0</span>
                  ${SKILL_ICONS[skill]}
                  <span class="skill-label">${meta.short}</span>
                </button>
              `;
            }).join('')}
          </div>

          <div class="hud-group">
            <button type="button" class="ctrl-btn" id="btn-pause" title="Tactical Pause (Space)">Pause</button>
            <button type="button" class="ctrl-btn" id="btn-speed" title="Fast Forward (F)">1x</button>
            <button type="button" class="ctrl-btn" id="btn-rewind" title="Step Back ~2s (Z)">Rewind</button>
            <button type="button" class="ctrl-btn danger" id="btn-nuke" title="Detonate all units (click twice)">Nuke</button>
            <button type="button" class="ctrl-btn" id="btn-restart" title="Restart Level (R)">Reset</button>
            <button type="button" class="ctrl-btn" id="btn-mute" title="Toggle Audio (M)">SFX</button>
          </div>
        </footer>
      </div>

      <dialog id="summary-dialog" class="summary-dialog" aria-labelledby="summary-title">
        <div class="dialog-body">
          <span class="dialog-status" id="summary-status"></span>
          <h1 class="dialog-title" id="summary-title"></h1>
          <div class="dialog-stats">
            <div class="stat-box">
              <span class="k">Saved</span>
              <span class="v" id="summary-saved">0/0</span>
            </div>
            <div class="stat-box">
              <span class="k">Score</span>
              <span class="v" id="summary-pct">0%</span>
            </div>
            <div class="stat-box">
              <span class="k">Goal</span>
              <span class="v" id="summary-goal">0%</span>
            </div>
          </div>
          <form method="dialog" class="dialog-actions">
            <button type="submit" value="menu" class="btn-secondary">Level Select</button>
            <button type="submit" value="retry" class="btn-secondary">Retry</button>
            <button type="submit" value="next" class="btn-primary" id="summary-next-btn" autofocus>Next Level</button>
          </form>
        </div>
      </dialog>
    `;

    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.ctx = this.canvas.getContext('2d');
    this.summaryDialog = document.getElementById('summary-dialog') as HTMLDialogElement;

    this.bindGameControls();
    this.engine.loadLevel(levelIdx);
    this.syncHUD(this.engine.getHUDState());

    this.lastTime = performance.now();
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private bindGameControls(): void {
    document.getElementById('btn-levels')?.addEventListener('click', () => {
      this.renderMenu();
    });
    document.getElementById('btn-rr-down')?.addEventListener('click', () => {
      this.engine.adjustReleaseRate(-5);
    });
    document.getElementById('btn-rr-up')?.addEventListener('click', () => {
      this.engine.adjustReleaseRate(5);
    });
    document.getElementById('btn-pause')?.addEventListener('click', () => {
      this.engine.togglePause();
    });
    document.getElementById('btn-speed')?.addEventListener('click', () => {
      this.engine.cycleSpeed();
    });
    document.getElementById('btn-rewind')?.addEventListener('click', () => {
      this.engine.stepBack();
    });
    document.getElementById('btn-nuke')?.addEventListener('click', () => {
      this.engine.triggerNuke();
    });
    document.getElementById('btn-restart')?.addEventListener('click', () => {
      this.summaryShownForStatus = 'playing';
      this.engine.restartLevel();
    });
    document.getElementById('btn-mute')?.addEventListener('click', () => {
      const muted = this.engine.audio.toggleMute();
      const btn = document.getElementById('btn-mute');
      if (btn) btn.textContent = muted ? 'Muted' : 'SFX';
    });

    this.root.querySelectorAll<HTMLButtonElement>('.skill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const skill = btn.dataset.skill as SkillType;
        this.engine.setSelectedSkill(skill);
      });
    });

    if (this.canvas) {
      const toWorld = (e: PointerEvent): { x: number; y: number } => {
        const rect = this.canvas!.getBoundingClientRect();
        return {
          x: ((e.clientX - rect.left) / rect.width) * WORLD_WIDTH,
          y: ((e.clientY - rect.top) / rect.height) * WORLD_HEIGHT,
        };
      };

      this.canvas.addEventListener('pointermove', (e) => {
        const pt = toWorld(e);
        this.engine.setPointer(pt.x, pt.y, true);
      });

      this.canvas.addEventListener('pointerleave', () => {
        this.engine.setPointer(-100, -100, false);
      });

      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        const pt = toWorld(e);
        this.engine.handleCanvasClick(pt.x, pt.y);
      });
    }

    this.summaryDialog?.addEventListener('close', () => {
      if (!this.summaryDialog) return;
      const choice = this.summaryDialog.returnValue;
      this.summaryDialog.returnValue = '';
      if (choice === 'menu') {
        this.renderMenu();
      } else if (choice === 'retry') {
        this.summaryShownForStatus = 'playing';
        this.engine.restartLevel();
      } else if (choice === 'next') {
        const currentIdx = LEVELS.findIndex((l) => l.id === this.engine.getLevel().id);
        const nextIdx = (currentIdx + 1) % LEVELS.length;
        this.summaryShownForStatus = 'playing';
        this.engine.loadLevel(nextIdx);
      }
    });
  }

  private bindGlobalKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (this.screen !== 'play') return;
      if (this.summaryDialog?.open) return;

      if (e.code === 'Space') {
        e.preventDefault();
        this.engine.togglePause();
      } else if (e.key === 'f' || e.key === 'F') {
        this.engine.cycleSpeed();
      } else if (e.key === 'z' || e.key === 'Z') {
        this.engine.stepBack();
      } else if (e.key === 'r' || e.key === 'R') {
        this.summaryShownForStatus = 'playing';
        this.engine.restartLevel();
      } else if (e.key === 'm' || e.key === 'M') {
        const muted = this.engine.audio.toggleMute();
        const btn = document.getElementById('btn-mute');
        if (btn) btn.textContent = muted ? 'Muted' : 'SFX';
      } else if (e.key === '-' || e.key === '_') {
        this.engine.adjustReleaseRate(-5);
      } else if (e.key === '=' || e.key === '+') {
        this.engine.adjustReleaseRate(5);
      } else if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        const skill = SKILL_ORDER[idx];
        if (skill) this.engine.setSelectedSkill(skill);
      }
    });
  }

  private syncHUD(state: GameHUDState): void {
    if (this.screen !== 'play') return;

    const setText = (id: string, text: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setText('hud-level-name', `0${state.levelId} · ${state.levelName}`);
    setText('hud-level-sub', state.levelSubtitle);
    setText('hud-hint', state.hint);
    setText('hud-out', `${state.activeCount} (${state.spawnedCount}/${state.totalUnits})`);
    setText('hud-saved', `${state.savedCount}/${state.requiredSaved}`);
    setText('hud-timer', formatTime(Math.ceil(state.timeRemaining)));
    setText('hud-rr', String(state.releaseRate));
    setText('hud-hover', state.hoveredUnitText || `SKILL: ${SKILL_META[state.selectedSkill].name.toUpperCase()}`);

    const savedWrap = document.getElementById('hud-saved-wrap');
    savedWrap?.classList.toggle('goal-met', state.savedCount >= state.requiredSaved);

    const timerWrap = document.getElementById('hud-timer-wrap');
    timerWrap?.classList.toggle('timer-low', state.timeRemaining <= 25);

    const pauseBtn = document.getElementById('btn-pause');
    if (pauseBtn) {
      pauseBtn.textContent = state.paused ? 'Resume' : 'Pause';
      pauseBtn.classList.toggle('active', state.paused);
    }

    const speedBtn = document.getElementById('btn-speed');
    if (speedBtn) {
      speedBtn.textContent = `${state.speed}x`;
      speedBtn.classList.toggle('active', state.speed > 1);
    }

    const rewindBtn = document.getElementById('btn-rewind') as HTMLButtonElement | null;
    if (rewindBtn) {
      rewindBtn.disabled = state.rewindCount === 0;
      rewindBtn.textContent = state.rewindCount > 0 ? `Rewind (${state.rewindCount})` : 'Rewind';
    }

    const nukeBtn = document.getElementById('btn-nuke');
    if (nukeBtn) {
      nukeBtn.textContent = state.nukeArmed ? 'Confirm?' : 'Nuke';
      nukeBtn.classList.toggle('armed', state.nukeArmed);
    }

    for (const skill of SKILL_ORDER) {
      const count = state.skills[skill];
      setText(`count-${skill}`, String(count));
      const btn = document.getElementById(`skill-${skill}`);
      if (btn) {
        btn.classList.toggle('selected', state.selectedSkill === skill);
        btn.classList.toggle('empty', count <= 0);
      }
    }

    if (state.status !== 'playing' && this.summaryShownForStatus !== state.status) {
      this.summaryShownForStatus = state.status;
      this.openSummaryDialog(state);
    }
  }

  private openSummaryDialog(state: GameHUDState): void {
    if (!this.summaryDialog) return;
    const savedPct = Math.round((state.savedCount / state.totalUnits) * 100);
    const goalPct = Math.round((state.requiredSaved / state.totalUnits) * 100);

    const statusEl = document.getElementById('summary-status');
    const titleEl = document.getElementById('summary-title');
    const savedEl = document.getElementById('summary-saved');
    const pctEl = document.getElementById('summary-pct');
    const goalEl = document.getElementById('summary-goal');
    const nextBtn = document.getElementById('summary-next-btn') as HTMLButtonElement | null;

    if (statusEl) {
      statusEl.textContent = state.status === 'won' ? 'LEVEL CLEARED' : 'TRY AGAIN';
      statusEl.className = `dialog-status ${state.status}`;
    }
    if (titleEl) {
      titleEl.textContent =
        state.status === 'won'
          ? `${state.levelName} Complete!`
          : `Not Enough Waders Saved`;
    }
    if (savedEl) savedEl.textContent = `${state.savedCount}/${state.totalUnits}`;
    if (pctEl) pctEl.textContent = `${savedPct}%`;
    if (goalEl) goalEl.textContent = `${goalPct}%`;

    if (nextBtn) {
      const isLast = state.levelId === LEVELS[LEVELS.length - 1].id;
      nextBtn.style.display = state.status === 'won' ? 'inline-flex' : 'none';
      nextBtn.textContent = isLast ? 'Replay From Level 1' : 'Next Level';
    }

    if (!this.summaryDialog.open) {
      this.summaryDialog.showModal();
    }
  }

  private loop(now: number): void {
    const dt = (now - this.lastTime) / 1000;
    this.lastTime = now;

    this.engine.update(dt);
    if (this.ctx) {
      this.engine.render(this.ctx, now);
    }
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }
}

function formatTime(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

const appRoot = document.getElementById('app');
if (appRoot) {
  new WadersApp(appRoot);
}
