import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, Download, RotateCcw, Smartphone } from 'lucide-react';
import { formatElapsedTime, formatSimClock, PROCESS_CATALOG } from '../data/acts';
import { ENDINGS_DATA, evaluateAchievements } from '../data/endings';
import type { KilledRecord, SimState } from '../engine/types';

interface WillPosterModalProps {
  sim: SimState;
  onRestart: () => void;
}

const POSTER_W = 750;
const POSTER_H = 1100;

function wrapCjkText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  let current = '';
  for (const ch of text) {
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function pickHighlightKills(killedLog: KilledRecord[]): KilledRecord[] {
  const score = (k: KilledRecord) => {
    if (k.note?.includes('老板')) return 100;
    if (k.type === 'final_mom' || k.type === 'final_ride') return 95;
    if (k.type === 'music') return 85;
    if (k.frozen) return 80;
    if (k.isRogue) return 70;
    return 40;
  };
  return [...killedLog]
    .sort((a, b) => score(b) - score(a) || a.killedAt - b.killedAt)
    .slice(0, 4);
}

/**
 * Pure Canvas 2D renderer for the 750x1100 《今晚的电池遗嘱》 share poster using 5.md copywriting.
 */
export function drawWillPoster(canvas: HTMLCanvasElement, sim: SimState): void {
  canvas.width = POSTER_W;
  canvas.height = POSTER_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const endingKey = sim.ending ?? 'DEAD';
  const ending = ENDINGS_DATA[endingKey];
  const achievements = evaluateAchievements(sim);
  const shutdownClock = formatSimClock(Math.max(0, sim.simTime - sim.delayOffsetSec));
  const elapsedStr = formatElapsedTime(sim.simTime);

  // 1. Deep Rainy-Night Terminal Background
  const bg = ctx.createLinearGradient(0, 0, 0, POSTER_H);
  bg.addColorStop(0, '#070B16');
  bg.addColorStop(0.5, '#0B1224');
  bg.addColorStop(1, '#050812');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  // Subtle rain texture
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
  ctx.lineWidth = 1.5;
  for (let i = -200; i < POSTER_W + 250; i += 34) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - 180, POSTER_H);
    ctx.stroke();
  }

  // Outer Frame Border + Top Accent Bar
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, POSTER_W - 48, POSTER_H - 48);

  ctx.fillStyle = ending.accentHex;
  ctx.fillRect(24, 24, POSTER_W - 48, 6);

  // 2. Header Block (5.md Section 5.1 exact copy)
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textAlign = 'left';
  ctx.fillText('SYSTEM_SHUTDOWN_REPORT // 今晚的电池遗嘱', 48, 66);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 42px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.fillText('《今晚的电池遗嘱》', 42, 122);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 18px ui-monospace, "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`关机时刻：${shutdownClock} · 彻底休眠`, 48, 156);

  // Rotated Official Ending Stamp
  ctx.save();
  ctx.translate(618, 110);
  ctx.rotate(-0.14);
  ctx.strokeStyle = ending.accentHex;
  ctx.lineWidth = 4;
  ctx.fillStyle = 'rgba(7, 11, 22, 0.78)';
  ctx.beginPath();
  ctx.roundRect(-84, -36, 168, 72, 10);
  ctx.fill();
  ctx.stroke();

  ctx.lineWidth = 1.5;
  ctx.strokeRect(-77, -29, 154, 58);

  ctx.fillStyle = ending.accentHex;
  ctx.font = '800 24px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ending.stamp, 0, -4);
  ctx.font = '700 12px ui-monospace, monospace';
  ctx.fillText(`ENDING ${endingKey}`, 0, 19);
  ctx.restore();
  ctx.textBaseline = 'alphabetic';

  // 3 KPI Telemetry Pills (全程护航 / 拦截偷跑 / 处决进程)
  const kpis = [
    { label: '全程护航', value: elapsedStr, color: '#F8FAFC' },
    { label: '拦截偷跑', value: `${sim.rogueSavedMah.toFixed(1)} mAh`, color: '#22C55E' },
    { label: '处决进程', value: `${sim.killedLog.length} 个`, color: '#F5C469' },
  ];
  const pillW = 208;
  kpis.forEach((kpi, idx) => {
    const px = 48 + idx * (pillW + 15);
    ctx.fillStyle = '#0D1528';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(px, 178, pillW, 62, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 14px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(kpi.label, px + 16, 202);

    ctx.fillStyle = kpi.color;
    ctx.font = '700 23px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText(kpi.value, px + 16, 230);
  });

  // 3. Block 1: [ 真实功耗去向分布 ]
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '700 19px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('[ 真实功耗去向分布 ]', 48, 276);

  const statsTotal =
    sim.drainStats.screen +
    sim.drainStats.radioGps +
    sim.drainStats.regular +
    sim.drainStats.rogue;
  const safeTotal = statsTotal > 0.01 ? statsTotal : 1;

  const segments = [
    {
      label: '屏幕背光',
      mah: sim.drainStats.screen,
      pct: statsTotal > 0.01 ? (sim.drainStats.screen / safeTotal) * 100 : 40,
      color: '#F5C469',
    },
    {
      label: '基带与GPS',
      mah: sim.drainStats.radioGps,
      pct: statsTotal > 0.01 ? (sim.drainStats.radioGps / safeTotal) * 100 : 30,
      color: '#38BDF8',
    },
    {
      label: '常规进程',
      mah: sim.drainStats.regular,
      pct: statsTotal > 0.01 ? (sim.drainStats.regular / safeTotal) * 100 : 20,
      color: '#22C55E',
    },
    {
      label: '流氓偷跑',
      mah: sim.drainStats.rogue,
      pct: statsTotal > 0.01 ? (sim.drainStats.rogue / safeTotal) * 100 : 10,
      color: '#FF3B30',
    },
  ];

  const barX = 48;
  const barY = 292;
  const barW = POSTER_W - 96;
  const barH = 24;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 8);
  ctx.clip();
  let curX = barX;
  segments.forEach((seg, i) => {
    const segW = i === segments.length - 1 ? barX + barW - curX : (seg.pct / 100) * barW;
    ctx.fillStyle = seg.color;
    ctx.fillRect(curX, barY, Math.max(0, segW), barH);
    curX += segW;
  });
  ctx.restore();

  segments.forEach((seg, i) => {
    const lx = 48 + i * 166;
    const ly = 342;
    ctx.fillStyle = seg.color;
    ctx.beginPath();
    ctx.roundRect(lx, ly - 11, 12, 12, 3);
    ctx.fill();

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '600 15px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(seg.label, lx + 18, ly);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 13px ui-monospace, monospace';
    ctx.fillText(`${Math.round(seg.pct)}% (${seg.mah.toFixed(1)})`, lx + 18, ly + 18);
  });

  // 4. Block 2: [ 你亲手干掉的进程名单 ] with strikethrough + willEpitaph
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '700 19px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('[ 你亲手干掉的进程名单 ]', 48, 396);

  ctx.fillStyle = '#050812';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(48, 412, POSTER_W - 96, 204, 12);
  ctx.fill();
  ctx.stroke();

  const highlightKills = pickHighlightKills(sim.killedLog);
  if (highlightKills.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 16px ui-monospace, "PingFang SC", monospace';
    ctx.fillText('> 本局尚未手动处决任何进程（屏幕之外，暗流涌动）', 68, 464);
  } else {
    highlightKills.forEach((rec, idx) => {
      const baseY = 442 + idx * 46;
      const deathTime = formatElapsedTime(rec.killedAt);
      const titleLine = rec.note
        ? `${rec.name}（${rec.note}）`
        : `${rec.name}（死于 ${deathTime}）`;
      const prefix = rec.frozen ? '[FREEZE] ' : '[KILL-9] ';

      ctx.font = '700 15px ui-monospace, "PingFang SC", "Microsoft YaHei", monospace';
      ctx.fillStyle = rec.frozen ? '#38BDF8' : rec.isRogue ? '#FF3B30' : '#22C55E';
      ctx.fillText(prefix, 66, baseY);

      const textX = 154;
      ctx.fillStyle = '#E2E8F0';
      ctx.fillText(titleLine, textX, baseY);

      const textW = Math.min(516, ctx.measureText(titleLine).width);
      ctx.strokeStyle = rec.frozen ? 'rgba(56, 189, 248, 0.7)' : 'rgba(255, 59, 48, 0.65)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(textX - 2, baseY - 5);
      ctx.lineTo(textX + textW + 2, baseY - 5);
      ctx.stroke();

      // Epitaph underneath each killed process (from 5.md)
      const epitaph = PROCESS_CATALOG[rec.type]?.willEpitaph ?? '已被冷酷清理出内存。';
      ctx.fillStyle = '#64748B';
      ctx.font = '400 13px "PingFang SC", "Microsoft YaHei", sans-serif';
      const clipped = epitaph.length > 36 ? `${epitaph.slice(0, 36)}…` : epitaph;
      ctx.fillText(`└ ${clipped}`, textX, baseY + 18);
    });
  }

  // 5. Block 3: [ 最后 1% 留给了谁 ]
  ctx.fillStyle = '#0D1528';
  ctx.strokeStyle = ending.accentHex;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(48, 636, POSTER_W - 96, 186, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = ending.accentHex;
  ctx.beginPath();
  ctx.roundRect(48, 636, 8, 186, [14, 0, 0, 14]);
  ctx.fill();

  ctx.fillStyle = ending.accentHex;
  ctx.font = '700 17px ui-monospace, "PingFang SC", sans-serif';
  ctx.fillText(`[ 最后 1% 留给了谁 ] · ${ending.title}`, 74, 670);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  const choiceLines = wrapCjkText(ctx, ending.choiceSummary, POSTER_W - 144);
  choiceLines.slice(0, 2).forEach((line, idx) => {
    ctx.fillText(line, 74, 702 + idx * 24);
  });

  // Poignant posterQuote from 5.md
  ctx.fillStyle = '#CBD5E1';
  ctx.font = 'italic 500 16px "PingFang SC", "Microsoft YaHei", sans-serif';
  const quoteStartY = choiceLines.length > 1 ? 758 : 740;
  const quoteLines = wrapCjkText(ctx, `“${ending.posterQuote}”`, POSTER_W - 144);
  quoteLines.slice(0, 2).forEach((line, idx) => {
    ctx.fillText(line, 74, quoteStartY + idx * 24);
  });

  // 6. Block 4: 6 枚成就印章
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '700 19px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`[ 本局成就印章 · ${unlockedCount} / 6 ]`, 48, 856);

  const colW = 208;
  const rowH = 74;
  achievements.forEach((ach, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const ax = 48 + col * (colW + 15);
    const ay = 872 + row * (rowH + 12);

    ctx.fillStyle = ach.unlocked ? 'rgba(34, 197, 94, 0.12)' : '#090F1E';
    ctx.strokeStyle = ach.unlocked ? '#22C55E' : 'rgba(100, 116, 139, 0.35)';
    ctx.lineWidth = ach.unlocked ? 2 : 1.2;
    ctx.beginPath();
    ctx.roundRect(ax, ay, colW, rowH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = ach.unlocked ? '#4ADE80' : '#475569';
    ctx.font = '700 11px ui-monospace, monospace';
    ctx.fillText(ach.unlocked ? '★ UNLOCKED' : '○ LOCKED', ax + 12, ay + 21);

    ctx.fillStyle = ach.unlocked ? '#F8FAFC' : '#64748B';
    ctx.font = '700 16px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(ach.name, ax + 12, ay + 44);

    ctx.fillStyle = ach.unlocked ? '#94A3B8' : '#475569';
    ctx.font = '400 11px "PingFang SC", "Microsoft YaHei", sans-serif';
    const sub = ach.unlocked ? ach.quote : ach.condition;
    const shortSub = sub.length > 15 ? `${sub.slice(0, 15)}…` : sub;
    ctx.fillText(shortSub, ax + 12, ay + 63);
  });

  // 7. Footer Signature (exact copy from 5.md)
  ctx.fillStyle = '#64748B';
  ctx.font = '600 13px ui-monospace, "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PowerDaemon v1.0 · 谨以此图纪念那 250 mAh 的雨夜长征', POSTER_W / 2, 1064);
}

