import React from 'react';
import { AlertOctagon, Car, PhoneIncoming, ShieldAlert, Skull, Sparkles } from 'lucide-react';
import { audioSynth } from '../engine/audioSynth';
import { ACT5_MIRACLE_THRESHOLD_MAH } from '../engine/batterySim';
import type { SimState } from '../engine/types';

interface FinalChoiceModalProps {
  sim: SimState;
  onStartDualWindow: () => void;
  onSacrifice: (target: 'final_mom' | 'final_ride') => void;
}

export const FinalChoiceModal: React.FC<FinalChoiceModalProps> = ({
  sim,
  onStartDualWindow,
  onSacrifice,
}) => {
  const isDualUnlocked = sim.act5Mode === 'dual_intro';
  const entryMah = sim.act5EntryMah ?? sim.mah;

  return (
    <div
      data-testid="final-choice-modal"
      className="absolute inset-0 z-30 flex flex-col justify-between overflow-y-auto overflow-x-hidden bg-[#0A0408]/95 p-3.5 text-slate-100 backdrop-blur-md"
    >
      <div
        className={`flex min-h-full flex-col justify-between rounded-2xl border-2 p-3.5 shadow-[0_0_45px_rgba(255,59,48,0.38)] ${
          isDualUnlocked
            ? 'border-amber-400/90 bg-gradient-to-b from-[#171208]/95 via-[#0F0B14]/95 to-[#090F12]/95'
            : 'border-[#FF3B30] bg-gradient-to-b from-[#20070B]/95 via-[#12060A]/95 to-[#09050A]/95'
        }`}
      >
        {/* Header */}
        <div>
          <div className="flex items-center justify-between border-b border-red-500/30 pb-2">
            <div className="flex items-center gap-1.5 text-[#FF3B30]">
              <AlertOctagon className="h-4 w-4 shrink-0 animate-pulse" />
              <span className="font-mono-tech text-[11px] font-bold tracking-wider uppercase">
                00:04 · 北门路口 · 电量 1%
              </span>
            </div>
            <span
              data-testid="act5-entry-mah"
              className={`font-mono-tech rounded px-1.5 py-0.5 text-[10px] font-bold ${
                isDualUnlocked
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50'
                  : 'bg-red-500/25 text-red-200 ring-1 ring-red-500/60'
              }`}
            >
              {entryMah.toFixed(1)} mAh
            </span>
          </div>

          <h2 className="mt-2.5 text-base font-bold tracking-tight text-white">
            {isDualUnlocked
              ? `⚡ [PowerDaemon] 检测到极限余量（≥${ACT5_MIRACLE_THRESHOLD_MAH} mAh）！`
              : '⚠️ 电压跌破临界阈值'}
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
            {isDualUnlocked
              ? '已解锁高危双线并行窗口！请立即压低亮度至 ≤15%、切换 2G 并拦截最后一次突袭，撑过 12 秒！'
              : '剩余供电仅够保活 1 个进程。请做出终局抉择——亲手终止其一，把最后 1% 留给另一端。'}
          </p>
        </div>

        {/* Competing Lifelines: Process A vs Process B */}
        <div className="my-2.5 space-y-2">
          {/* Process A: Ride-Hail */}
          <div className="rounded-xl border border-amber-400/50 bg-[#17130A]/90 p-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300">
                  <Car className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-amber-200">
                    进程 A · 滴滴/网约车（苏A·88291）
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-300">
                    “哥们我到北门了，打着双闪呢！这边交警在赶人，30 秒看不到人我就取消订单了啊！”
                  </div>
                </div>
              </div>
              <span className="font-mono-tech shrink-0 text-[10px] font-bold text-amber-300">
                1.0 mA/s
              </span>
            </div>
          </div>

          {/* Process B: Mom Voice Call */}
          <div className="rounded-xl border border-sky-400/50 bg-[#0A141E]/90 p-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300 animate-pulse">
                  <PhoneIncoming className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-sky-200">
                    进程 B · 微信语音来电「妈妈」
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-300">
                    “下雨带伞了吗？爸把排骨汤热上了，看到回个话，别让我们担心。”
                  </div>
                </div>
              </div>
              <span className="font-mono-tech shrink-0 text-[10px] font-bold text-sky-300">
                0.9 mA/s
              </span>
            </div>
          </div>
        </div>

        {/* Decision Controls */}
        <div className="space-y-2">
          {isDualUnlocked && (
            <button
              type="button"
              data-testid="btn-start-miracle"
              onClick={() => {
                audioSynth.playToggleClick();
                onStartDualWindow();
              }}
              className="w-full rounded-xl border border-emerald-300/80 bg-gradient-to-r from-emerald-500 to-teal-400 px-3 py-2.5 text-left text-slate-950 shadow-[0_0_24px_rgba(34,197,94,0.4)] transition hover:brightness-110 active:scale-[0.99]"
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-extrabold">
                  <Sparkles className="h-4 w-4 shrink-0" />
                  <span>启动 15 秒极限双线保活（冲刺结局 C）</span>
                </span>
                <span className="font-mono-tech rounded bg-slate-950/20 px-1.5 py-0.5 text-[10px] font-bold">
                  TRUE END
                </span>
              </div>
              <div className="mt-1 font-mono-tech text-[10px] font-semibold text-slate-900/90">
                条件：亮度 ≤ 15% · 切 2G · 秒杀最后流氓弹窗 · 撑过 12 秒
              </div>
            </button>
          )}

          <div className={isDualUnlocked ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
            <button
              type="button"
              data-testid="btn-kill-mom"
              onClick={() => {
                audioSynth.playProcessKill();
                onSacrifice('final_mom');
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#FF3B30]/75 bg-red-950/75 px-3 py-2.5 text-xs font-bold text-red-100 transition hover:bg-[#FF3B30] hover:text-white active:scale-[0.99]"
            >
              <Skull className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {isDualUnlocked ? '强杀妈妈 → 结局 A' : '强制停止【妈妈来电】· 保活网约车'}
              </span>
            </button>

            <button
              type="button"
              data-testid="btn-kill-ride"
              onClick={() => {
                audioSynth.playProcessKill();
                onSacrifice('final_ride');
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#FF3B30]/75 bg-red-950/75 px-3 py-2.5 text-xs font-bold text-red-100 transition hover:bg-[#FF3B30] hover:text-white active:scale-[0.99]"
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {isDualUnlocked ? '强杀网约车 → 结局 B' : '强制停止【网约车】· 接通妈妈语音'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
