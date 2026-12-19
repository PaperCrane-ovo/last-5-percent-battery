import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, FastForward, Play, Sliders, Snowflake, Terminal, Trash2, X } from 'lucide-react';
import { FinalChoiceModal } from './components/FinalChoiceModal';
import { LockScreenSplash } from './components/LockScreenSplash';
import { PowerConsole } from './components/PowerConsole';
import { WillPosterModal } from './components/WillPosterModal';
import { WorldCanvas } from './components/WorldCanvas';
import { audioSynth } from './engine/audioSynth';
import {
  chooseFinalSacrifice,
  createInitialState,
  freezeProcess,
  killProcess,
  setBrightness,
  setFlashlight,
  setGps,
  setNetwork,
  SIM_DT,
  startAct5DualWindow,
  stepSim,
} from './engine/batterySim';
import { parseQaHooks } from './engine/qaHooks';
import type { ActId, NetworkMode, SimState } from './engine/types';

export function App() {
  const qa = useMemo(() => parseQaHooks(), []);
  const [unlocked, setUnlocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [fastMode, setFastMode] = useState(qa.fast);
  const [sim, setSim] = useState<SimState>(() => createInitialState(qa));

  const fastModeRef = useRef(fastMode);
  const helpOpenRef = useRef(helpOpen);
  useEffect(() => {
    fastModeRef.current = fastMode;
  }, [fastMode]);
  useEffect(() => {
    helpOpenRef.current = helpOpen;
  }, [helpOpen]);

  // Sync continuous procedural Web Audio (adaptive rain, Lo-Fi hard cut, 50Hz hum, SFX events)
  useEffect(() => {
    if (!unlocked) return;
    audioSynth.syncWithSim(sim);
  }, [sim, unlocked]);

  // Fixed 10Hz simulation accumulator loop (runs only after LockScreenSplash unlock)
  useEffect(() => {
    if (!unlocked) return;

    let rafId = 0;
    let lastTime: number | null = null;
    let accumulator = 0;

    const frame = (now: number) => {
      const elapsedSec =
        lastTime === null ? 0.016 : Math.max(0, Math.min(0.25, (now - lastTime) / 1000));
      lastTime = now;

      if (helpOpenRef.current) {
        rafId = window.requestAnimationFrame(frame);
        return;
      }

      const mult = fastModeRef.current ? 3 : 1;
      accumulator += elapsedSec * mult;

      let stepsToRun = 0;
      while (accumulator >= SIM_DT && stepsToRun < 10) {
        accumulator -= SIM_DT;
        stepsToRun += 1;
      }

      if (stepsToRun > 0) {
        setSim((prev) => {
          if (prev.isGameOver || prev.act5Mode === 'hard_lock' || prev.act5Mode === 'dual_intro') {
            return prev;
          }
          let next = prev;
          for (let i = 0; i < stepsToRun; i++) {
            next = stepSim(next);
            if (stepsToRun > 1 && i < stepsToRun - 1 && next.lastEvents.length > 0) {
              audioSynth.syncWithSim(next);
            }
          }
          return next;
        });
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [unlocked]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioSynth.setMuted(next);
      return next;
    });
  }, []);

  const handleBrightnessChange = useCallback((val: number) => {
    setSim((prev) => setBrightness(prev, val));
  }, []);

  const handleNetworkChange = useCallback((mode: NetworkMode) => {
    setSim((prev) => setNetwork(prev, mode));
  }, []);

  const handleGpsToggle = useCallback((next: boolean) => {
    setSim((prev) => setGps(prev, next));
  }, []);

  const handleFlashlightToggle = useCallback((next: boolean) => {
    setSim((prev) => setFlashlight(prev, next));
  }, []);

  const handleKillProcess = useCallback((id: string) => {
    setSim((prev) => killProcess(prev, id));
  }, []);

  const handleFreezeProcess = useCallback((id: string) => {
    setSim((prev) => freezeProcess(prev, id));
  }, []);

  const handleStartDualWindow = useCallback(() => {
    setSim((prev) => startAct5DualWindow(prev));
  }, []);

  const handleFinalSacrifice = useCallback((target: 'final_mom' | 'final_ride') => {
    setSim((prev) => chooseFinalSacrifice(prev, target));
  }, []);

  const handleRestart = useCallback(
    (targetAct?: ActId, overrideMah?: number | null) => {
      const fresh = createInitialState({
        ...qa,
        startAct: targetAct ?? 1,
        overrideMah: overrideMah !== undefined ? overrideMah : targetAct ? null : null,
      });
      audioSynth.resetForRun(fresh.processes.some((p) => p.type === 'music'));
      setSim(fresh);
    },
    [qa]
  );

  // CSS viewport brightness synced directly with brightness slider (10% -> 0.62, 100% -> 1.03)
  // Keep modals crisp and readable during FinalChoiceModal / WillPosterModal
  const modalOpen =
    helpOpen || sim.isGameOver || sim.act5Mode === 'hard_lock' || sim.act5Mode === 'dual_intro';
  const cssBrightness =
    unlocked && !modalOpen ? 0.62 + ((sim.hardware.brightness - 10) / 90) * 0.41 : 1;

  return (
    <div className="phone-rain-bg relative flex h-[100dvh] w-full items-center justify-center overflow-hidden">
      {/* 9:16 Adaptive Phone Frame (PC: 410px centered; Mobile: full-bleed 100%) */}
      <main
        data-testid="phone-shell"
        className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[#070B16] md:h-[min(860px,96dvh)] md:w-[410px] md:max-w-[410px] md:rounded-[28px] md:border md:border-slate-700/70 md:shadow-[0_24px_90px_rgba(0,0,0,0.88)]"
        style={{
          filter: `brightness(${cssBrightness.toFixed(3)})`,
          transition: 'filter 120ms linear',
        }}
      >
        {!unlocked ? (
          <LockScreenSplash
            onUnlock={() => {
              audioSynth.resetForRun(sim.processes.some((p) => p.type === 'music'));
              setUnlocked(true);
            }}
          />
        ) : (
          <div className="relative flex h-full w-full flex-col overflow-hidden">
            {/* Upper 38%: Rainy Night World Canvas */}
            <section className="h-[38%] w-full shrink-0 overflow-hidden">
              <WorldCanvas
                sim={sim}
                muted={muted}
                onToggleMute={handleToggleMute}
                onOpenHelp={() => setHelpOpen(true)}
              />
            </section>

            {/* Lower 62%: PowerDaemon Console */}
            <section className="h-[62%] w-full min-h-0 flex-1 overflow-hidden">
              <PowerConsole
                sim={sim}
                onBrightnessChange={handleBrightnessChange}
                onNetworkChange={handleNetworkChange}
                onGpsToggle={handleGpsToggle}
                onFlashlightToggle={handleFlashlightToggle}
                onKillProcess={handleKillProcess}
                onFreezeProcess={handleFreezeProcess}
              />
            </section>

            {/* Act 5 Red-Border Final Choice / Dual-Window Intro Modal */}
            {sim.act === 5 &&
              !sim.isGameOver &&
              (sim.act5Mode === 'hard_lock' || sim.act5Mode === 'dual_intro') && (
                <FinalChoiceModal
                  sim={sim}
                  onStartDualWindow={handleStartDualWindow}
                  onSacrifice={handleFinalSacrifice}
                />
              )}

            {/* 750x1100 High-Res Battery Will Poster Modal (All 4 Endings: A, B, C, DEAD) */}
            {sim.isGameOver && sim.ending !== null && (
              <WillPosterModal sim={sim} onRestart={() => handleRestart(1)} />
            )}

            {/* Pauseable Quick Guide Overlay (? Button) */}
            {helpOpen && (
              <div
                data-testid="help-guide-modal"
                className="absolute inset-0 z-50 flex flex-col justify-between overflow-y-auto overflow-x-hidden bg-[#060A16]/96 p-4 text-slate-100 backdrop-blur-md"
              >
                <div className="rounded-2xl border border-slate-700/80 bg-[#0B1224] p-3.5 shadow-2xl">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-1.5 text-emerald-400">
                      <BookOpen className="h-4 w-4" />
                      <span className="font-mono-tech text-xs font-bold tracking-wider">
                        PowerDaemon 玩法速查手册（已暂停）
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label="关闭手册"
                      onClick={() => setHelpOpen(false)}
                      className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 space-y-2.5 text-[11px] leading-relaxed text-slate-300">
                    <div className="rounded-xl border border-slate-800 bg-[#070B16] p-2.5">
                      <div className="font-bold text-amber-300">🎯 你的任务</div>
                      <p className="mt-1">
                        你扮演手机底层电源管家，用仅剩的 <span className="font-mono-tech text-white">5% (250 mAh)</span> 电量护送打工人撑过五幕雨夜抵达 <span className="font-mono-tech text-emerald-300">00:04</span> 终局。最后 1% 藏着 70 mAh 保底余量；若以 <span className="font-mono-tech text-amber-300">≥ 42 mAh</span> 进入终局将解锁隐藏真结局 C！
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-[#070B16] p-2.5">
                      <div className="flex items-center gap-1.5 font-bold text-sky-300">
                        <Sliders className="h-3.5 w-3.5" />
                        <span>硬件按需开关规则</span>
                      </div>
                      <ul className="mt-1 space-y-1 text-[10.5px]">
                        <li>• <strong className="text-white">亮度</strong>：刷地铁码/看地图需 <span className="text-amber-300">≥60%</span>，平时尽量拉暗省电。</li>
                        <li>• <strong className="text-white">基带</strong>：扫码/导航/叫车需 <span className="text-sky-300">4G/5G</span>；<span className="text-amber-300">2G</span> 仅保通话；空闲切 <span className="text-emerald-300">OFF</span>。</li>
                        <li>• <strong className="text-white">GPS</strong>：仅认路与叫车匹配时需要！地铁隧道内开 GPS 会暴涨至 <span className="text-red-300">2.2 mA/s</span>。</li>
                        <li>• <strong className="text-white">手电</strong>：暗巷遇水坑短开 3 秒绕过即关，否则踩坑摔倒耽误 10 秒。</li>
                      </ul>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-[#070B16] p-2.5">
                      <div className="flex items-center gap-1.5 font-bold text-red-300">
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>后台进程查杀手势</span>
                      </div>
                      <ul className="mt-1 space-y-1 text-[10.5px]">
                        <li>• <strong className="text-emerald-300">绿色「刚需·勿杀」</strong>：机主正在用，误杀或断电会让机主焦躁夺权瞬扣 <span className="font-mono-tech text-red-300">-8.0 mAh</span>。</li>
                        <li>• <strong className="text-amber-300">闲置进程 / 老板消息 / 红框流氓</strong>：按住卡片 <strong className="text-white">向左滑动</strong> 强杀（2 秒内秒杀王总消息有惊喜成就）。</li>
                        <li className="flex items-start gap-1">
                          <Snowflake className="mt-0.5 h-3 w-3 shrink-0 text-cyan-300" />
                          <span><strong className="text-cyan-300">砍一刀·双进程保活</strong>：普通左滑 2 秒后复活，必须 <strong className="text-white">按住不动 0.8 秒</strong> 深度冻结！</span>
                        </li>
                      </ul>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid="btn-resume-from-help"
                    onClick={() => setHelpOpen(false)}
                    className="mt-3.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>知道了，继续护航</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Desktop-only unobtrusive QA Quick Switcher */}
      {unlocked && (
        <aside className="fixed right-4 bottom-4 hidden flex-col gap-1.5 rounded-xl border border-slate-800/80 bg-[#090E1C]/90 p-2.5 font-mono-tech text-[11px] text-slate-400 backdrop-blur-md lg:flex">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
            <Terminal className="h-3 w-3 text-emerald-400" />
            <span>QA 快捷跳转</span>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {([1, 2, 3, 4] as ActId[]).map((actNum) => (
              <button
                key={actNum}
                type="button"
                onClick={() => handleRestart(actNum)}
                className={`rounded-md px-2 py-1 text-[10px] transition ${
                  sim.act === actNum
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                幕{actNum}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleRestart(5, 28)}
              className="rounded-md bg-red-950/60 px-2 py-1 text-[10px] text-red-300 transition hover:bg-red-900/70"
            >
              幕5(A/B)
            </button>
            <button
              type="button"
              onClick={() => handleRestart(5, 45)}
              className="rounded-md bg-emerald-950/60 px-2 py-1 text-[10px] text-emerald-300 transition hover:bg-emerald-900/70"
            >
              幕5(C)
            </button>
            <button
              type="button"
              onClick={() => setFastMode((v) => !v)}
              className={`ml-1 flex items-center gap-0.5 rounded-md px-2 py-1 text-[10px] transition ${
                fastMode
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              <FastForward className="h-3 w-3" />
              <span>{fastMode ? '3x' : '1x'}</span>
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}

export default App;