export const WillPosterModal: React.FC<WillPosterModalProps> = ({ sim, onRestart }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [posterUrl, setPosterUrl] = useState<string>('');

  const endingKey = sim.ending ?? 'DEAD';
  const ending = ENDINGS_DATA[endingKey];
  const achievements = useMemo(() => evaluateAchievements(sim), [sim]);
  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawWillPoster(canvas, sim);
    try {
      setPosterUrl(canvas.toDataURL('image/png'));
    } catch {
      setPosterUrl('');
    }
  }, [sim]);

  const handleDownload = () => {
    const url = posterUrl || canvasRef.current?.toDataURL('image/png');
    if (!url) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = `last-5-percent-will-${ending.slug}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      data-testid="will-poster-modal"
      className="absolute inset-0 z-40 flex flex-col overflow-hidden bg-[#050812]/96 text-slate-100 backdrop-blur-md"
    >
      {/* Compact Header */}
      <div className="shrink-0 border-b border-slate-800/90 bg-[#080D1B] px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div
              className="font-mono-tech text-[10px] font-bold tracking-wider uppercase"
              style={{ color: ending.accentHex }}
            >
              {ending.badgeLabel}
            </div>
            <h2 className="truncate text-sm font-bold text-white">{ending.title}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 font-mono-tech text-[10px] font-bold text-emerald-300">
            <Award className="h-3.5 w-3.5" />
            <span>成就 {unlockedCount}/6</span>
          </div>
        </div>
      </div>

      {/* Scrollable Epilogue + High-Res 750x1100 Poster Preview */}
      <div className="console-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-2.5">
        <div className="mx-auto w-full max-w-[348px] space-y-2.5">
          {/* Literary Ending Epilogue Card from 5.md */}
          <div
            data-testid="ending-epilogue"
            className="rounded-xl border border-slate-800/90 bg-[#0B1122]/90 px-3 py-2.5 text-[11px] leading-relaxed text-slate-300"
          >
            {ending.epilogueLines.map((line, i) => (
              <p key={i} className={i > 0 ? 'mt-1' : ''}>
                {line}
              </p>
            ))}
            <p
              className="mt-2 border-t border-slate-800 pt-1.5 font-medium italic"
              style={{ color: ending.accentHex }}
            >
              “{ending.posterQuote}”
            </p>
          </div>

          <div className="relative aspect-[750/1100] w-full overflow-hidden rounded-xl border border-slate-700/80 bg-[#070B16] shadow-[0_12px_40px_rgba(0,0,0,0.75)]">
            <canvas
              ref={canvasRef}
              width={POSTER_W}
              height={POSTER_H}
              data-testid="will-poster-canvas"
              className="block h-full w-full"
            />
            {posterUrl && (
              <img
                src={posterUrl}
                alt="今晚的电池遗嘱 750x1100 高清海报"
                data-testid="will-poster-image"
                className="absolute inset-0 h-full w-full select-auto object-contain"
              />
            )}
          </div>

          <div className="flex items-center justify-center gap-1.5 pb-1 text-center text-[10px] text-slate-400">
            <Smartphone className="h-3 w-3 shrink-0 text-slate-500" />
            <span>手机端可长按海报保存相册 · PC 端点击下方一键下载 PNG</span>
          </div>
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="flex shrink-0 items-center gap-2 border-t border-slate-800/90 bg-[#080D1B] px-3 py-2.5">
        <button
          type="button"
          data-testid="btn-download-poster"
          onClick={handleDownload}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2.5 text-xs font-bold text-slate-950 shadow-lg transition hover:bg-emerald-400 active:scale-[0.99]"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>下载遗嘱 PNG</span>
        </button>

        <button
          type="button"
          data-testid="btn-play-again"
          onClick={onRestart}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 active:scale-[0.99]"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
          <span>再战一局</span>
        </button>
      </div>
    </div>
  );
};
