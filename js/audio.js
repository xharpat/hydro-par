class SoundEngine {
  constructor() {
    this.ctx = null;
    this.sfxMuted = localStorage.getItem('hydroParMuted') === '1';
    this.musicMuted = localStorage.getItem('hydroParMusicMuted') === '1';

    this.masterGain = null;
    this.sfxGain = null;
    this.musicGain = null;

    this.flowGain = null;
    this.flowSource = null;

    this.musicTimer = null;
    this.musicStep = 0;
    this.musicStarted = false;
  }

  get muted() {
    return this.sfxMuted;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxMuted ? 0 : 1.0;
      this.sfxGain.connect(this.masterGain);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicMuted ? 0 : 0.65;
      this.musicGain.connect(this.masterGain);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().then(() => {
        if (!this.musicStarted) {
          this.startMusic();
        }
      }).catch(() => {});
    } else if (!this.musicStarted) {
      this.startMusic();
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.sfxMuted = muted;
    localStorage.setItem('hydroParMuted', muted ? '1' : '0');
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.03);
    }
    if (muted) this.stopFlowLoop();
  }

  toggleMute() {
    this.setMuted(!this.sfxMuted);
    return this.sfxMuted;
  }

  setMusicMuted(muted) {
    this.musicMuted = muted;
    localStorage.setItem('hydroParMusicMuted', muted ? '1' : '0');
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(muted ? 0 : 0.65, this.ctx.currentTime, 0.08);
    }
    if (!muted && !this.musicStarted && this.ctx) {
      this.startMusic();
    }
  }

  toggleMusic() {
    this.ensureContext();
    this.setMusicMuted(!this.musicMuted);
    return this.musicMuted;
  }

  // ── Ambient Hydro-Lab Background Music ───────────────────────────────
  // Soft, focused Dorian arpeggio + warm sub-pad in D minor / D Dorian.
  startMusic() {
    if (this.musicStarted || !this.ctx) return;
    this.musicStarted = true;

    const chords = [
      [146.83, 220.0, 261.63, 329.63], // Dm7
      [130.81, 196.0, 246.94, 293.66], // Cmaj9
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 392.0],  // G6
    ];
    const arpPattern = [0, 2, 1, 3, 2, 1, 0, 2];

    const stepMs = 460; // calm ~130 BPM 8th-note feel
    this.musicStep = 0;

    const tick = () => {
      if (!this.ctx || this.ctx.state !== 'running' || this.musicMuted) {
        return;
      }
      const now = this.ctx.currentTime;
      const bar = Math.floor(this.musicStep / 8) % chords.length;
      const beat = this.musicStep % 8;
      const chord = chords[bar];

      // Warm sustained pad on beat 0 of every bar
      if (beat === 0) {
        this.playPadNote(chord[0] * 0.5, 3.6, 0.24, now);
        this.playPadNote(chord[1], 3.4, 0.14, now);
        this.playPadNote(chord[2], 3.4, 0.11, now);
      }

      // Soft glass-marimba arpeggio pluck
      const noteIdx = arpPattern[beat];
      const octave = beat % 4 === 3 ? 2 : 1;
      const freq = chord[noteIdx] * octave;
      this.playPluck(freq, 0.22, now);

      // Occasional distant water-drop harmonic ping
      if (beat === 6 && bar % 2 === 1) {
        this.playPluck(chord[3] * 2, 0.11, now + 0.08);
      }

      this.musicStep++;
    };

    tick();
    this.musicTimer = setInterval(tick, stepMs);
  }

  playPadNote(freq, duration, peak, startTime) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);
    osc2.frequency.setValueAtTime(freq * 1.004, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.7);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(this.musicGain);

    osc.start(startTime);
    osc2.start(startTime);
    osc.stop(startTime + duration + 0.05);
    osc2.stop(startTime + duration + 0.05);
  }

  playPluck(freq, peak, startTime) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 3.2, startTime);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.1, startTime + 0.5);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.65);

    osc.connect(filter).connect(gain).connect(this.musicGain);
    osc.start(startTime);
    osc.stop(startTime + 0.7);
  }

  // ── UI & Mechanical SFX ──────────────────────────────────────────────
  playUI() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.045);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  // Crisp mechanical PVC/copper ratchet clunk with subtle pitch variation
  playClick() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const jitter = 0.94 + Math.random() * 0.12;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(245 * jitter, now);
    osc.frequency.exponentialRampToValueAtTime(88 * jitter, now + 0.075);
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.095);

    const tick = ctx.createOscillator();
    const tGain = ctx.createGain();
    tick.type = 'square';
    tick.frequency.setValueAtTime(1020 * jitter, now);
    tick.frequency.exponentialRampToValueAtTime(420, now + 0.025);
    tGain.gain.setValueAtTime(0.14, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    tick.connect(tGain).connect(this.sfxGain);
    tick.start(now);
    tick.stop(now + 0.036);
  }

  // Subtle satisfying brass snap when a rotation locks into a green matched port
  playPortMatch() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + 0.035;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.075);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  // Heavy metallic rusted creak + deep clunk
  playRustCreak() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.linearRampToValueAtTime(112, now + 0.14);
    osc.frequency.linearRampToValueAtTime(144, now + 0.25);

    lfo.frequency.setValueAtTime(36, now);
    lfoGain.gain.setValueAtTime(24, now);
    lfo.connect(lfoGain).connect(osc.frequency);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(640, now);
    filter.Q.setValueAtTime(5.2, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    osc.connect(filter).connect(gain).connect(this.sfxGain);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.29);
    lfo.stop(now + 0.29);
  }

  // Dull brass thud when clicking a locked anchor
  playLocked() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(64, now + 0.09);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  // Heavy valve spin + pressurized rush
  playValveOpen() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.18);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.24);

    this.startFlowLoop();
  }

  // Soft bubbling bloop as each pipe segment fills with water
  playWaterStep(waveIndex = 0) {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const base = 240 + Math.min(waveIndex, 12) * 18;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.48, now + 0.065);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  // Deep resonant tank fill glug
  playTankFill() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    [0, 0.09].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + offset;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(210 + i * 90, t);
      osc.frequency.exponentialRampToValueAtTime(420 + i * 120, t + 0.11);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  startFlowLoop() {
    if (this.sfxMuted || this.flowSource) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bufferSize = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.6;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(540, ctx.currentTime);
    filter.Q.setValueAtTime(1.1, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.18, ctx.currentTime + 0.2);

    noise.connect(filter).connect(gain).connect(this.sfxGain);
    noise.start();
    this.flowSource = noise;
    this.flowGain = gain;
  }

  stopFlowLoop() {
    if (this.flowGain && this.ctx) {
      try {
        this.flowGain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + 0.12);
      } catch (_) {}
    }
    if (this.flowSource) {
      const src = this.flowSource;
      setTimeout(() => {
        try { src.stop(); } catch (_) {}
      }, 150);
      this.flowSource = null;
      this.flowGain = null;
    }
  }

  playLeakHiss() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bufferSize = Math.floor(ctx.sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2100, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);

    src.connect(filter).connect(gain).connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.6);
  }

  playGaugePing() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(1140, now + 0.11);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  playWin() {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.09;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.17, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.44);
    });
  }
}

export const sound = new SoundEngine();
window.__hydroAudio = sound;
