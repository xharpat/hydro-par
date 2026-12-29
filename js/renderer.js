import { COLS, ROWS, PORT_OFFSET, DIR_VEC, PIPE_TYPES, MODIFIERS } from './constants.js';
import { getBaseChannels, getChannelsAt } from './pipes.js';
import { isPortMatched } from './simulation.js';

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}

export class HydroRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 0;
    this.height = 0;
    this.cellSize = 56;
    this.gridX = 0;
    this.gridY = 0;
    this.headerH = 56;
    this.footerH = 74;

    this.particles = [];
    this.bubbles = [];
    this.time = 0;
    this.valveAngle = 0;
    this.hoverCell = null;

    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);

    const padX = 14;
    const padY = 8;
    const availW = rect.width - padX * 2;
    const availH = rect.height - padY * 2;

    // Reserve header + footer proportional to cell size
    const cellFromW = availW / COLS;
    const cellFromH = availH / (ROWS + 2.15);
    this.cellSize = Math.floor(Math.min(cellFromW, cellFromH));

    this.headerH = Math.round(this.cellSize * 0.96);
    this.footerH = Math.round(this.cellSize * 1.18);

    const totalW = this.cellSize * COLS;
    const totalH = this.cellSize * ROWS + this.headerH + this.footerH;
    this.gridX = Math.floor((rect.width - totalW) / 2);
    this.gridY = Math.floor((rect.height - totalH) / 2 + this.headerH);
  }

  screenToCell(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const c = Math.floor((x - this.gridX) / this.cellSize);
    const r = Math.floor((y - this.gridY) / this.cellSize);
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return null;
    return { c, r };
  }

  tileCenter(c, r) {
    return {
      x: this.gridX + (c + 0.5) * this.cellSize,
      y: this.gridY + (r + 0.5) * this.cellSize,
    };
  }

  spawnLeakSpray(c, r, port, count = 6) {
    let ox, oy;
    if (r === -1) {
      const topCenter = this.tileCenter(c, 0);
      ox = topCenter.x;
      oy = this.gridY - 2;
    } else {
      const ctr = this.tileCenter(c, r);
      const off = PORT_OFFSET[port];
      ox = ctr.x + off.x * this.cellSize * 0.9;
      oy = ctr.y + off.y * this.cellSize * 0.9;
    }

    const v = DIR_VEC[port];
    const baseAngle = Math.atan2(v.dr, v.dc);
    for (let i = 0; i < count; i++) {
      const spread = (Math.random() - 0.5) * 0.72;
      const speed = 85 + Math.random() * 145;
      const ang = baseAngle + spread;
      this.particles.push({
        x: ox,
        y: oy,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.4,
        size: 2.2 + Math.random() * 3.4,
        kind: Math.random() < 0.35 ? 'mist' : 'drop',
      });
    }
  }

  spawnWinBurst(levelMeta) {
    for (const tank of levelMeta.tanks) {
      const x = this.gridX + (tank.col + 0.5) * this.cellSize;
      const y = this.gridY + ROWS * this.cellSize + this.footerH * 0.42;
      for (let i = 0; i < 24; i++) {
        const ang = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
        const speed = 90 + Math.random() * 170;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * speed,
          vy: Math.sin(ang) * speed,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.55,
          size: 3 + Math.random() * 3.5,
          kind: 'spark',
        });
      }
    }
  }

  clearParticles() {
    this.particles = [];
  }

  update(dt, state) {
    this.time += dt;

    // Spin valve wheel when open
    if (state.simPhase === 'flowing' || state.simPhase === 'won') {
      this.valveAngle += dt * 3.2;
    }

    // Smooth tile rotation + shake decay
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = state.grid[r][c];
        if (!tile) continue;
        const target = tile.rot * (Math.PI / 4);
        tile.visualAngle = lerpAngle(tile.visualAngle, target, Math.min(1, dt * 16));
        if (tile.shakeTime > 0) tile.shakeTime = Math.max(0, tile.shakeTime - dt);
        if (tile.highlightPulse > 0) tile.highlightPulse = Math.max(0, tile.highlightPulse - dt * 2.5);
      }
    }

    // Continuous spray from active leaks
    if (state.activeLeaks && state.activeLeaks.length > 0) {
      for (const lk of state.activeLeaks) {
        if (Math.random() < 0.85) {
          this.spawnLeakSpray(lk.c, lk.r, lk.port, 3);
        }
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'drop') {
        p.vy += 260 * dt;
      } else if (p.kind === 'mist') {
        p.vx *= 0.94;
        p.vy *= 0.94;
        p.size += dt * 6;
      } else if (p.kind === 'spark') {
        p.vy += 180 * dt;
      }
    }
  }

  render(state) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 1. Background slate board recess
    ctx.clearRect(0, 0, this.width, this.height);
    const bgGrad = ctx.createLinearGradient(0, 0, 0, this.height);
    bgGrad.addColorStop(0, '#101923');
    bgGrad.addColorStop(1, '#0b1219');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Grid substrate
    this.drawGrid(ctx, state);

    // 3. Top Water Supply Valve assembly
    this.drawSupplyValve(ctx, state);

    // 4. Bottom Collection Tank(s)
    this.drawTanks(ctx, state);

    // 5. Pipes (shadows first, then bodies, then water, then gauges/caps)
    this.drawPipes(ctx, state);

    // 6. Glowing port alignment rings (green matched / amber open, or hidden in Blind mode)
    if (state.showPortRings !== false) {
      this.drawPortRings(ctx, state);
    }

    // 7. Leak spray & win spark particles
    this.drawParticles(ctx);

    ctx.restore();
  }

  drawGrid(ctx, state) {
    const cs = this.cellSize;
    const gx = this.gridX;
    const gy = this.gridY;
    const gw = cs * COLS;
    const gh = cs * ROWS;

    // Outer recessed bezel
    ctx.save();
    ctx.fillStyle = '#0c141c';
    ctx.strokeStyle = 'rgba(120, 160, 192, 0.28)';
    ctx.lineWidth = 2;
    this.roundRect(ctx, gx - 4, gy - 4, gw + 8, gh + 8, 8);
    ctx.fill();
    ctx.stroke();

    // Recessed slate tiles
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = gx + c * cs;
        const y = gy + r * cs;
        const isAlt = (r + c) % 2 === 0;
        ctx.fillStyle = isAlt ? '#15202b' : '#131d27';
        ctx.fillRect(x + 1, y + 1, cs - 2, cs - 2);

        // Subtle inner bevel top-left highlight & bottom-right shade
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 1.5, y + 1.5, cs - 3, cs - 3);

        // Subtle corner bolt dot
        ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
        ctx.beginPath();
        ctx.arc(x + 5, y + 5, 1.1, 0, Math.PI * 2);
        ctx.arc(x + cs - 5, y + cs - 5, 1.1, 0, Math.PI * 2);
        ctx.fill();

        // Hover highlight on unlocked pipe
        if (this.hoverCell && this.hoverCell.c === c && this.hoverCell.r === r) {
          const tile = state.grid[r][c];
          if (tile && tile.modifier !== MODIFIERS.LOCKED && state.simPhase === 'idle') {
            ctx.fillStyle = 'rgba(34, 211, 238, 0.08)';
            ctx.fillRect(x + 1, y + 1, cs - 2, cs - 2);
            ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(x + 2, y + 2, cs - 4, cs - 4);
          }
        }
      }
    }
    ctx.restore();
  }

  drawSupplyValve(ctx, state) {
    const cs = this.cellSize;
    const cx = this.gridX + (state.level.supplyCol + 0.5) * cs;
    const topY = this.gridY - this.headerH;
    const flowing = state.simPhase === 'flowing' || state.simPhase === 'won' || state.simPhase === 'leak';

    ctx.save();
    // Header manifold bar
    const barY = this.gridY - this.headerH * 0.62;
    const barGrad = ctx.createLinearGradient(0, barY - 12, 0, barY + 12);
    barGrad.addColorStop(0, '#475569');
    barGrad.addColorStop(0.5, '#1e293b');
    barGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = barGrad;
    this.roundRect(ctx, this.gridX, barY - 11, cs * COLS, 22, 6);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.stroke();

    // Downward supply neck into row 0
    const neckW = cs * 0.34;
    const neckGrad = ctx.createLinearGradient(cx - neckW / 2, 0, cx + neckW / 2, 0);
    neckGrad.addColorStop(0, '#334155');
    neckGrad.addColorStop(0.35, '#94a3b8');
    neckGrad.addColorStop(0.7, '#475569');
    neckGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = neckGrad;
    ctx.fillRect(cx - neckW / 2, barY, neckW, this.gridY - barY + 2);

    if (flowing) {
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(cx - neckW * 0.26, barY + 2, neckW * 0.52, this.gridY - barY + 1);
    }

    // Flange collar at grid entry
    ctx.fillStyle = '#64748b';
    this.roundRect(ctx, cx - neckW * 0.68, this.gridY - 9, neckW * 1.36, 9, 3);
    ctx.fill();

    // Spoked red/brass valve wheel
    const wheelR = Math.min(cs * 0.36, this.headerH * 0.38);
    ctx.translate(cx, topY + this.headerH * 0.38);
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;

    ctx.rotate(this.valveAngle);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = Math.max(4, wheelR * 0.24);
    ctx.beginPath();
    ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = Math.max(2.5, wheelR * 0.14);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * -wheelR, Math.sin(a) * -wheelR);
      ctx.lineTo(Math.cos(a) * wheelR, Math.sin(a) * wheelR);
      ctx.stroke();
    }

    // Center brass nut
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#d4a64a';
    ctx.beginPath();
    ctx.arc(0, 0, wheelR * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // SUPPLY label
    ctx.save();
    ctx.font = `700 ${Math.max(9, Math.round(cs * 0.18))}px "Segoe UI", sans-serif`;
    ctx.fillStyle = '#93c5fd';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('SUPPLY', this.gridX + 10, barY);
    ctx.restore();
  }

  drawTanks(ctx, state) {
    const cs = this.cellSize;
    const baseY = this.gridY + ROWS * cs;

    for (const tank of state.level.tanks) {
      const cx = this.gridX + (tank.col + 0.5) * cs;
      const fill = state.tankFillMap.get(tank.col) || 0;
      const tankW = cs * 1.12;
      const tankH = this.footerH * 0.72;
      const tx = cx - tankW / 2;
      const ty = baseY + 12;

      ctx.save();
      // Inlet neck from bottom row
      const neckW = cs * 0.34;
      ctx.fillStyle = '#475569';
      ctx.fillRect(cx - neckW / 2, baseY - 2, neckW, 15);
      if (fill > 0.05) {
        ctx.fillStyle = '#0ea5e9';
        ctx.fillRect(cx - neckW * 0.25, baseY - 2, neckW * 0.5, 15);
      }

      // Outer tank housing
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      const bodyGrad = ctx.createLinearGradient(tx, ty, tx + tankW, ty);
      bodyGrad.addColorStop(0, '#1e293b');
      bodyGrad.addColorStop(0.5, '#334155');
      bodyGrad.addColorStop(1, '#0f172a');
      ctx.fillStyle = bodyGrad;
      this.roundRect(ctx, tx, ty, tankW, tankH, 8);
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.strokeStyle = fill >= 0.99 ? '#22c55e' : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = fill >= 0.99 ? 2.2 : 1.4;
      ctx.stroke();

      // Inner sight glass window
      const pad = 6;
      const gx = tx + pad;
      const gy = ty + pad;
      const gw = tankW - pad * 2;
      const gh = tankH - pad * 2 - 12;

      ctx.save();
      this.roundRect(ctx, gx, gy, gw, gh, 4);
      ctx.clip();

      ctx.fillStyle = '#09111a';
      ctx.fillRect(gx, gy, gw, gh);

      // Rising blue water
      if (fill > 0) {
        const waterH = gh * Math.min(1, fill);
        const wy = gy + gh - waterH;
        const wGrad = ctx.createLinearGradient(0, wy, 0, gy + gh);
        wGrad.addColorStop(0, '#38bdf8');
        wGrad.addColorStop(0.35, '#0284c7');
        wGrad.addColorStop(1, '#0369a1');
        ctx.fillStyle = wGrad;
        ctx.fillRect(gx, wy, gw, waterH);

        // Animated meniscus ripple
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.75)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let i = 0; i <= 8; i++) {
          const px = gx + (gw * i) / 8;
          const py = wy + Math.sin(this.time * 5 + i * 0.9) * 1.4;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.restore();

      // Glass sheen
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.16)';
      ctx.lineWidth = 1;
      this.roundRect(ctx, gx, gy, gw, gh, 4);
      ctx.stroke();

      // Tank label + LED
      ctx.font = `700 ${Math.max(8, Math.round(cs * 0.16))}px "Segoe UI", sans-serif`;
      ctx.fillStyle = fill >= 0.99 ? '#86efac' : '#94a3b8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tank.label || 'TANK', cx, ty + tankH - 7);

      ctx.fillStyle = fill >= 0.99 ? '#22c55e' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(tx + tankW - 10, ty + tankH - 7, 2.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  getMaterialPalette(modifier) {
    if (modifier === MODIFIERS.LOCKED) {
      return {
        outer: '#4a3514',
        mid: '#c89b3c',
        highlight: '#f7d982',
        dark: '#75531a',
        bore: '#18140d',
      };
    }
    if (modifier === MODIFIERS.RUSTED) {
      return {
        outer: '#3b1c0e',
        mid: '#b4532a',
        highlight: '#e08955',
        dark: '#6d2c12',
        bore: '#1c100a',
      };
    }
    return {
      outer: '#233140',
      mid: '#8ea4b8',
      highlight: '#dce7f2',
      dark: '#4a5f75',
      bore: '#0e1721',
    };
  }

  drawChannelStroke(ctx, ports, pipeW, color, isBridgeLower = false) {
    const half = this.cellSize * 0.5;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = isBridgeLower ? pipeW * 0.86 : pipeW;

    if (ports.length === 1) {
      const p0 = PORT_OFFSET[ports[0]];
      ctx.beginPath();
      ctx.moveTo(p0.x * this.cellSize, p0.y * this.cellSize);
      ctx.lineTo(0, 0);
      ctx.stroke();
      return;
    }

    if (ports.length === 2) {
      const p0 = PORT_OFFSET[ports[0]];
      const p1 = PORT_OFFSET[ports[1]];
      ctx.beginPath();
      ctx.moveTo(p0.x * half * 2, p0.y * half * 2);
      ctx.quadraticCurveTo(0, 0, p1.x * half * 2, p1.y * half * 2);
      ctx.stroke();
      return;
    }

    // Tee / Cross
    for (const p of ports) {
      const off = PORT_OFFSET[p];
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(off.x * this.cellSize, off.y * this.cellSize);
      ctx.stroke();
    }
  }

  drawPipes(ctx, state) {
    const cs = this.cellSize;
    const pipeW = cs * 0.34;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = state.grid[r][c];
        if (!tile) continue;

        const { x, y } = this.tileCenter(c, r);
        const palette = this.getMaterialPalette(tile.modifier);
        const shakeX = tile.shakeTime > 0 ? Math.sin(tile.shakeTime * 75) * 3 : 0;

        ctx.save();
        ctx.translate(x + shakeX, y);

        // Clip cleanly to cell bounds
        ctx.save();
        ctx.beginPath();
        ctx.rect(-cs / 2 + 1, -cs / 2 + 1, cs - 2, cs - 2);
        ctx.clip();

        ctx.rotate(tile.visualAngle);

        const baseChannels = getBaseChannels(tile.type);

        // Draw each independent channel (bridges draw lower first, then upper!)
        baseChannels.forEach((ports, chIdx) => {
          const isLower = tile.type === PIPE_TYPES.BRIDGE && chIdx === 0;
          const isUpper = tile.type === PIPE_TYPES.BRIDGE && chIdx === 1;
          const fill = tile.channelFill[chIdx] || 0;

          // 2.5D drop shadow
          ctx.save();
          ctx.translate(isUpper ? 4.5 : 2.5, isUpper ? 5.5 : 3.5);
          this.drawChannelStroke(ctx, ports, pipeW + 4, 'rgba(0,0,0,0.42)', isLower);
          ctx.restore();

          // Outer dark metal rim
          this.drawChannelStroke(ctx, ports, pipeW + 5, palette.outer, isLower);

          // Main metallic body
          this.drawChannelStroke(ctx, ports, pipeW, palette.mid, isLower);

          // Highlight strip along pipe ridge
          this.drawChannelStroke(ctx, ports, pipeW * 0.56, palette.highlight, isLower);

          // Inner recessed bore (shows fluid cleanly!)
          this.drawChannelStroke(ctx, ports, pipeW * 0.5, palette.bore, isLower);

          // Animated blue pressurized fluid
          if (fill > 0.01) {
            ctx.save();
            ctx.strokeStyle = isLower ? '#0284c7' : '#0ea5e9';
            ctx.lineWidth = pipeW * (isLower ? 0.34 : 0.42);
            ctx.globalAlpha = Math.min(1, fill * 1.15);
            this.drawChannelStroke(ctx, ports, pipeW * 0.42, isLower ? '#0284c7' : '#0ea5e9', isLower);

            // Flowing cyan highlight dashes / bubbles
            ctx.setLineDash([cs * 0.14, cs * 0.16]);
            ctx.lineDashOffset = -this.time * cs * 0.95;
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
            ctx.lineWidth = Math.max(2, pipeW * 0.16);
            this.drawChannelStroke(ctx, ports, pipeW * 0.18, 'rgba(186, 230, 253, 0.85)', isLower);
            ctx.setLineDash([]);
            ctx.restore();
          }

          // Bridge deck separation plate under upper channel
          if (isUpper) {
            ctx.fillStyle = '#0f172a';
            ctx.strokeStyle = palette.dark;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.rect(-cs * 0.24, -pipeW * 0.62, cs * 0.48, pipeW * 1.24);
            ctx.fill();
            ctx.stroke();

            // Redraw upper tube over separator
            this.drawChannelStroke(ctx, ports, pipeW + 4, palette.outer, false);
            this.drawChannelStroke(ctx, ports, pipeW, palette.mid, false);
            this.drawChannelStroke(ctx, ports, pipeW * 0.52, palette.highlight, false);
            this.drawChannelStroke(ctx, ports, pipeW * 0.46, palette.bore, false);
            if (fill > 0.01) {
              this.drawChannelStroke(ctx, ports, pipeW * 0.38, '#38bdf8', false);
              ctx.save();
              ctx.setLineDash([cs * 0.14, cs * 0.16]);
              ctx.lineDashOffset = -this.time * cs * 0.95;
              this.drawChannelStroke(ctx, ports, pipeW * 0.15, '#e0f2fe', false);
              ctx.restore();
            }
          }
        });

        // Hub joint for Tee, Cross, or Dead-End Cap
        if (tile.type === PIPE_TYPES.TEE || tile.type === PIPE_TYPES.CROSS) {
          ctx.fillStyle = palette.dark;
          ctx.beginPath();
          ctx.arc(0, 0, pipeW * 0.66, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = palette.highlight;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        } else if (tile.type === PIPE_TYPES.CAP) {
          // Heavy bolted dead-end cap plug
          ctx.fillStyle = palette.dark;
          ctx.strokeStyle = palette.highlight;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, pipeW * 0.72, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(0, 0, pipeW * 0.34, 0, Math.PI * 2);
          ctx.fill();

          // Cross bolt slot
          ctx.strokeStyle = palette.highlight;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(-pipeW * 0.22, 0);
          ctx.lineTo(pipeW * 0.22, 0);
          ctx.moveTo(0, -pipeW * 0.22);
          ctx.lineTo(0, pipeW * 0.22);
          ctx.stroke();
        }

        // Corner rivets for Locked Brass Anchor
        if (tile.modifier === MODIFIERS.LOCKED) {
          const d = pipeW * 0.42;
          ctx.fillStyle = '#fef08a';
          ctx.strokeStyle = '#451a03';
          ctx.lineWidth = 1;
          for (const [rx, ry] of [[-d, -d], [d, -d], [-d, d], [d, d]]) {
            ctx.beginPath();
            ctx.arc(rx, ry, Math.max(2, cs * 0.042), 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }

        // Rust speckles for Rusted Pipe
        if (tile.modifier === MODIFIERS.RUSTED) {
          ctx.fillStyle = 'rgba(251, 146, 60, 0.5)';
          for (let i = 0; i < 4; i++) {
            const a = i * 1.65 + 0.4;
            ctx.beginPath();
            ctx.arc(Math.cos(a) * pipeW * 0.32, Math.sin(a) * pipeW * 0.32, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.restore(); // end cell clip

        // Unrotated overlays: Inline Pressure Gauge dial
        if (tile.modifier === MODIFIERS.GAUGE) {
          this.drawGaugeOverlay(ctx, cs, tile.pressurized);
        }

        // Rusted move-cost badge "2"
        if (tile.modifier === MODIFIERS.RUSTED) {
          ctx.save();
          ctx.fillStyle = '#7c2d12';
          ctx.strokeStyle = '#fdba74';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(cs * 0.34, -cs * 0.34, cs * 0.14, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.font = `800 ${Math.max(9, Math.round(cs * 0.16))}px "Segoe UI", sans-serif`;
          ctx.fillStyle = '#ffedd5';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('2', cs * 0.34, -cs * 0.33);
          ctx.restore();
        }

        // Click ripple pulse
        if (tile.highlightPulse > 0) {
          ctx.save();
          ctx.strokeStyle = `rgba(34, 211, 238, ${tile.highlightPulse * 0.6})`;
          ctx.lineWidth = 2;
          const rad = cs * 0.28 + (1 - tile.highlightPulse) * cs * 0.2;
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.restore();
      }
    }
  }

  drawGaugeOverlay(ctx, cs, pressurized) {
    const r = cs * 0.27;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 8;

    // Brass bezel
    ctx.fillStyle = pressurized ? '#15803d' : '#1e293b';
    ctx.strokeStyle = pressurized ? '#4ade80' : '#d4a64a';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Dial face
    ctx.fillStyle = '#09131d';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.fill();

    // Scale arc
    ctx.strokeStyle = pressurized ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.56, Math.PI * 0.8, Math.PI * 2.2);
    ctx.stroke();

    // Animated needle
    const targetAng = pressurized
      ? Math.PI * 1.9 + Math.sin(this.time * 12) * 0.08
      : Math.PI * 0.9;
    ctx.strokeStyle = pressurized ? '#4ade80' : '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(targetAng) * r * 0.62, Math.sin(targetAng) * r * 0.62);
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawPortRings(ctx, state) {
    const cs = this.cellSize;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const tile = state.grid[r][c];
        if (!tile) continue;
        const ctr = this.tileCenter(c, r);
        const channels = getChannelsAt(tile);
        const drawn = new Set();

        for (const ch of channels) {
          for (const p of ch) {
            if (drawn.has(p)) continue;
            drawn.add(p);

            const matched = isPortMatched(state.grid, state.level, c, r, p);
            const off = PORT_OFFSET[p];
            const px = ctr.x + off.x * cs * 0.86;
            const py = ctr.y + off.y * cs * 0.86;

            ctx.save();
            const color = matched ? '#22c55e' : '#f59e0b';
            ctx.fillStyle = color;
            ctx.shadowColor = color;
            ctx.shadowBlur = matched ? 7 : 9;
            ctx.beginPath();
            ctx.arc(px, py, Math.max(2.6, cs * 0.058), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.save();
      if (p.kind === 'drop') {
        ctx.fillStyle = `rgba(56, 189, 248, ${alpha * 0.92})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'mist') {
        ctx.fillStyle = `rgba(224, 242, 254, ${alpha * 0.45})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.fillStyle = `rgba(74, 222, 128, ${alpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
