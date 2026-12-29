import { COLS, ROWS, MODIFIERS } from './constants.js';
import { getMoveCost, cloneTile } from './pipes.js';
import { computeFlowPlan, countOpenPorts } from './simulation.js';
import { HANDCRAFTED_LEVELS, instantiateHandcraftedLevel, generateProceduralLevel } from './levels.js?v=5';
import { HydroRenderer } from './renderer.js?v=5';
import { sound } from './audio.js?v=5';

const STORAGE_KEY = 'hydroParBestStars_v1';

class HydroParGame {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.renderer = new HydroRenderer(this.canvas);

    this.ui = {
      levelName: document.getElementById('levelName'),
      levelHint: document.getElementById('levelHint'),
      movesValue: document.getElementById('movesValue'),
      parValue: document.getElementById('parValue'),
      gaugePill: document.getElementById('gaugePill'),
      gaugeValue: document.getElementById('gaugeValue'),
      starsPreview: document.getElementById('starsPreview'),
      musicBtn: document.getElementById('musicBtn'),
      muteBtn: document.getElementById('muteBtn'),
      levelButtons: document.getElementById('levelButtons'),
      proceduralBtn: document.getElementById('proceduralBtn'),
      diffButtons: document.querySelectorAll('.diff-btn'),
      ringsToggleBtn: document.getElementById('ringsToggleBtn'),
      openValveBtn: document.getElementById('openValveBtn'),
      stopFlowBtn: document.getElementById('stopFlowBtn'),
      undoBtn: document.getElementById('undoBtn'),
      resetBtn: document.getElementById('resetBtn'),
      stateLabel: document.getElementById('stateLabel'),
      openPortsValue: document.getElementById('openPortsValue'),
      tanksValue: document.getElementById('tanksValue'),
      audioStatusValue: document.getElementById('audioStatusValue'),
      toast: document.getElementById('toastBanner'),
      overlay: document.getElementById('resultOverlay'),
      overlayCard: document.getElementById('overlayCard'),
      overlayBadge: document.getElementById('overlayBadge'),
      overlayTitle: document.getElementById('overlayTitle'),
      overlayStars: document.getElementById('overlayStars'),
      overlayDesc: document.getElementById('overlayDesc'),
      overlayMoves: document.getElementById('overlayMoves'),
      overlayPar: document.getElementById('overlayPar'),
      overlayLeaks: document.getElementById('overlayLeaks'),
      overlayActions: document.getElementById('overlayActions'),
    };

    this.bestStars = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    this.difficulty = 'hard';
    this.showPortRings = true;
    this.currentLevelIndex = 0;
    this.level = null;
    this.grid = [];
    this.moves = 0;
    this.history = [];
    this.simPhase = 'idle'; // 'idle' | 'flowing' | 'won' | 'leak'
    this.flowPlan = null;
    this.waveTimer = 0;
    this.currentWaveIdx = -1;
    this.activeLeaks = [];
    this.tankFillMap = new Map();
    this.lastFrame = performance.now();
    this.toastTimer = null;

    this.bindEvents();
    this.buildLevelButtons();
    this.syncMuteIcon();
    this.loadLevel(0);

