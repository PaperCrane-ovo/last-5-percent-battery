import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Car,
  ChevronLeft,
  CloudUpload,
  Compass,
  Download,
  Flashlight,
  Headphones,
  MapPin,
  MessageSquare,
  Navigation,
  PlaySquare,
  QrCode,
  Radio,
  ShieldAlert,
  ShoppingBag,
  Snowflake,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import { audioSynth } from '../engine/audioSynth';
import {
  computeBrightnessDrain,
  computeFlashlightDrain,
  computeGpsDrain,
  isHighSpeedNet,
  NETWORK_DRAIN,
} from '../engine/batterySim';
import { FREEZE_HOLD_DURATION_SEC } from '../engine/rogueSpawner';
import type { NetworkMode, ProcessItem, ProcessType, SimState } from '../engine/types';

interface PowerConsoleProps {
  sim: SimState;
  onBrightnessChange: (val: number) => void;
  onNetworkChange: (mode: NetworkMode) => void;
  onGpsToggle: (next: boolean) => void;
  onFlashlightToggle: (next: boolean) => void;
  onKillProcess: (id: string) => void;
  onFreezeProcess: (id: string) => void;
}

const NETWORK_MODES: NetworkMode[] = ['5G', '4G', '2G', 'OFF'];

function getProcessIcon(type: ProcessType) {
  switch (type) {
    case 'transit_code':
      return <QrCode className="h-4 w-4" />;
    case 'maps':
      return <Navigation className="h-4 w-4" />;
    case 'ride_hail':
    case 'final_ride':
      return <Car className="h-4 w-4" />;
    case 'music':
      return <Headphones className="h-4 w-4" />;
    case 'wechat':
    case 'final_mom':
      return <MessageSquare className="h-4 w-4" />;
    case 'os_updater':
      return <Download className="h-4 w-4" />;
    case 'ecommerce_popup':
      return <ShoppingBag className="h-4 w-4" />;
    case 'slash_price':
      return <Snowflake className="h-4 w-4" />;
    case 'cloud_backup':
      return <CloudUpload className="h-4 w-4" />;
    case 'short_video':
      return <PlaySquare className="h-4 w-4" />;
    default:
      return <ShieldAlert className="h-4 w-4" />;
  }
}

/**
 * Computes contextual live guidance & spotlight flags so first-time players always know
 * what to adjust right now without cluttering the screen.
 */
