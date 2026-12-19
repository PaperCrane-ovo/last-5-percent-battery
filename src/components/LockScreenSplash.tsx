import React, { useCallback, useRef, useState } from 'react';
import {
  BatteryWarning,
  ChevronsRight,
  CloudRain,
  MapPin,
  ShieldAlert,
  Sliders,
  Sparkles,
  Trash2,
  Wifi,
} from 'lucide-react';
import { audioSynth } from '../engine/audioSynth';

interface LockScreenSplashProps {
  onUnlock: () => void;
}

export const LockScreenSplash: React.FC<LockScreenSplashProps> = ({ onUnlock }) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [progress, setProgress] = useState(0); // 0..1
  const [isDragging, setIsDragging] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const dragOriginXRef = useRef<number>(0);
  const maxTravelRef = useRef<number>(1);

  const completeUnlock = useCallback(() => {
    if (unlocked) return;
    setUnlocked(true);
    setProgress(1);
    audioSynth.unlock();
    window.setTimeout(() => {
      onUnlock();
    }, 220);
  }, [onUnlock, unlocked]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (unlocked) return;
    const track = trackRef.current;
    if (!track) return;

    const rect = track.getBoundingClientRect();
    const thumbSize = 46;
    const padding = 4;
    const maxTravel = Math.max(1, rect.width - thumbSize - padding * 2);

    maxTravelRef.current = maxTravel;
    dragOriginXRef.current = e.clientX - progress * maxTravel;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || unlocked) return;
    const delta = e.clientX - dragOriginXRef.current;
    const ratio = Math.max(0, Math.min(1, delta / maxTravelRef.current));
    setProgress(ratio);

    if (ratio >= 0.84) {
      setIsDragging(false);
      completeUnlock();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (progress >= 0.78) {
      completeUnlock();
    } else {
      setProgress(0);
    }
  };

  return (
    <div
      data-testid="lock-screen"
      className={`relative flex h-full w-full flex-col justify-between overflow-hidden bg-gradient-to-b from-[#070B16] via-[#0B1020] to-[#050812] px-4 pt-3 pb-4 text-slate-100 transition-opacity duration-300 ${
        unlocked ? 'opacity-0 scale-[1.02]' : 'opacity-100'
      }`}
    >
      {/* Procedural ambient rain streaks */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-30"
        style={{
          backgroundImage:
            'repeating-linear-gradient(106deg, transparent 0px, transparent 18px, rgba(148,163,184,0.16) 18px, rgba(148,163,184,0.16) 19px)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-52 w-52 -translate-x-1/2 rounded-full bg-amber-400/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-14 left-1/2 h-44 w-64 -translate-x-1/2 rounded-full bg-red-600/15 blur-3xl"
      />

      {/* Top Status Bar: 23:40 · 5G · 5% */}
      <div className="relative z-10 flex items-center justify-between text-[11px] font-medium text-slate-300">
        <div className="flex items-center gap-1.5 font-mono-tech">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <span>23:40 · 5G</span>
        </div>
        <div className="flex items-center gap-2 font-mono-tech">
          <Wifi className="h-3.5 w-3.5 text-slate-500" />
          <div className="flex items-center gap-1 rounded bg-red-500/20 px-1.5 py-0.5 text-[#FF3B30] ring-1 ring-red-500/50 animate-pulse-urgent">
            <BatteryWarning className="h-3.5 w-3.5" />
            <span className="font-bold">5%</span>
          </div>
        </div>
      </div>

      {/* Compact Clock + Title + 2 Ambient Lock Notifications */}
      <div className="relative z-10 mt-0.5 flex flex-col items-center text-center">
        <div className="flex items-baseline gap-2.5">
          <span className="font-mono-tech text-4xl font-extralight tracking-tight text-white">
            23:40
          </span>
          <span className="text-xs font-bold tracking-wide text-amber-300">
            最后 5%：后台杀手
          </span>
        </div>

        <div className="mt-2 w-full space-y-1 text-left">
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-700/60 bg-[#0D1528]/75 px-2.5 py-1 text-[10px] leading-snug">
            <CloudRain className="h-3 w-3 shrink-0 text-sky-400" />
            <span className="shrink-0 font-semibold text-sky-300">天气预报</span>
            <span className="truncate text-slate-300">暴雨蓝色预警 11°C，建议减少外出。</span>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-slate-700/60 bg-[#0D1528]/75 px-2.5 py-1 text-[10px] leading-snug">
            <MapPin className="h-3 w-3 shrink-0 text-amber-400" />
            <span className="shrink-0 font-semibold text-amber-300">高德/地图</span>
            <span className="truncate text-slate-300">距家 4.2 公里，步行与换乘共需 28 分钟。</span>
          </div>
        </div>
      </div>

      {/* Center Critical Alert + Scannable 3-Step Mission Briefing */}
      <div className="relative z-10 my-1.5 w-full rounded-2xl border border-[#FF3B30]/80 bg-[#140A10]/94 p-3 shadow-[0_0_32px_rgba(255,59,48,0.22)] backdrop-blur-md">
        <div className="flex items-center justify-between border-b border-red-500/25 pb-1.5">
          <div className="flex items-center gap-1.5 text-[#FF3B30]">
            <ShieldAlert className="h-4 w-4 shrink-0 animate-pulse" />
            <span className="text-xs font-bold tracking-wide">
              ⚠️ 严重电量警告（剩余 5%）
            </span>
          </div>
          <span className="font-mono-tech rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">
            250.0 mAh
          </span>
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-slate-200">
          常规电源管理策略已失效，设备将在 <span className="font-semibold text-[#FF3B30]">9 分钟内</span> 关机。
          你将扮演手机底层守护进程 <span className="font-mono-tech font-bold text-emerald-400">[PowerDaemon]</span>，护送加班晚归的机主撑过暴雨回家。
        </p>

        {/* Clear 3-Step Gameplay Guide */}
        <div
          data-testid="startup-guide-card"
          className="mt-2.5 space-y-1.5 rounded-xl border border-slate-700/80 bg-[#070C18]/95 p-2.5"
        >
          <div className="font-mono-tech text-[10px] font-bold tracking-wider text-emerald-400 uppercase">
            接管后你需要做什么（3 步核心玩法）
          </div>

          <div className="flex items-start gap-2 text-[11px] leading-snug">
            <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-500/20 text-amber-300">
              <Sliders className="h-3 w-3" />
            </div>
            <div className="text-slate-300">
              <span className="font-semibold text-white">按需调硬件：</span>
              扫码/看图需<span className="text-amber-300">亮度≥60% + 4G</span>，暗巷遇坑开<span className="text-amber-300">手电</span>；用完立刻调暗并关闭 GPS/网络省电。
            </div>
          </div>

          <div className="flex items-start gap-2 text-[11px] leading-snug">
            <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-red-500/20 text-red-300">
              <Trash2 className="h-3 w-3" />
            </div>
            <div className="text-slate-300">
              <span className="font-semibold text-white">左滑杀后台：</span>
              机主用完不会关 App，需<span className="text-red-300">左滑卡片强杀</span>闲置与红框流氓；<span className="text-cyan-300">双进程流氓需长按 0.8s 冻结</span>。
            </div>
          </div>

          <div className="flex items-start gap-2 text-[11px] leading-snug">
            <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-500/20 text-emerald-300">
              <Sparkles className="h-3 w-3" />
            </div>
            <div className="text-slate-300">
              <span className="font-semibold text-white">守住最后 1%：</span>
              别在机主刚需时误杀/断电（焦躁夺权扣 <span className="font-mono-tech text-red-300">-8 mAh</span>），撑到 <span className="font-mono-tech text-emerald-300">00:04</span> 做出终局抉择！
            </div>
          </div>
        </div>

        <div className="mt-2 font-mono-tech text-[9.5px] leading-snug text-slate-400">
          注：接管后你将无法与机主沟通，仅可通过硬件降频与进程查杀维持生命体征。
        </div>
      </div>

      {/* Unmistakable Slide-to-Takeover Control */}
      <div className="relative z-10 w-full">
        <div className="mb-1 flex items-center justify-between px-1 font-mono-tech text-[10px] text-amber-300/90">
          <span>👇 按住红色按钮向右拖到底即可开始</span>
          <span className="text-slate-500">同步开启音效</span>
        </div>
        <div
          ref={trackRef}
          data-testid="unlock-slider-track"
          className="relative flex h-[54px] w-full select-none items-center rounded-full border border-red-500/65 bg-[#0D1324]/95 p-1 shadow-[inset_0_2px_10px_rgba(0,0,0,0.75)]"
        >
          <div
            className="pointer-events-none absolute inset-y-1 left-1 rounded-full bg-gradient-to-r from-red-600/45 via-amber-500/35 to-emerald-500/45 transition-[width] duration-75"
            style={{
              width: `calc(${Math.max(14, progress * 100)}% - 4px)`,
            }}
          />

          <div
            className="pointer-events-none absolute inset-0 flex items-center justify-center pl-8 font-mono-tech text-xs font-semibold tracking-wider text-slate-100 transition-opacity"
            style={{ opacity: Math.max(0.15, 1 - progress * 1.4) }}
          >
            <span>&gt;&gt;&gt; 右滑强制接管内核 &gt;&gt;&gt;</span>
          </div>

          <div
            role="slider"
            tabIndex={0}
            aria-label="右滑强制接管内核"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            data-testid="unlock-slider-thumb"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
                e.preventDefault();
                completeUnlock();
              }
            }}
            className={`relative z-10 flex h-[46px] w-[46px] cursor-grab touch-none items-center justify-center rounded-full border border-red-300/70 bg-gradient-to-br from-[#FF3B30] to-red-700 text-white shadow-[0_0_22px_rgba(255,59,48,0.75)] active:cursor-grabbing ${
              isDragging ? 'scale-105' : 'transition-transform duration-200 animate-pulse'
            }`}
            style={{
              transform: `translateX(${progress * maxTravelRef.current}px)`,
            }}
          >
            <ChevronsRight className="h-5 w-5" />
          </div>
        </div>
      </div>
    </div>
  );
};