    requestAnimationFrame((ts) => this.loop(ts));
  }

  bindEvents() {
    window.addEventListener('resize', () => this.renderer.resize());

    // Unlock Web Audio reliably on the very first user gesture anywhere
    const unlockAudio = () => {
      sound.ensureContext();
      this.updateAudioStatus();
      setTimeout(() => this.updateAudioStatus(), 120);
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('click', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });

    // Pointer input works cleanly on both mouse & iPad touchscreens
    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.ensureContext();
      const cell = this.renderer.screenToCell(e.clientX, e.clientY);
      if (cell) this.handleTileTap(cell.c, cell.r);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      this.renderer.hoverCell = this.renderer.screenToCell(e.clientX, e.clientY);
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.renderer.hoverCell = null;
    });

    this.ui.musicBtn.addEventListener('click', () => {
      sound.toggleMusic();
      this.syncMuteIcon();
      sound.playUI();
    });

    this.ui.muteBtn.addEventListener('click', () => {
      sound.toggleMute();
      this.syncMuteIcon();
      if (!sound.muted) sound.playUI();
    });

    this.ui.proceduralBtn.addEventListener('click', () => {
      sound.ensureContext();
      sound.playUI();
      this.startLevelObject(generateProceduralLevel(Date.now(), this.difficulty));
      this.showToast(`Generated ${this.difficulty.toUpperCase()} sector!`);
    });

    this.ui.diffButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.ensureContext();
        sound.playUI();
        this.difficulty = btn.dataset.diff;
        this.ui.diffButtons.forEach((b) => b.classList.toggle('active', b === btn));
        this.startLevelObject(generateProceduralLevel(Date.now(), this.difficulty));
      });
    });

    this.ui.ringsToggleBtn.addEventListener('click', () => {
      sound.ensureContext();
      sound.playUI();
      this.showPortRings = !this.showPortRings;
      this.ui.ringsToggleBtn.textContent = `◉ Port Rings: ${this.showPortRings ? 'ON' : 'OFF'}`;
      this.ui.ringsToggleBtn.classList.toggle('off', !this.showPortRings);
    });

    this.ui.openValveBtn.addEventListener('click', () => {
      sound.ensureContext();
      this.openValve();
    });

    this.ui.stopFlowBtn.addEventListener('click', () => {
      this.stopSimulationAndDry();
    });

    this.ui.undoBtn.addEventListener('click', () => {
      sound.ensureContext();
      this.undoMove();
    });

    this.ui.resetBtn.addEventListener('click', () => {
      sound.ensureContext();
      this.resetLevel();
    });
  }

  syncMuteIcon() {
    this.ui.muteBtn.textContent = sound.muted ? '🔇' : '🔊';
    this.ui.muteBtn.classList.toggle('off', sound.muted);
    this.ui.musicBtn.textContent = sound.musicMuted ? '♪' : '♫';
    this.ui.musicBtn.classList.toggle('off', sound.musicMuted);
    this.updateAudioStatus();
  }

  updateAudioStatus() {
    if (!this.ui.audioStatusValue) return;
    if (sound.sfxMuted && sound.musicMuted) {
      this.ui.audioStatusValue.textContent = 'MUTED';
      this.ui.audioStatusValue.style.color = '#f87171';
    } else if (!sound.ctx) {
      this.ui.audioStatusValue.textContent = 'TAP TO START';
      this.ui.audioStatusValue.style.color = '#fbbf24';
    } else if (sound.ctx.state === 'running') {
      this.ui.audioStatusValue.textContent = 'ACTIVE';
      this.ui.audioStatusValue.style.color = '#4ade80';
    } else {
      this.ui.audioStatusValue.textContent = sound.ctx.state.toUpperCase();
      this.ui.audioStatusValue.style.color = '#fbbf24';
    }
  }

  buildLevelButtons() {
    this.ui.levelButtons.innerHTML = '';
    HANDCRAFTED_LEVELS.forEach((lvl, idx) => {
      const btn = document.createElement('button');
      btn.className = 'level-btn';
      btn.dataset.index = String(idx);
      const stars = this.bestStars[lvl.id] || 0;
      const starStr = stars > 0 ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '· · ·';
      btn.innerHTML = `<span>${String(lvl.id).padStart(2, '0')}</span><span class="mini-stars">${starStr}</span>`;
      btn.addEventListener('click', () => {
        sound.ensureContext();
        sound.playUI();
        this.loadLevel(idx);
      });
      this.ui.levelButtons.appendChild(btn);
    });
  }

  updateActiveLevelButton() {
    const btns = this.ui.levelButtons.querySelectorAll('.level-btn');
    btns.forEach((btn, idx) => {
      btn.classList.toggle('active', !this.level?.isProcedural && idx === this.currentLevelIndex);
    });
  }

  loadLevel(index) {
    this.currentLevelIndex = index;
    const lvl = instantiateHandcraftedLevel(index);
    this.startLevelObject(lvl);
  }

  startLevelObject(lvl) {
    this.level = lvl;
    this.grid = lvl.grid.map((row) => row.map((t) => cloneTile(t)));
    this.moves = 0;
    this.history = [];
    this.clearSimulationState();
    this.hideOverlay();
    this.updateActiveLevelButton();
    this.updateHUD();
  }

  clearSimulationState() {
    sound.stopFlowLoop();
    this.simPhase = 'idle';
    this.flowPlan = null;
    this.waveTimer = 0;
    this.currentWaveIdx = -1;
    this.activeLeaks = [];
    this.tankFillMap = new Map();
    this.renderer.clearParticles();

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = this.grid[r][c];
        if (!tile) continue;
        tile.channelFill.fill(0);
        tile.pressurized = false;
      }
    }
    this.ui.openValveBtn.classList.remove('hidden');
    this.ui.stopFlowBtn.classList.add('hidden');
  }

  stopSimulationAndDry() {
    this.clearSimulationState();
    this.hideOverlay();
    this.updateHUD();
  }

  handleTileTap(c, r) {
    if (this.simPhase !== 'idle') {
      this.stopSimulationAndDry();
      return;
    }

    const tile = this.grid[r][c];
    if (!tile) return;

    if (tile.modifier === MODIFIERS.LOCKED) {
      tile.shakeTime = 0.22;
      sound.playLocked();
      this.showToast('Brass Anchor is riveted in place!');
      return;
    }

    const openBefore = countOpenPorts(this.grid, this.level);
    const cost = getMoveCost(tile);
    this.history.push({ c, r, prevRot: tile.rot, cost });

    tile.rot = (tile.rot + tile.rotStep) & 7;
    tile.highlightPulse = 1;
    this.moves += cost;

    if (tile.modifier === MODIFIERS.RUSTED) {
      sound.playRustCreak();
      this.showToast('Rusted pipe: +2 moves');
    } else {
      sound.playClick();
    }

    const openAfter = countOpenPorts(this.grid, this.level);
    if (openAfter < openBefore) {
      sound.playPortMatch();
    }

    this.updateHUD();
  }

  undoMove() {
    if (this.simPhase !== 'idle') {
      this.stopSimulationAndDry();
    }
    const last = this.history.pop();
    if (!last) {
      this.showToast('Nothing to undo');
      return;
    }
    const tile = this.grid[last.r][last.c];
    if (tile) {
      tile.rot = last.prevRot;
      tile.highlightPulse = 0.8;
    }
    this.moves += last.cost;
    sound.playClick();
    this.showToast(`Undo: +${last.cost} move${last.cost === 1 ? '' : 's'}`);
    this.updateHUD();
  }

  resetLevel() {
    this.startLevelObject(this.level);
    sound.playClick();
  }

  openValve() {
    if (this.simPhase !== 'idle') return;
    this.clearSimulationState();
    this.flowPlan = computeFlowPlan(this.grid, this.level);
    this.simPhase = 'flowing';
    this.currentWaveIdx = -1;
    this.waveTimer = 0.16;
    this.ui.openValveBtn.classList.add('hidden');
    this.ui.stopFlowBtn.classList.remove('hidden');
    sound.playValveOpen();
    this.updateHUD();
  }

  computeProjectedStars() {
    if (this.moves <= this.level.par) return 3;
    if (this.moves <= this.level.par + 3) return 2;
    return 1;
  }

  updateHUD() {
    this.ui.levelName.textContent = this.level.name;
    this.ui.levelHint.textContent = this.level.hint;
    this.ui.movesValue.textContent = String(this.moves);
    this.ui.parValue.textContent = String(this.level.par);

    const stars = this.computeProjectedStars();
    this.ui.starsPreview.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);

    const openPorts = countOpenPorts(this.grid, this.level);
    this.ui.openPortsValue.textContent = String(openPorts);

    let totalGauges = 0;
    let litGauges = 0;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = this.grid[r][c];
        if (t?.modifier === MODIFIERS.GAUGE) {
          totalGauges++;
          if (t.pressurized) litGauges++;
        }
      }
    }
    if (totalGauges > 0) {
      this.ui.gaugePill.hidden = false;
      this.ui.gaugeValue.textContent = `${litGauges}/${totalGauges}`;
    } else {
      this.ui.gaugePill.hidden = true;
    }

    const filledTanks = Array.from(this.tankFillMap.values()).filter((v) => v >= 0.99).length;
    this.ui.tanksValue.textContent = `${filledTanks}/${this.level.tanks.length}`;

    const labelMap = {
      idle: 'STANDBY',
      flowing: 'FLOWING',
      won: 'PRESSURIZED',
      leak: 'LEAK!',
    };
    this.ui.stateLabel.textContent = labelMap[this.simPhase];
    this.ui.stateLabel.style.color =
      this.simPhase === 'won' ? '#4ade80' :
      this.simPhase === 'leak' ? '#f87171' :
      this.simPhase === 'flowing' ? '#38bdf8' : '';

    this.ui.undoBtn.disabled = this.history.length === 0;
  }

  showToast(msg) {
    this.ui.toast.textContent = msg;
    this.ui.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.ui.toast.classList.remove('show');
    }, 1900);
  }

  showOverlay({ won, leaksCount, reason }) {
    const stars = won ? this.computeProjectedStars() : 0;
    this.ui.overlayCard.className = `overlay-card ${won ? 'win-card' : 'leak-card'}`;
    this.ui.overlayBadge.textContent = won ? 'SECTOR COMPLETE' : 'PRESSURE FAILURE';
    this.ui.overlayTitle.textContent = won
      ? (stars === 3 ? 'Flawless Flow!' : 'Tank Filled!')
      : (leaksCount > 0 ? 'Pipe Leak Detected!' : 'Incomplete Route');
    this.ui.overlayStars.textContent = won ? '★'.repeat(stars) + '☆'.repeat(3 - stars) : '✕';
    this.ui.overlayDesc.textContent = reason;
    this.ui.overlayMoves.textContent = String(this.moves);
    this.ui.overlayPar.textContent = String(this.level.par);
    this.ui.overlayLeaks.textContent = String(leaksCount);

    this.ui.overlayActions.innerHTML = '';

    if (won) {
      if (!this.level.isProcedural) {
        const prev = this.bestStars[this.level.id] || 0;
        if (stars > prev) {
          this.bestStars[this.level.id] = stars;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bestStars));
          this.buildLevelButtons();
          this.updateActiveLevelButton();
        }
      }

      if (!this.level.isProcedural && this.currentLevelIndex < HANDCRAFTED_LEVELS.length - 1) {
        const nextBtn = document.createElement('button');
        nextBtn.className = 'btn primary-btn full-width';
        nextBtn.textContent = 'Next Sector →';
        nextBtn.addEventListener('click', () => this.loadLevel(this.currentLevelIndex + 1));
        this.ui.overlayActions.appendChild(nextBtn);
      } else {
        const randBtn = document.createElement('button');
        randBtn.className = 'btn primary-btn full-width';
        randBtn.textContent = '⚡ New Random Sector';
        randBtn.addEventListener('click', () => this.startLevelObject(generateProceduralLevel(Date.now(), this.difficulty)));
        this.ui.overlayActions.appendChild(randBtn);
      }

      const replayBtn = document.createElement('button');
      replayBtn.className = 'btn secondary-btn full-width';
      replayBtn.textContent = '↺ Replay Sector';
      replayBtn.addEventListener('click', () => this.resetLevel());
      this.ui.overlayActions.appendChild(replayBtn);
    } else {
      const undoBtn = document.createElement('button');
      undoBtn.className = 'btn primary-btn full-width';
      undoBtn.textContent = '↶ Undo Move & Fix';
      undoBtn.addEventListener('click', () => this.undoMove());
      this.ui.overlayActions.appendChild(undoBtn);

      const closeBtn = document.createElement('button');
      closeBtn.className = 'btn secondary-btn full-width';
      closeBtn.textContent = 'Keep Editing';
      closeBtn.addEventListener('click', () => this.stopSimulationAndDry());
      this.ui.overlayActions.appendChild(closeBtn);

      const resetBtn = document.createElement('button');
      resetBtn.className = 'btn danger-btn full-width';
      resetBtn.textContent = '↺ Reset Sector';
      resetBtn.addEventListener('click', () => this.resetLevel());
      this.ui.overlayActions.appendChild(resetBtn);
    }

    this.ui.overlay.classList.remove('hidden');
  }

  hideOverlay() {
    this.ui.overlay.classList.add('hidden');
  }

  stepFlowSimulation(dt) {
    if (this.simPhase !== 'flowing' || !this.flowPlan) return;

    // Smoothly fill already-activated channels and tanks
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = this.grid[r][c];
        if (!t) continue;
        for (let ch = 0; ch < t.channelFill.length; ch++) {
          if (t.channelFill[ch] > 0 && t.channelFill[ch] < 1) {
            t.channelFill[ch] = Math.min(1, t.channelFill[ch] + dt * 5.2);
          }
        }
      }
    }

    for (const [col, val] of this.tankFillMap.entries()) {
      if (val < 1) {
        this.tankFillMap.set(col, Math.min(1, val + dt * 2.2));
      }
    }

    this.waveTimer -= dt;
    if (this.waveTimer > 0) return;

    this.currentWaveIdx++;
    const plan = this.flowPlan;

    // Activate any gauges in this wave
    for (const g of plan.gaugesReached) {
      if (g.waveIndex === this.currentWaveIdx) {
        const t = this.grid[g.r][g.c];
        if (t && !t.pressurized) {
          t.pressurized = true;
          sound.playGaugePing();
        }
      }
    }

    // Activate leaks at this wave
    const waveLeaks = plan.leaks.filter((l) => l.waveIndex === this.currentWaveIdx);
    if (waveLeaks.length > 0) {
      this.activeLeaks.push(...waveLeaks);
      sound.playLeakHiss();
    }

    // Fill tanks reached at this wave
    for (const tk of plan.tanksReached) {
      if (tk.waveIndex === this.currentWaveIdx && !this.tankFillMap.has(tk.col)) {
        this.tankFillMap.set(tk.col, 0.08);
        sound.playTankFill();
      }
    }

    // Flood pipes in this wave
    if (this.currentWaveIdx < plan.waves.length) {
      for (const seg of plan.waves[this.currentWaveIdx]) {
        const t = this.grid[seg.r][seg.c];
        if (t) {
          t.channelFill[seg.channelIndex] = 0.2;
        }
      }
      sound.playWaterStep(this.currentWaveIdx);
      this.waveTimer = 0.14;
      this.updateHUD();
      return;
    }

    // Finish simulation!
    for (const col of this.tankFillMap.keys()) {
      this.tankFillMap.set(col, 1);
    }
    sound.stopFlowLoop();

    if (plan.won) {
      this.simPhase = 'won';
      sound.playWin();
      this.renderer.spawnWinBurst(this.level);
      this.updateHUD();
      const stars = this.computeProjectedStars();
      this.showOverlay({
        won: true,
        leaksCount: 0,
        reason: stars === 3
          ? 'At or under Par with zero leaks!'
          : 'All tanks & gauges pressurized with zero leaks.',
      });
    } else {
      this.simPhase = 'leak';
      this.activeLeaks = plan.leaks;
      if (plan.leaks.length > 0) sound.playLeakHiss();
      this.updateHUD();

      let reason = 'Water sprayed from an open pipe end. Seal it or realign the route.';
      if (plan.leaks.length === 0) {
        if (plan.gaugesReached.length < plan.allGaugesCount) {
          reason = 'Route has no leaks, but an Inline Pressure Gauge was missed!';
        } else {
          reason = 'Route has no leaks, but not all collection tanks were reached!';
        }
      }
      this.showOverlay({
        won: false,
        leaksCount: plan.leaks.length,
        reason,
      });
    }
  }

  loop(ts) {
    const dt = Math.min(0.05, (ts - this.lastFrame) / 1000);
    this.lastFrame = ts;

    this.stepFlowSimulation(dt);
    this.renderer.update(dt, this);
    this.renderer.render(this);

    requestAnimationFrame((next) => this.loop(next));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__hydroPar = new HydroParGame();
});