function computeContextualHints(sim: SimState) {
  const activeTask = sim.task && !sim.task.completed ? sim.task : null;
  const hasTransit = sim.processes.some((p) => p.type === 'transit_code');
  const hasMaps = sim.processes.some((p) => p.type === 'maps');
  const hasRide = sim.processes.some((p) => p.type === 'ride_hail');
  const hasVisibleRogue = sim.processes.some((p) => p.isRogue && !p.stealthBottom);
  const hasFreezeRogue = sim.processes.some((p) => p.requiresFreeze);

  let needBrightnessUp = false;
  let needBrightnessDown = false;
  let need4G = false;
  let need2G = false;
  let needGpsOn = false;
  let needGpsOff = false;
  let needFlashOn = false;
  let needFlashOff = false;
  let guideBanner: { text: string; tone: 'guide' | 'urgent' | 'success' } | null = null;

  if (sim.act === 1) {
    if (!sim.actFlags.act1_gate_passed) {
      if (sim.hardware.brightness < 60) needBrightnessUp = true;
      if (!isHighSpeedNet(sim.hardware.network)) need4G = true;
      guideBanner = {
        text:
          needBrightnessUp || need4G
            ? '指引 1/3：刷码受阻！请拉高亮度 ≥ 60% 并开启 4G 过闸'
            : '指引 1/3：正走向地铁闸机，保持亮度 ≥ 60% + 4G 等待刷码通过（勿杀绿色刚需）',
        tone: needBrightnessUp || need4G ? 'urgent' : 'guide',
      };
    } else {
      const doneTransit = !hasTransit;
      const doneDim = sim.hardware.brightness <= 35;
      const doneGps = !sim.hardware.gps;
      if (!doneDim) needBrightnessDown = true;
      if (!doneGps) needGpsOff = true;

      if (!doneTransit || !doneDim || !doneGps) {
        const todo: string[] = [];
        if (!doneTransit) todo.push('左滑强杀【地铁乘车码】');
        if (!doneDim) todo.push('亮度拉低 ≤35%');
        if (!doneGps) todo.push('关闭【GPS】');
        guideBanner = {
          text: `指引 2/3 已过闸！快省电：${todo.join(' · ')}`,
          tone: 'guide',
        };
      } else {
        guideBanner = {
          text: '指引 3/3 控电达标！后续按需开硬件、遇红框流氓速杀，撑到 00:04',
          tone: 'success',
        };
      }
    }
  } else if (sim.act === 2) {
    if (sim.hardware.gps) needGpsOff = true;
  } else if (sim.act === 3) {
    if (activeTask?.id === 'act3_puddle_1' || activeTask?.id === 'act3_puddle_2') {
      if (!sim.hardware.flashlight) needFlashOn = true;
    } else if (activeTask?.id === 'act3_fork') {
      if (sim.hardware.brightness < 60) needBrightnessUp = true;
      if (!isHighSpeedNet(sim.hardware.network)) need4G = true;
      if (!sim.hardware.gps) needGpsOn = true;
      if (sim.hardware.flashlight) needFlashOff = true;
    } else {
      if (sim.hardware.flashlight) needFlashOff = true;
      if (sim.actFlags.act3_fork_done && sim.hardware.gps) needGpsOff = true;
      if (sim.actFlags.act3_fork_done && hasMaps && sim.hardware.brightness > 45) {
        needBrightnessDown = true;
      }
    }
  } else if (sim.act === 4) {
    if (activeTask?.id === 'act4_ride_match') {
      if (!isHighSpeedNet(sim.hardware.network)) need4G = true;
      if (!sim.hardware.gps) needGpsOn = true;
    } else if (sim.actFlags.act4_ride_matched) {
      if (sim.hardware.gps) needGpsOff = true;
      if (sim.hardware.flashlight) needFlashOff = true;
    }
  } else if (sim.act === 5 && sim.act5Mode === 'dual_window') {
    if (sim.hardware.brightness > 15) needBrightnessDown = true;
    if (sim.hardware.network !== '2G') need2G = true;
    if (sim.hardware.gps) needGpsOff = true;
    if (sim.hardware.flashlight) needFlashOff = true;
  }

  // E-commerce brightness hijack reminder in any act
  if (sim.processes.some((p) => p.type === 'ecommerce_popup')) {
    needBrightnessDown = true;
  }

  return {
    needBrightnessUp,
    needBrightnessDown,
    need4G,
    need2G,
    needGpsOn,
    needGpsOff,
    needFlashOn,
    needFlashOff,
    guideBanner,
    hasVisibleRogue,
    hasFreezeRogue,
    shouldHighlightKillCard: (proc: ProcessItem) =>
      proc.isRogue ||
      (proc.type === 'wechat' && proc.badge === '老板消息!') ||
      (!proc.isCritical &&
        ((proc.type === 'transit_code' && sim.actFlags.act1_gate_passed) ||
          (proc.type === 'maps' && sim.actFlags.act3_fork_done) ||
          (proc.type === 'ride_hail' && sim.actFlags.act4_ride_matched && hasRide))),
  };
}

interface ProcessCardProps {
  proc: ProcessItem;
  highlightAction: boolean;
  onKill: (id: string) => void;
  onFreeze: (id: string) => void;
}

