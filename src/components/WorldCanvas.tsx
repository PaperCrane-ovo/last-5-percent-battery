import React, { useEffect, useRef } from 'react';
import { HelpCircle, Volume2, VolumeX } from 'lucide-react';
import { ACTS_META, computeRemainingKm, formatSimClock } from '../data/acts';
import type { SimState } from '../engine/types';

interface WorldCanvasProps {
  sim: SimState;
  muted: boolean;
  onToggleMute: () => void;
  onOpenHelp: () => void;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  depth: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

interface Building {
  x: number;
  w: number;
  h: number;
  layer: 0 | 1;
  windows: Array<{ rx: number; ry: number; lit: boolean }>;
}

function generateBuildings(): Building[] {
  const result: Building[] = [];
  let xFar = 0;
  for (let i = 0; i < 16; i++) {
    const w = 32 + ((i * 29) % 44);
    const h = 48 + ((i * 37) % 68);
    const windows: Array<{ rx: number; ry: number; lit: boolean }> = [];
    for (let wy = 10; wy < h - 14; wy += 14) {
      for (let wx = 6; wx < w - 10; wx += 11) {
        windows.push({
          rx: wx,
          ry: wy,
          lit: (i * 7 + wx * 3 + wy) % 5 === 0,
        });
      }
    }
    result.push({ x: xFar, w, h, layer: 0, windows });
    xFar += w + 4;
  }

  let xMid = 0;
  for (let i = 0; i < 12; i++) {
    const w = 44 + ((i * 41) % 52);
    const h = 36 + ((i * 23) % 54);
    const windows: Array<{ rx: number; ry: number; lit: boolean }> = [];
    for (let wy = 10; wy < h - 12; wy += 16) {
      for (let wx = 8; wx < w - 12; wx += 14) {
        windows.push({
          rx: wx,
          ry: wy,
          lit: (i * 11 + wx + wy) % 7 === 0,
        });
      }
    }
    result.push({ x: xMid, w, h, layer: 1, windows });
    xMid += w + 10;
  }
  return result;
}

const BUILDINGS = generateBuildings();

export const WorldCanvas: React.FC<WorldCanvasProps> = ({
  sim,
  muted,
  onToggleMute,
  onOpenHelp,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<SimState>(sim);

  useEffect(() => {
    simRef.current = sim;
  }, [sim]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth || 380;
    let height = container.clientHeight || 240;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(200, Math.floor(rect.width));
      height = Math.max(120, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const drops: RainDrop[] = Array.from({ length: 90 }, (_, i) => ({
      x: (i * 53) % 450,
      y: (i * 31) % 280,
      len: 10 + (i % 12),
      speed: 240 + (i % 6) * 45,
      depth: i % 3 === 0 ? 1 : 0,
    }));

    const ripples: Ripple[] = Array.from({ length: 14 }, (_, i) => ({
      x: 20 + ((i * 67) % 360),
      y: 0,
      r: 1.5 + ((i * 2.1) % 12),
      maxR: 11 + (i % 6) * 2.5,
      alpha: 0.45,
    }));

    let rafId = 0;
    let lastTs: number | null = null;
    let animTime = 0;
    let scrollX = 0;

    const render = (now: number) => {
      const dt = lastTs === null ? 0.016 : Math.max(0, Math.min(0.05, (now - lastTs) / 1000));
      lastTs = now;
      animTime += dt;

      const s = simRef.current;
      const groundY = Math.round(height * 0.78);
      const isMoving =
        !s.isGameOver &&
        s.ownerState !== 'scanning_gate' &&
        s.ownerState !== 'waiting_car' &&
        s.ownerState !== 'checking_map' &&
        s.ownerState !== 'puddle_trip' &&
        s.ownerState !== 'frustrated' &&
        s.ownerState !== 'shutdown';

      const walkSpeed = s.inTunnel ? 185 : isMoving ? 30 : 4;
      scrollX += walkSpeed * dt;

      // 1. Sky / Subway Tunnel Backdrop
      const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
      if (s.inTunnel) {
        skyGrad.addColorStop(0, '#040710');
        skyGrad.addColorStop(1, '#0E1729');
      } else if (!s.streetLightsOn) {
        skyGrad.addColorStop(0, '#03050C');
        skyGrad.addColorStop(1, '#090F1D');
      } else {
        skyGrad.addColorStop(0, '#0B1020');
        skyGrad.addColorStop(0.65, '#131D35');
        skyGrad.addColorStop(1, '#1E293B');
      }
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Parallax Buildings OR Subway Tunnel Interior
      if (s.inTunnel) {
        const spacing = 92;
        const offset = scrollX % spacing;
        // Tunnel wall ribs rushing by outside window
        for (let x = -offset; x < width + spacing; x += spacing) {
          ctx.fillStyle = '#141E33';
          ctx.fillRect(x, 12, 14, groundY - 12);
          ctx.fillStyle = 'rgba(245, 196, 105, 0.22)';
          ctx.fillRect(x + 34, 34, 24, 3);
        }
        // Subtle subway carriage handrail & hanging straps
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 46);
        ctx.lineTo(width, 46);
        ctx.stroke();

        const sway = Math.sin(animTime * 4.5) * 3;
        for (let sx = 45; sx < width - 20; sx += 76) {
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(sx, 46);
          ctx.lineTo(sx + sway, 62);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(sx + sway, 67, 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        const span0 = 800;
        const off0 = (scrollX * 0.18) % span0;
        for (const b of BUILDINGS) {
          if (b.layer !== 0) continue;
          const drawX = (((b.x - off0) % span0) + span0) % span0 - 60;
          if (drawX > width + 60 || drawX + b.w < -60) continue;
          ctx.fillStyle = s.streetLightsOn ? '#0D1528' : '#060A15';
          ctx.fillRect(drawX, groundY - b.h, b.w, b.h);
          if (s.streetLightsOn) {
            for (const win of b.windows) {
              if (!win.lit) continue;
              ctx.fillStyle = 'rgba(245, 196, 105, 0.22)';
              ctx.fillRect(drawX + win.rx, groundY - b.h + win.ry, 4, 5);
            }
          }
        }

        const span1 = 760;
        const off1 = (scrollX * 0.42) % span1;
        for (const b of BUILDINGS) {
          if (b.layer !== 1) continue;
          const drawX = (((b.x - off1) % span1) + span1) % span1 - 70;
          if (drawX > width + 70 || drawX + b.w < -70) continue;
          ctx.fillStyle = s.streetLightsOn ? '#141F36' : '#0A1020';
          ctx.fillRect(drawX, groundY - b.h, b.w, b.h);
          if (s.streetLightsOn) {
            for (const win of b.windows) {
              if (!win.lit) continue;
              ctx.fillStyle = 'rgba(245, 196, 105, 0.32)';
              ctx.fillRect(drawX + win.rx, groundY - b.h + win.ry, 5, 6);
            }
          }
        }
      }

      // 3. Streetlights & Warm Amber Light Cones
      if (!s.inTunnel && s.streetLightsOn) {
        const lampSpacing = 170;
        const lampOff = (scrollX * 0.85) % lampSpacing;
        for (let lx = width - lampOff + 40; lx > -60; lx -= lampSpacing) {
          ctx.strokeStyle = '#27344D';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(lx, groundY);
          ctx.lineTo(lx, groundY - 94);
          ctx.lineTo(lx - 14, groundY - 94);
          ctx.stroke();

          const bulbX = lx - 14;
          const bulbY = groundY - 92;
          const coneGrad = ctx.createRadialGradient(bulbX, bulbY, 2, bulbX, bulbY + 46, 82);
          coneGrad.addColorStop(0, 'rgba(245, 196, 105, 0.55)');
          coneGrad.addColorStop(0.35, 'rgba(245, 196, 105, 0.16)');
          coneGrad.addColorStop(1, 'rgba(245, 196, 105, 0)');
          ctx.fillStyle = coneGrad;
          ctx.beginPath();
          ctx.moveTo(bulbX - 4, bulbY);
          ctx.lineTo(bulbX - 58, groundY + 8);
          ctx.lineTo(bulbX + 46, groundY + 8);
          ctx.lineTo(bulbX + 4, bulbY);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#F5C469';
          ctx.beginPath();
          ctx.arc(bulbX, bulbY, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (!s.inTunnel && !s.streetLightsOn) {
        // Broken dark alley streetlamp pole (unlit)
        const brokenX = Math.round(width * 0.72);
        ctx.strokeStyle = '#1E293B';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(brokenX, groundY);
        ctx.lineTo(brokenX, groundY - 88);
        ctx.lineTo(brokenX - 12, groundY - 84);
        ctx.stroke();
      }

      // 4. Act-Specific Landmarks
      const ownerX = Math.round(width * 0.36);

      // Act 1: Subway AFC Turnstile Gate
      if (s.act === 1 && s.actFlags.act1_gate_started) {
        const gateX = s.actFlags.act1_gate_passed ? ownerX - 62 : ownerX + 42;
        ctx.fillStyle = '#1E293B';
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 1.5;
        ctx.fillRect(gateX, groundY - 34, 24, 34);
        ctx.strokeRect(gateX, groundY - 34, 24, 34);

        const gatePassed = Boolean(s.actFlags.act1_gate_passed);
        const gateBlocked = Boolean(s.task?.blockedReason);
        ctx.fillStyle = gatePassed ? '#22C55E' : gateBlocked ? '#FF3B30' : '#F5C469';
        ctx.fillRect(gateX + 4, groundY - 30, 16, 4);

        if (!gatePassed && !s.isGameOver) {
          ctx.fillStyle = gateBlocked ? 'rgba(255, 59, 48, 0.22)' : 'rgba(34, 197, 94, 0.24)';
          ctx.beginPath();
          ctx.moveTo(gateX + 6, groundY - 30);
          ctx.lineTo(gateX - 10, groundY - 56);
          ctx.lineTo(gateX + 24, groundY - 56);
          ctx.lineTo(gateX + 18, groundY - 30);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Act 2: Pulsing GPS Weak-Signal Radar indicator inside tunnel
      if (s.act === 2 && s.hardware.gps && !s.isGameOver) {
        const pulse = 0.4 + Math.abs(Math.sin(animTime * 6)) * 0.6;
        ctx.strokeStyle = `rgba(255, 59, 48, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 1.5;
        const rx = ownerX + 28;
        const ry = groundY - 72;
        ctx.beginPath();
        ctx.arc(rx, ry, 8 + ((animTime * 18) % 14), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(255, 59, 48, ${pulse.toFixed(2)})`;
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'left';
        ctx.fillText('GPS 弱信号!', rx + 14, ry + 3);
      }

      // Act 3: Fork Signpost OR Deep Puddle Hazard
      if (s.act === 3 && s.task && s.task.id === 'act3_fork' && !s.task.completed) {
        const signX = Math.round(width * 0.7);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(signX, groundY);
        ctx.lineTo(signX, groundY - 64);
        ctx.stroke();

        ctx.fillStyle = '#0F172A';
        ctx.strokeStyle = s.hardware.gps ? '#22C55E' : '#475569';
        ctx.lineWidth = 1.2;
        ctx.fillRect(signX - 30, groundY - 62, 60, 15);
        ctx.strokeRect(signX - 30, groundY - 62, 60, 15);
        ctx.fillStyle = s.hardware.gps ? '#86EFAC' : '#64748B';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('← 北门 | 巷 →', signX, groundY - 51);
      }

      // Act 4: Pickup Curb Sign + Approaching Car with Headlights
      if (s.act === 4 || s.act === 5) {
        const signX = Math.round(width * 0.78);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(signX, groundY);
        ctx.lineTo(signX, groundY - 62);
        ctx.stroke();

        ctx.fillStyle = '#1E293B';
        ctx.strokeStyle = '#F5C469';
        ctx.lineWidth = 1;
        ctx.fillRect(signX - 18, groundY - 76, 36, 16);
        ctx.strokeRect(signX - 18, groundY - 76, 36, 16);
        ctx.fillStyle = '#F5C469';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('北门', signX, groundY - 65);

        if (s.actFlags.act4_ride_matched || s.act === 5) {
          const blink = Math.floor(animTime * 3.5) % 2 === 0;
          const carX = Math.round(width * 0.68);
          ctx.fillStyle = '#0F172A';
          ctx.strokeStyle = '#475569';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(carX, groundY - 24, 62, 18, 4);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.roundRect(carX + 10, groundY - 35, 36, 13, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#020617';
          ctx.beginPath();
          ctx.arc(carX + 14, groundY - 5, 6, 0, Math.PI * 2);
          ctx.arc(carX + 48, groundY - 5, 6, 0, Math.PI * 2);
          ctx.fill();

          const hlGrad = ctx.createLinearGradient(carX, groundY - 14, carX - 95, groundY - 6);
          hlGrad.addColorStop(0, 'rgba(248, 250, 252, 0.35)');
          hlGrad.addColorStop(1, 'rgba(248, 250, 252, 0)');
          ctx.fillStyle = hlGrad;
          ctx.beginPath();
          ctx.moveTo(carX, groundY - 17);
          ctx.lineTo(carX - 95, groundY - 26);
          ctx.lineTo(carX - 95, groundY);
          ctx.lineTo(carX, groundY - 11);
          ctx.closePath();
          ctx.fill();

          if (blink) {
            ctx.fillStyle = '#F5C469';
            ctx.beginPath();
            ctx.arc(carX + 2, groundY - 15, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 5. Wet Ground / Subway Floor + Deep Puddle Hazard
      const groundGrad = ctx.createLinearGradient(0, groundY, 0, height);
      groundGrad.addColorStop(0, s.inTunnel ? '#161F33' : '#0F172A');
      groundGrad.addColorStop(1, '#050812');
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, groundY, width, height - groundY);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, groundY);
      ctx.lineTo(width, groundY);
      ctx.stroke();

      // Act 3 visible deep puddle ahead of owner
      const isPuddleTask =
        s.act === 3 &&
        s.task &&
        (s.task.id === 'act3_puddle_1' || s.task.id === 'act3_puddle_2') &&
        !s.task.completed;
      if (isPuddleTask) {
        const px = ownerX + 68;
        const py = groundY + 7;
        ctx.fillStyle = s.hardware.flashlight
          ? 'rgba(56, 189, 248, 0.32)'
          : 'rgba(255, 59, 48, 0.24)';
        ctx.strokeStyle = s.hardware.flashlight ? '#38BDF8' : '#FF3B30';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(px, py, 32, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = s.hardware.flashlight ? '#BAE6FD' : '#FCA5A5';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(s.hardware.flashlight ? '绕行中' : '⚠ 深水坑', px, groundY - 6);
      }

      // Puddle ripples
      if (s.rainIntensity > 0.15) {
        for (const rip of ripples) {
          rip.r += dt * (12 + s.rainIntensity * 14);
          if (rip.r > rip.maxR) {
            rip.r = 1;
            rip.x = ((rip.x + 97) % (width - 24)) + 12;
            rip.y = groundY + 6 + ((rip.x * 13) % Math.max(10, height - groundY - 14));
          }
          if (rip.y < groundY + 4) {
            rip.y = groundY + 8 + ((rip.x * 7) % Math.max(8, height - groundY - 12));
          }
          const safeR = Math.max(0.5, rip.r);
          const a = Math.max(0, 1 - safeR / rip.maxR) * 0.35 * s.rainIntensity;
          ctx.strokeStyle = `rgba(148, 163, 184, ${a.toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(rip.x, rip.y, safeR, safeR * 0.3, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 6. Minimalist Character Silhouette (机主) + Phone Screen Face Glow + Flashlight
      const isTripped = s.ownerState === 'puddle_trip';
      const subwayVibration = s.inTunnel ? Math.sin(animTime * 14) * 0.7 : 0;
      const bob = isTripped
        ? 9
        : isMoving && !s.inTunnel
          ? Math.sin(animTime * 8) * 1.8
          : subwayVibration;
      const legSwing = isMoving && !s.inTunnel ? Math.sin(animTime * 8) * 7 : 0;
      const footY = groundY;
      const hipY = footY - 22 + bob;
      const shoulderY = hipY - 20;
      const headY = shoulderY - 9;

      // Flashlight beam cone (illuminates dark alley dramatically!)
      if (s.hardware.flashlight && !s.isGameOver) {
        const beamGrad = ctx.createLinearGradient(ownerX + 14, hipY - 8, ownerX + 180, groundY + 14);
        beamGrad.addColorStop(0, 'rgba(254, 249, 195, 0.58)');
        beamGrad.addColorStop(0.55, 'rgba(254, 249, 195, 0.2)');
        beamGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(ownerX + 14, hipY - 8);
        ctx.lineTo(ownerX + 185, groundY - 22);
        ctx.lineTo(ownerX + 165, groundY + 28);
        ctx.closePath();
        ctx.fill();
      }

      // Puddle splash droplets when tripped
      if (isTripped) {
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.65)';
        ctx.lineWidth = 1.6;
        for (let k = -2; k <= 2; k++) {
          const spY = groundY - 6 - Math.abs(Math.sin(animTime * 7 + k)) * 12;
          ctx.beginPath();
          ctx.moveTo(ownerX + k * 9, groundY);
          ctx.lineTo(ownerX + k * 12, spY);
          ctx.stroke();
        }
      }

      // Legs
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (isTripped) {
        ctx.moveTo(ownerX, hipY);
        ctx.lineTo(ownerX - 10, footY);
        ctx.moveTo(ownerX, hipY);
        ctx.lineTo(ownerX + 13, footY - 2);
      } else {
        ctx.moveTo(ownerX, hipY);
        ctx.lineTo(ownerX - 4 - legSwing, footY);
        ctx.moveTo(ownerX, hipY);
        ctx.lineTo(ownerX + 4 + legSwing, footY);
      }
      ctx.stroke();

      // Torso & overcoat
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ownerX - 7, shoulderY);
      ctx.lineTo(ownerX + 7, shoulderY);
      ctx.lineTo(ownerX + 10, hipY + 3);
      ctx.lineTo(ownerX - 9, hipY + 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Backpack
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.roundRect(ownerX - 13, shoulderY + 2, 7, 16, 3);
      ctx.fill();
      ctx.stroke();

      // Head
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ownerX + 1, headY, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Headphones arc while music is alive
      if (s.hasHeadphones) {
        ctx.strokeStyle = '#22C55E';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ownerX + 1, headY - 1, 8.2, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
      }

      // Arm holding phone
      const phoneX = ownerX + 15;
      const phoneY = shoulderY + 7;
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(ownerX + 4, shoulderY + 4);
      ctx.lineTo(ownerX + 11, shoulderY + 11);
      ctx.lineTo(phoneX, phoneY);
      ctx.stroke();

      // Phone device
      ctx.fillStyle = s.isGameOver ? '#334155' : '#F8FAFC';
      ctx.fillRect(phoneX - 1.5, phoneY - 5, 3.5, 7);

      // Dynamic phone screen face glow bound directly to brightness
      if (!s.isGameOver) {
        const bNorm = (s.hardware.brightness - 10) / 90;
        const glowRadius = 14 + bNorm * 38;
        const glowAlpha = 0.12 + bNorm * 0.52;
        const glowColor =
          s.displayPercent <= 1
            ? `rgba(255, 130, 115, ${glowAlpha.toFixed(3)})`
            : `rgba(186, 230, 253, ${glowAlpha.toFixed(3)})`;
        const faceGlow = ctx.createRadialGradient(
          phoneX - 2,
          phoneY - 2,
          1,
          ownerX + 4,
          headY + 2,
          glowRadius
        );
        faceGlow.addColorStop(0, glowColor);
        faceGlow.addColorStop(1, 'rgba(186, 230, 253, 0)');
        ctx.fillStyle = faceGlow;
        ctx.beginPath();
        ctx.arc(ownerX + 6, headY + 4, glowRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Umbrella during outdoor heavy rain (Acts 3, 4, 5)
      if (!s.inTunnel && (s.act >= 3 || s.ownerState === 'umbrella' || s.ownerState === 'waiting_car')) {
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(ownerX - 5, shoulderY + 6);
        ctx.lineTo(ownerX - 2, headY - 22);
        ctx.stroke();

        ctx.fillStyle = '#1E293B';
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(ownerX - 2, headY - 12, 20, Math.PI * 1.05, Math.PI * 1.95);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Frustration stress sparks near head
      if (s.frustration >= 35 && !s.isGameOver) {
        const pulse = 0.55 + Math.sin(animTime * 10) * 0.45;
        ctx.strokeStyle = `rgba(255, 59, 48, ${pulse.toFixed(2)})`;
        ctx.lineWidth = 1.8;
        const fx = ownerX - 11;
        const fy = headY - 10;
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx - 4, fy - 4);
        ctx.moveTo(fx + 2, fy - 4);
        ctx.lineTo(fx - 2, fy - 7);
        ctx.stroke();
      }

      // 7. Wind-Blown Diagonal Rain Particles
      const activeDropCount = Math.floor(drops.length * s.rainIntensity);
      for (let i = 0; i < activeDropCount; i++) {
        const d = drops[i];
        d.x -= d.speed * 0.24 * dt;
        d.y += d.speed * dt;
        if (d.y > groundY + 14 || d.x < -20) {
          d.x = (d.x + width + 40) % (width + 60);
          d.y = -10 - (i % 18);
        }
        ctx.strokeStyle =
          d.depth === 1 ? 'rgba(186, 230, 253, 0.36)' : 'rgba(148, 163, 184, 0.2)';
        ctx.lineWidth = d.depth === 1 ? 1.2 : 0.8;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - d.len * 0.24, d.y + d.len);
        ctx.stroke();
      }

      // 8. 1% Voltage Flicker Vignette / Cold-Start Flash
      if (s.displayPercent <= 1 && !s.isGameOver) {
        const flicker =
          0.26 + Math.sin(animTime * 15) * 0.08 + (Math.sin(animTime * 37) > 0.88 ? 0.14 : 0);
        const vig = ctx.createRadialGradient(
          width / 2,
          height / 2,
          Math.min(width, height) * 0.25,
          width / 2,
          height / 2,
          Math.max(width, height) * 0.72
        );
        vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
        vig.addColorStop(1, `rgba(255, 59, 48, ${flicker.toFixed(3)})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, width, height);
      }

      if (s.simTime < s.coldStartFlashUntil) {
        ctx.fillStyle = 'rgba(255, 59, 48, 0.18)';
        ctx.fillRect(0, 0, width, height);
      }

      const dimAlpha = ((100 - s.hardware.brightness) / 90) * 0.28;
      if (dimAlpha > 0.01) {
        ctx.fillStyle = `rgba(3, 6, 14, ${dimAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const actMeta = ACTS_META[sim.act];
  const clockStr = formatSimClock(Math.max(0, sim.simTime - sim.delayOffsetSec));
  const remainKm = computeRemainingKm(Math.max(0, sim.simTime - sim.delayOffsetSec));

  const bubbleColors: Record<string, string> = {
    normal: 'border-slate-500/60 bg-[#0F172A]/92 text-slate-100',
    warn: 'border-amber-400/75 bg-[#1F170A]/92 text-amber-200',
    urgent: 'border-[#FF3B30]/85 bg-[#240B0E]/94 text-red-200',
    relief: 'border-emerald-400/75 bg-[#0A1F17]/92 text-emerald-200',
  };

  return (
    <div
      ref={containerRef}
      data-testid="world-viewport"
      className="relative h-full w-full overflow-hidden border-b border-slate-800/90 bg-[#0B1020] select-none"
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {/* Top Atmospheric HUD */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 bg-gradient-to-b from-[#070B16]/90 via-[#070B16]/50 to-transparent px-3 pt-2.5 pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-400" />
            <span className="truncate text-[11px] font-semibold tracking-wide text-slate-100">
              {actMeta.title}
            </span>
          </div>
          <div className="mt-0.5 font-mono-tech text-[10px] text-slate-400">
            {actMeta.location} · 距家 {remainKm.toFixed(1)} km
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="打开玩法指南"
              title="玩法指南（打开时自动暂停）"
              data-testid="help-guide-btn"
              onClick={onOpenHelp}
              className="pointer-events-auto flex h-5 w-5 items-center justify-center rounded bg-slate-900/80 text-amber-300 ring-1 ring-amber-400/40 transition hover:bg-amber-500/20 hover:text-amber-200"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={muted ? '取消静音' : '静音'}
              data-testid="audio-mute-btn"
              onClick={onToggleMute}
              className="pointer-events-auto flex h-5 w-5 items-center justify-center rounded bg-slate-900/80 text-slate-300 ring-1 ring-slate-700/80 transition hover:text-white"
            >
              {muted ? <VolumeX className="h-3 w-3 text-slate-500" /> : <Volume2 className="h-3 w-3 text-emerald-400" />}
            </button>
            <span className="font-mono-tech rounded bg-slate-900/80 px-1.5 py-0.5 text-[11px] font-bold text-slate-200 ring-1 ring-slate-700/80">
              {clockStr}
            </span>
            <span
              data-testid="battery-percent"
              className={`font-mono-tech rounded px-1.5 py-0.5 text-[11px] font-bold ring-1 ${
                sim.displayPercent <= 1
                  ? 'bg-red-500/25 text-[#FF3B30] ring-red-500/60 animate-pulse-urgent'
                  : sim.displayPercent <= 2
                    ? 'bg-amber-500/20 text-amber-300 ring-amber-400/50'
                    : 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40'
              }`}
            >
              {sim.displayPercent}%
            </span>
          </div>

          <div className="flex items-center gap-1.5 text-[10px]">
            <span className="text-slate-400">焦躁</span>
            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-800/90 ring-1 ring-slate-700/70">
              <div
                className={`h-full transition-all duration-150 ${
                  sim.frustration >= 50
                    ? 'bg-[#FF3B30]'
                    : sim.frustration >= 25
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.min(100, Math.round(sim.frustration))}%` }}
              />
            </div>
            <span className="font-mono-tech w-5 text-right text-slate-300">
              {Math.round(sim.frustration)}
            </span>
          </div>
        </div>
      </div>

      {/* Owner Speech Bubble */}
      {sim.bubble && (
        <div
          data-testid="owner-bubble"
          className={`pointer-events-none absolute left-3.5 top-[23%] z-10 max-w-[82%] rounded-xl border px-2.5 py-1.5 text-[11px] font-medium leading-snug shadow-lg backdrop-blur-sm transition-all ${
            bubbleColors[sim.bubble.tone]
          }`}
        >
          {sim.bubble.text}
        </div>
      )}

      {/* Active Task Progress Bar */}
      {sim.task && !sim.task.completed && (
        <div
          data-testid="active-task-bar"
          className="pointer-events-none absolute inset-x-2.5 bottom-2 z-10 rounded-lg border border-slate-700/80 bg-[#080D1B]/90 px-2.5 py-1.5 backdrop-blur-sm"
        >
          <div className="flex items-center justify-between text-[10px]">
            <span className="truncate font-semibold text-slate-200">{sim.task.label}</span>
            <span className="font-mono-tech ml-2 shrink-0 text-slate-300">
              {sim.task.progress.toFixed(1)}s / {sim.task.target.toFixed(1)}s
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full transition-all duration-100 ${
                sim.task.blockedReason ? 'bg-[#FF3B30]' : 'bg-[#22C55E]'
              }`}
              style={{
                width: `${Math.min(100, (sim.task.progress / sim.task.target) * 100)}%`,
              }}
            />
          </div>
          {sim.task.blockedReason && (
            <div className="mt-1 truncate text-[10px] font-medium text-[#FF3B30]">
              ⚠ {sim.task.blockedReason}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