const SwipeProcessCard: React.FC<ProcessCardProps> = ({
  proc,
  highlightAction,
  onKill,
  onFreeze,
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const [freezeProgress, setFreezeProgress] = useState(0); // 0..1
  const [dismissed, setDismissed] = useState(false);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const offsetXRef = useRef(0);
  const gestureLockRef = useRef<'none' | 'horizontal' | 'vertical' | 'freezing'>('none');
  const activePointerIdRef = useRef<number | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const holdRafRef = useRef<number | null>(null);
  const chargeStartedRef = useRef(false);

  const KILL_THRESHOLD = 64;
  const MAX_SWIPE = 112;
  const FREEZE_MS = FREEZE_HOLD_DURATION_SEC * 1000;

  const cancelFreezeHold = (completed = false) => {
    if (holdRafRef.current !== null) {
      window.cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    holdStartRef.current = null;
    if (chargeStartedRef.current) {
      chargeStartedRef.current = false;
      audioSynth.stopFreezeCharge(completed);
    }
    if (!completed) {
      setFreezeProgress(0);
    }
  };

  useEffect(() => {
    return () => {
      if (holdRafRef.current !== null) {
        window.cancelAnimationFrame(holdRafRef.current);
      }
      if (chargeStartedRef.current) {
        audioSynth.stopFreezeCharge(false);
      }
    };
  }, []);

  const triggerKill = () => {
    if (dismissed) return;
    cancelFreezeHold(false);
    setDismissed(true);
    offsetXRef.current = -220;
    setOffsetX(-220);
    audioSynth.playProcessKill();
    window.setTimeout(() => {
      onKill(proc.id);
    }, 130);
  };

  const triggerFreeze = () => {
    if (dismissed) return;
    cancelFreezeHold(true);
    setFreezeProgress(1);
    setDismissed(true);
    window.setTimeout(() => {
      onFreeze(proc.id);
    }, 150);
  };

  const startFreezeTimer = () => {
    if (!proc.requiresFreeze || dismissed) return;
    holdStartRef.current = performance.now();

    const tickHold = (now: number) => {
      if (holdStartRef.current === null || dismissed) return;
      const elapsed = Math.max(0, now - holdStartRef.current);

      if (elapsed >= 70 && !chargeStartedRef.current) {
        chargeStartedRef.current = true;
        gestureLockRef.current = 'freezing';
        audioSynth.startFreezeCharge();
      }

      const ratio = Math.min(1, elapsed / FREEZE_MS);
      setFreezeProgress(ratio);
      if (chargeStartedRef.current) {
        audioSynth.updateFreezeCharge(ratio);
      }

      if (elapsed >= FREEZE_MS) {
        triggerFreeze();
        return;
      }

      holdRafRef.current = window.requestAnimationFrame(tickHold);
    };

    holdRafRef.current = window.requestAnimationFrame(tickHold);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dismissed || e.button > 0) return;
    activePointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    offsetXRef.current = 0;
    gestureLockRef.current = 'none';
    setIsSwiping(true);

    if (proc.requiresFreeze) {
      startFreezeTimer();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSwiping || activePointerIdRef.current !== e.pointerId || dismissed) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      if (holdRafRef.current !== null || chargeStartedRef.current) {
        cancelFreezeHold(false);
        if (gestureLockRef.current === 'freezing') {
          gestureLockRef.current = 'none';
        }
      }
    }

    if (gestureLockRef.current === 'none') {
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
        if (Math.abs(dx) >= Math.abs(dy) * 1.1) {
          gestureLockRef.current = 'horizontal';
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        } else {
          gestureLockRef.current = 'vertical';
          setIsSwiping(false);
          offsetXRef.current = 0;
          setOffsetX(0);
          return;
        }
      } else {
        return;
      }
    }

    if (gestureLockRef.current === 'horizontal') {
      const clamped = Math.max(-MAX_SWIPE, Math.min(0, dx));
      offsetXRef.current = clamped;
      setOffsetX(clamped);
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    setIsSwiping(false);

    if (!dismissed) {
      cancelFreezeHold(false);
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (gestureLockRef.current === 'horizontal' && Math.abs(offsetXRef.current) >= KILL_THRESHOLD) {
      triggerKill();
    } else {
      offsetXRef.current = 0;
      setOffsetX(0);
    }
    gestureLockRef.current = 'none';
  };

  const swipeRatio = Math.min(1, Math.abs(offsetX) / KILL_THRESHOLD);
  const readyToKill = Math.abs(offsetX) >= KILL_THRESHOLD;
  const isBossMsg = proc.type === 'wechat' && proc.badge === '老板消息!';

  const borderClass = proc.isRogue
    ? proc.stealthBottom
      ? 'border-red-900/80 bg-[#150C14]'
      : proc.requiresFreeze
        ? 'border-[#FF3B30] bg-[#1E0A16] shadow-[0_0_16px_rgba(255,59,48,0.34)]'
        : 'border-[#FF3B30] bg-[#1E0C12] shadow-[0_0_16px_rgba(255,59,48,0.28)]'
    : isBossMsg
      ? 'border-amber-400 bg-[#22160A] shadow-[0_0_16px_rgba(245,196,105,0.32)]'
      : proc.isCritical
        ? 'border-emerald-500/60 bg-[#0E1A1E]'
        : highlightAction
          ? 'border-amber-400 bg-[#1E190C] ring-1 ring-amber-400/50'
          : proc.kind === 'regular'
            ? 'border-amber-400/55 bg-[#19160E]'
            : 'border-slate-700/80 bg-[#101829]';

  return (
    <div
      data-testid={`process-card-${proc.type}`}
      className={`relative overflow-hidden rounded-xl transition-all duration-150 ${
        dismissed ? 'max-h-0 opacity-0 my-0' : 'max-h-24 opacity-100'
      }`}
    >
      {/* Underlying Kill Action Reveal Strip */}
      <div
        className={`absolute inset-0 flex items-center justify-end rounded-xl px-4 transition-colors ${
          readyToKill ? 'bg-[#FF3B30]' : 'bg-red-950/90'
        }`}
      >
        <div
          className="flex items-center gap-1.5 font-mono-tech text-xs font-bold text-white"
          style={{ opacity: Math.max(0.25, swipeRatio) }}
        >
          <Trash2 className="h-4 w-4" />
          <span>
            {proc.requiresFreeze
              ? '警告：左滑会复活!'
              : readyToKill
                ? '松手强杀 KILL -9'
                : '继续左滑强杀'}
          </span>
        </div>
      </div>

      {/* Foreground Draggable / Long-Press Card */}
      <div
        role="listitem"
        tabIndex={0}
        aria-label={
          proc.requiresFreeze
            ? `${proc.name}，功耗 ${proc.drainRate.toFixed(1)} mA/s，长按0.8秒深度冻结`
            : `${proc.name}，功耗 ${proc.drainRate.toFixed(1)} mA/s，左滑强杀`
        }
        data-testid={`process-swipe-${proc.type}`}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onKeyDown={(e) => {
          if (proc.requiresFreeze && (e.key === 'f' || e.key === 'F' || e.key === 'Enter')) {
            e.preventDefault();
            triggerFreeze();
          } else if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            triggerKill();
          }
        }}
        className={`relative z-10 flex cursor-grab select-none items-center justify-between gap-2.5 overflow-hidden rounded-xl border px-3 py-2 active:cursor-grabbing ${borderClass} ${
          isSwiping && gestureLockRef.current === 'horizontal'
            ? ''
            : 'transition-transform duration-200 ease-out'
        }`}
        style={{
          transform: `translateX(${offsetX}px)`,
          touchAction: proc.requiresFreeze ? 'none' : 'pan-y',
        }}
      >
        {proc.requiresFreeze && freezeProgress > 0 && (
          <div
            data-testid="process-freeze-progress"
            className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-cyan-500/45 via-sky-400/50 to-emerald-400/55"
            style={{ width: `${Math.round(freezeProgress * 100)}%` }}
          />
        )}

        <div className="relative z-10 flex min-w-0 items-center gap-2.5">
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
              proc.requiresFreeze
                ? 'bg-cyan-500/20 text-cyan-300 animate-pulse'
                : proc.isRogue
                  ? 'bg-red-500/20 text-[#FF3B30] animate-pulse'
                  : isBossMsg
                    ? 'bg-amber-500/25 text-amber-300 animate-pulse'
                    : proc.isCritical
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : proc.kind === 'regular'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-800 text-slate-300'
            }`}
          >
            {getProcessIcon(proc.type)}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-slate-100">
                {proc.name}
              </span>
              {proc.isCritical && (
                <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono-tech text-[9px] font-bold text-emerald-300">
                  刚需·勿杀
                </span>
              )}
              {isBossMsg && (
                <span className="shrink-0 rounded bg-amber-400/25 px-1.5 py-0.5 font-mono-tech text-[9px] font-bold text-amber-200 animate-pulse">
                  2秒内左滑强杀!
                </span>
              )}
              {!proc.isCritical && !proc.isRogue && !isBossMsg && proc.kind === 'regular' && (
                <span className="shrink-0 rounded bg-amber-500/25 px-1.5 py-0.5 font-mono-tech text-[9px] font-bold text-amber-200 animate-pulse">
                  ← 左滑强杀
                </span>
              )}
              {proc.isRogue && proc.requiresFreeze && (
                <span className="shrink-0 rounded bg-cyan-500/25 px-1.5 py-0.5 font-mono-tech text-[9px] font-bold text-cyan-200 ring-1 ring-cyan-400/50">
                  {freezeProgress > 0.05
                    ? `冻结中 ${Math.round(freezeProgress * 100)}%`
                    : '长按0.8s冻结'}
                </span>
              )}
              {proc.isRogue && !proc.requiresFreeze && !proc.stealthBottom && (
                <span className="shrink-0 rounded bg-red-500/25 px-1.5 py-0.5 font-mono-tech text-[9px] font-bold text-red-300 animate-pulse-urgent">
                  ← 左滑速杀
                </span>
              )}
              {proc.isRogue && proc.stealthBottom && (
                <span className="shrink-0 rounded bg-red-950/80 px-1.5 py-0.5 font-mono-tech text-[9px] font-semibold text-red-300/90">
                  ← 静默偷电
                </span>
              )}
            </div>
            <div className="truncate text-[10px] text-slate-400">
              {proc.requiresFreeze && freezeProgress > 0.05
                ? '按住别松手…正在冻结双进程守护链'
                : proc.subtitle}
            </div>
          </div>
        </div>

        <div className="relative z-10 flex shrink-0 items-center gap-1.5">
          <div className="text-right font-mono-tech">
            <div
              className={`text-xs font-bold ${
                proc.isRogue
                  ? 'text-[#FF3B30]'
                  : proc.drainRate >= 1.0
                    ? 'text-amber-300'
                    : 'text-slate-300'
              }`}
            >
              -{proc.drainRate.toFixed(1)}
            </div>
            <div className="text-[9px] text-slate-500">mA/s</div>
          </div>
          {proc.requiresFreeze ? (
            <Snowflake className="h-3.5 w-3.5 text-cyan-400 animate-pulse" />
          ) : (
            <ChevronLeft
              className={`h-3.5 w-3.5 ${
                highlightAction ? 'text-amber-400 animate-pulse' : 'text-slate-600'
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export const PowerConsole: React.FC<PowerConsoleProps> = ({
  sim,
  onBrightnessChange,
  onNetworkChange,
  onGpsToggle,
  onFlashlightToggle,
  onKillProcess,
  onFreezeProcess,
}) => {
  const hints = computeContextualHints(sim);

  const chartWidth = 220;
  const chartHeight = 40;
  const maxScale = Math.max(9.5, ...sim.drainHistory, sim.currentDrainMa + 1);
  const points = sim.drainHistory
    .map((val, idx) => {
      const x = (idx / Math.max(1, sim.drainHistory.length - 1)) * chartWidth;
      const y = chartHeight - Math.min(1, val / maxScale) * (chartHeight - 6) - 3;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const hasStealthRogue = sim.processes.some((p) => p.isRogue && p.stealthBottom);

  const drainTone =
    sim.currentDrainMa >= 5.0 || sim.simTime < sim.coldStartFlashUntil || hints.hasVisibleRogue
      ? '#FF3B30'
      : sim.currentDrainMa >= 2.8
        ? '#F5C469'
        : '#22C55E';

  const brightnessDrain = computeBrightnessDrain(sim.hardware.brightness);
  const gpsDrain = computeGpsDrain(sim.hardware.gps, sim.inTunnel);
  const flashDrain = computeFlashlightDrain(sim.hardware.flashlight);

  const sortedProcesses = [...sim.processes].sort((a, b) => {
    const rank = (p: ProcessItem) => {
      if (p.isRogue && !p.stealthBottom) return 0;
      if (p.type === 'wechat' && p.badge === '老板消息!') return 1;
      if (p.isCritical) return 2;
      if (p.stealthBottom) return 5;
      if (p.kind === 'regular') return 3;
      return 4;
    };
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return b.drainRate - a.drainRate;
  });

  const alertStyles: Record<string, string> = {
    info: 'border-slate-700/80 bg-slate-900/90 text-slate-300',
    warn: 'border-amber-500/55 bg-amber-950/45 text-amber-200',
    danger: 'border-[#FF3B30]/80 bg-red-950/65 text-red-200',
    success: 'border-emerald-500/55 bg-emerald-950/45 text-emerald-200',
  };

  // Prioritize Act 1 onboarding guide in the status ticker when no urgent danger alert is active
  const showGuideInTicker =
    hints.guideBanner !== null && (!sim.systemAlert || sim.systemAlert.level === 'info');

  return (
    <div
      data-testid="power-console"
      className="flex h-full w-full flex-col overflow-hidden bg-[#070B16] px-3 pt-2 pb-2 text-slate-100"
    >
      {/* 1. ECG Power Telemetry Strip */}
      <div
        className={`shrink-0 rounded-xl border bg-[#0B1122] px-2.5 py-1.5 transition-colors ${
          hints.hasVisibleRogue ? 'border-[#FF3B30]/80' : 'border-slate-800/90'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="shrink-0">
            <div className="flex items-center gap-1 text-[10px] font-medium text-slate-400">
              <Activity className="h-3 w-3" style={{ color: drainTone }} />
              <span className="font-mono-tech uppercase tracking-wider">实时功耗</span>
            </div>
            <div className="mt-0.5 flex items-baseline gap-1 font-mono-tech">
              <span
                data-testid="current-drain"
                className="text-xl font-bold leading-none tracking-tight"
                style={{ color: drainTone }}
              >
                {sim.currentDrainMa.toFixed(1)}
              </span>
              <span className="text-[10px] text-slate-400">mA/s</span>
            </div>
            <div className="mt-0.5 font-mono-tech text-[10px] text-slate-500">
              余量 <span className="text-slate-300">{sim.mah.toFixed(1)}</span> / 250 mAh
            </div>
          </div>

          <div className="relative h-[42px] min-w-0 flex-1 overflow-hidden rounded-lg border border-slate-800/80 bg-[#060913] px-1">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              preserveAspectRatio="none"
              className="h-full w-full"
              aria-label="实时功耗心电图"
            >
              <line
                x1="0"
                y1={chartHeight * 0.33}
                x2={chartWidth}
                y2={chartHeight * 0.33}
                stroke="rgba(148,163,184,0.1)"
                strokeWidth="1"
              />
              <line
                x1="0"
                y1={chartHeight * 0.66}
                x2={chartWidth}
                y2={chartHeight * 0.66}
                stroke="rgba(148,163,184,0.1)"
                strokeWidth="1"
              />
              <polyline
                fill="none"
                stroke={drainTone}
                strokeOpacity="0.28"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={points}
              />
              <polyline
                fill="none"
                stroke={drainTone}
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={points}
              />
            </svg>
            <div className="pointer-events-none absolute right-1.5 top-0.5 font-mono-tech text-[9px] text-slate-500">
              10Hz ECG
            </div>
          </div>
        </div>
      </div>

      {/* 2. System Alert / Live Act 1 Onboarding Directive Ticker */}
      <div
        data-testid="system-alert"
        className={`mt-1.5 flex min-h-[28px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10.5px] font-medium leading-tight transition-colors ${
          showGuideInTicker && hints.guideBanner
            ? hints.guideBanner.tone === 'urgent'
              ? 'border-[#FF3B30]/80 bg-red-950/65 text-red-200'
              : hints.guideBanner.tone === 'success'
                ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-200'
                : 'border-amber-400/70 bg-amber-950/45 text-amber-200'
            : sim.systemAlert
              ? alertStyles[sim.systemAlert.level]
              : 'border-slate-800/70 bg-[#0A1020] text-slate-400'
        }`}
      >
        {showGuideInTicker ? (
          <Compass className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Zap className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="truncate">
          {showGuideInTicker && hints.guideBanner
            ? hints.guideBanner.text
            : sim.systemAlert
              ? sim.systemAlert.text
              : 'PowerDaemon 运行中 · 按需开关硬件，左滑清理闲置进程'}
        </span>
      </div>

      {/* 3. Hardware Control Deck with Live Contextual Spotlights */}
      <div
        className={`mt-1.5 shrink-0 space-y-2 rounded-xl border bg-[#0B1122] px-2.5 py-2 transition-colors ${
          hints.needBrightnessUp
            ? 'border-[#FF3B30]/75'
            : hints.needBrightnessDown
              ? 'border-amber-400/75'
              : 'border-slate-800/90'
        }`}
      >
        <div>
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-1.5 font-medium text-slate-200">
              <Sun className="h-3.5 w-3.5 text-[#F5C469]" />
              <span>屏幕亮度</span>
              <span
                data-testid="brightness-value"
                className={`font-mono-tech font-bold ${
                  sim.hardware.brightness >= 60 ? 'text-[#F5C469]' : 'text-emerald-400'
                }`}
              >
                {sim.hardware.brightness}%
              </span>
              {hints.needBrightnessUp && (
                <span className="rounded bg-red-500/25 px-1 py-0.5 font-mono-tech text-[9px] font-bold text-red-200 animate-pulse">
                  拉高≥60%→
                </span>
              )}
              {hints.needBrightnessDown && !hints.needBrightnessUp && (
                <span className="rounded bg-amber-500/25 px-1 py-0.5 font-mono-tech text-[9px] font-bold text-amber-200 animate-pulse">
                  ←拉暗省电
                </span>
              )}
            </div>
            <div className="font-mono-tech text-[10px] text-slate-400">
              <span className="mr-1.5 text-slate-500">扫码线60%</span>
              <span className="text-amber-300">-{brightnessDrain.toFixed(2)}</span>
            </div>
          </div>

          <div className="relative flex h-5 items-center">
            <div className="pointer-events-none absolute inset-x-0 h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-[#F5C469] to-amber-300"
                style={{ width: `${((sim.hardware.brightness - 10) / 90) * 100}%` }}
              />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute h-3.5 w-0.5 bg-amber-300/75"
              style={{ left: `${((60 - 10) / 90) * 100}%` }}
            />
            <input
              type="range"
              min={10}
              max={100}
              step={1}
              value={sim.hardware.brightness}
              aria-label="屏幕亮度滑条"
              data-testid="brightness-slider"
              onChange={(e) => onBrightnessChange(Number(e.target.value))}
              className="power-slider relative z-10 w-full"
            />
          </div>
        </div>

        <div className="flex items-stretch gap-2">
          {/* Mobile Baseband */}
          <div className="flex min-w-0 flex-1 flex-col justify-between">
            <div className="mb-1 flex items-center justify-between text-[10px] text-slate-400">
              <span className="flex items-center gap-1">
                <Radio className="h-3 w-3 text-sky-400" />
                移动基带
                {hints.need4G && (
                  <span className="rounded bg-sky-500/25 px-1 text-[9px] font-bold text-sky-200 animate-pulse">
                    切4G
                  </span>
                )}
                {hints.need2G && (
                  <span className="rounded bg-emerald-500/25 px-1 text-[9px] font-bold text-emerald-200 animate-pulse">
                    切2G
                  </span>
                )}
              </span>
              <span className="font-mono-tech text-slate-300">
                -{NETWORK_DRAIN[sim.hardware.network].toFixed(1)}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#060913] p-0.5 ring-1 ring-slate-800">
              {NETWORK_MODES.map((mode) => {
                const active = sim.hardware.network === mode;
                const spotlight =
                  (mode === '4G' && hints.need4G) || (mode === '2G' && hints.need2G);
                return (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`net-btn-${mode}`}
                    onClick={() => {
                      audioSynth.playToggleClick();
                      onNetworkChange(mode);
                    }}
                    className={`rounded-md py-1.5 font-mono-tech text-[10px] font-bold transition-colors ${
                      active
                        ? mode === '5G'
                          ? 'bg-red-500/25 text-red-300 ring-1 ring-red-400/60'
                          : mode === '4G'
                            ? 'bg-sky-500/25 text-sky-300 ring-1 ring-sky-400/60'
                            : mode === '2G'
                              ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50'
                              : 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50'
                        : spotlight
                          ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400 animate-pulse'
                          : 'text-slate-500 hover:bg-slate-800/70 hover:text-slate-300'
                    }`}
                  >
                    {mode}
                  </button>
                );
              })}
            </div>
          </div>

          {/* GPS Toggle */}
          <button
            type="button"
            data-testid="gps-toggle"
            onClick={() => {
              audioSynth.playToggleClick();
              onGpsToggle(!sim.hardware.gps);
            }}
            className={`flex w-[74px] shrink-0 flex-col items-center justify-center rounded-lg border px-1.5 py-1 transition-all ${
              hints.needGpsOn
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/60 animate-pulse'
                : hints.needGpsOff
                  ? 'border-[#FF3B30] bg-red-500/20 text-red-200 animate-pulse'
                  : sim.hardware.gps
                    ? 'border-amber-400/70 bg-amber-500/15 text-amber-200'
                    : 'border-slate-800 bg-[#060913] text-slate-500 hover:border-slate-700 hover:text-slate-300'
            }`}
          >
            <div className="flex items-center gap-1 text-[11px] font-bold">
              <MapPin className="h-3.5 w-3.5" />
              <span>GPS</span>
            </div>
            <span className="font-mono-tech mt-0.5 text-[9px]">
              {hints.needGpsOn
                ? '点我开启!'
                : hints.needGpsOff
                  ? `快关-${gpsDrain.toFixed(1)}`
                  : sim.hardware.gps
                    ? `-${gpsDrain.toFixed(1)} mA`
                    : 'OFF'}
            </span>
          </button>

          {/* Flashlight Toggle */}
          <button
            type="button"
            data-testid="flashlight-toggle"
            onClick={() => {
              audioSynth.playToggleClick();
              onFlashlightToggle(!sim.hardware.flashlight);
            }}
            className={`flex w-[74px] shrink-0 flex-col items-center justify-center rounded-lg border px-1.5 py-1 transition-all ${
              hints.needFlashOn
                ? 'border-amber-300 bg-amber-400/25 text-amber-100 ring-1 ring-amber-300 animate-pulse'
                : hints.needFlashOff
                  ? 'border-[#FF3B30] bg-red-500/20 text-red-200 animate-pulse'
                  : sim.hardware.flashlight
                    ? 'border-amber-300 bg-amber-400/20 text-amber-100 shadow-[0_0_12px_rgba(245,196,105,0.3)]'
                    : 'border-slate-800 bg-[#060913] text-slate-500 hover:border-slate-700 hover:text-slate-300'
            }`}
          >
            <div className="flex items-center gap-1 text-[11px] font-bold">
              <Flashlight className="h-3.5 w-3.5" />
              <span>手电</span>
            </div>
            <span className="font-mono-tech mt-0.5 text-[9px]">
              {hints.needFlashOn
                ? '快开避坑!'
                : hints.needFlashOff
                  ? '快关-2.5'
                  : sim.hardware.flashlight
                    ? `-${flashDrain.toFixed(1)} mA`
                    : 'OFF'}
            </span>
          </button>
        </div>
      </div>

      {/* 4. Active Processes List */}
      <div className="mt-1.5 flex min-h-0 flex-1 flex-col">
        {sim.act === 5 && sim.act5Mode === 'dual_window' && (
          <div
            data-testid="act5-dual-checklist"
            className="mb-1.5 flex shrink-0 flex-wrap items-center justify-between gap-1 rounded-lg border border-emerald-500/50 bg-emerald-950/35 px-2 py-1 font-mono-tech text-[10px]"
          >
            <span className={sim.hardware.brightness <= 15 ? 'text-emerald-300' : 'text-[#FF3B30]'}>
              {sim.hardware.brightness <= 15 ? '✓' : '✗'} 亮度≤15%
            </span>
            <span className={sim.hardware.network === '2G' ? 'text-emerald-300' : 'text-[#FF3B30]'}>
              {sim.hardware.network === '2G' ? '✓' : '✗'} 2G基带
            </span>
            <span className={!sim.processes.some((p) => p.isRogue) ? 'text-emerald-300' : 'text-[#FF3B30]'}>
              {!sim.processes.some((p) => p.isRogue) ? '✓' : '✗'} 清流氓
            </span>
            <span className="font-bold text-amber-300">
              窗口 {sim.act5WindowLeft.toFixed(1)}s
            </span>
          </div>
        )}

        <div className="mb-1 flex shrink-0 items-center justify-between px-0.5 text-[10px]">
          <span className="font-mono-tech font-semibold tracking-wider text-slate-400 uppercase">
            活跃后台进程 ({sortedProcesses.length})
          </span>
          {hasStealthRogue ? (
            <span className="font-mono-tech text-amber-400 animate-pulse">
              ↓ 列表底部存在静默耗电
            </span>
          ) : (
            <span className="text-slate-500">← 按住左滑强杀 · 双进程长按0.8s冻结</span>
          )}
        </div>

        <div
          role="list"
          data-testid="process-list"
          className="console-scroll min-h-0 flex-1 space-y-1.5 overflow-y-auto overflow-x-hidden pr-0.5"
        >
          {sortedProcesses.length === 0 ? (
            <div className="flex h-20 items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#090F1E] font-mono-tech text-xs text-emerald-400/80">
              后台已清空 · 0.0 mA/s 进程功耗
            </div>
          ) : (
            sortedProcesses.map((proc) => (
              <SwipeProcessCard
                key={proc.id}
                proc={proc}
                highlightAction={hints.shouldHighlightKillCard(proc)}
                onKill={onKillProcess}
                onFreeze={onFreezeProcess}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
};
