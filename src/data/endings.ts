import type { EndingId, SimState } from '../engine/types';

export type AchievementId =
  | 'cold_reaper'
  | 'worker_hero'
  | 'cyber_filial'
  | 'miracle_1_percent'
  | 'night_vision'
  | 'rogue_bane';

export interface EndingInfo {
  id: Exclude<EndingId, null>;
  slug: string;
  title: string;
  stamp: string;
  choiceSummary: string;
  epilogueLines: string[];
  posterQuote: string;
  accentHex: string;
  badgeLabel: string;
  isVictory: boolean;
}

export interface AchievementResult {
  id: AchievementId;
  name: string;
  condition: string;
  quote: string;
  unlocked: boolean;
}

export const ENDINGS_DATA: Record<Exclude<EndingId, null>, EndingInfo> = {
  A: {
    id: 'A',
    slug: 'dry_silence',
    title: '结局 A · 干爽的沉默',
    stamp: '安全到家',
    choiceSummary: '你把最后 1% 留给了【网约车】，挂断了【妈妈】的来电。',
    epilogueLines: [
      '你冷酷地划掉了那通语音来电，向屏幕另一端返回了一句冰冷的「对方忙线中」。',
      '全部残存的电流涌向网约车，机主冲进雨幕，拉开了亮着双闪的车门。',
      '暖风吹干了微湿的头发，车窗外城市飞速倒退。',
      '00:07:38，门锁「嘀」声弹开，手机在那一秒彻底黑屏。',
      '屋里还留着一盏昏黄的玄关灯。只是今晚，电话没能接通。',
    ],
    posterQuote: '理性是电源管家的天职，只是挂断键比想象中重了一点。',
    accentHex: '#F5C469',
    badgeLabel: 'ENDING A · 安全到家',
    isVictory: true,
  },
  B: {
    id: 'B',
    slug: 'rain_28_seconds',
    title: '结局 B · 雨里的 28 秒',
    stamp: '语音接通',
    choiceSummary: '你把最后 1% 留给了【妈妈的来电】，放弃了【网约车】。',
    epilogueLines: [
      '你亲手杀掉了网约车进程，把最后几毫安时孤注一掷地推给了微信语音。',
      '屏幕暗得几乎看不清字，听筒里传来滋滋的电流声，和妈妈熟悉的声音。',
      '「妈，我快到了，带伞了，你们别等，汤放桌上就行……」',
      '第 28 秒，通话伴随一声极轻的电流降调彻底中断。',
      '司机取消了订单。机主把黑屏的手机揣进兜里，迎着雨，慢慢走进了夜色里。',
    ],
    posterQuote: '没能坐上那辆车，但至少没让家里那盏灯白等。',
    accentHex: '#38BDF8',
    badgeLabel: 'ENDING B · 语音接通',
    isVictory: true,
  },
  C: {
    id: 'C',
    slug: 'miracle_1_percent',
    title: '结局 C · 1% 奇迹',
    stamp: '完美护航',
    choiceSummary: '你以极限控电实现了【网约车 + 妈妈来电】双线保活！',
    epilogueLines: [
      '亮度压至 10%，基带降频 2G，你在电压崩溃的边缘走完了钢丝。',
      '机主拉开车门坐进后座，几乎在同一秒按下了接听键。',
      '「妈，我刚上车，十分钟就到家啦，汤别关火。」',
      '挂断电话，车停在小区门口。00:08:02，推开家门迎面扑来暖黄的灯光。',
      '屏幕最后闪了一下，体面地完成了今晚的使命。晚安，PowerDaemon。',
    ],
    posterQuote: '这世上哪有什么最后 1% 特别耐造，不过是有人在后台替你拼尽了全力。',
    accentHex: '#22C55E',
    badgeLabel: 'TRUE ENDING C · 完美护航',
    isVictory: true,
  },
  DEAD: {
    id: 'DEAD',
    slug: 'lost_in_rain',
    title: '失败结局 · 雨夜失联',
    stamp: '电量耗尽',
    choiceSummary: '未能撑到第五幕，手机在雨夜街头彻底沦为电子砖头。',
    epilogueLines: [
      '屏幕猛地一暗，只剩下一个孤零零的红色空电池图标。',
      '机主站在陌生的雨夜街角，对着黑屏按了三次电源键，没有任何回应。',
      '离家还有一段路，今晚只能靠双脚和路牌摸回去了。',
    ],
    posterQuote: '流氓软件笑到了最后，而你的机主正在雨里怀疑人生。',
    accentHex: '#FF3B30',
    badgeLabel: 'SHUTDOWN · 电量耗尽',
    isVictory: false,
  },
};

export function getAverageBrightness(sim: SimState): number {
  if (sim.brightnessSamples <= 0) return sim.hardware.brightness;
  return sim.brightnessSum / sim.brightnessSamples;
}

/**
 * Evaluates all 6 achievements according to spec Section 6 & 5.md copywriting:
 *  1. cold_reaper: single-run kills >= 12
 *  2. worker_hero: killed boss WeChat within 2s in Act 2
 *  3. cyber_filial: achieved Ending B (gave last 1% to Mom)
 *  4. miracle_1_percent: achieved Ending C (12s dual-line miracle)
 *  5. night_vision: cleared game (A/B/C) with avg brightness <= 25%
 *  6. rogue_bane: all rogues cleared within 1.5s AND total rogueSavedMah >= 45
 */
export function evaluateAchievements(sim: SimState): AchievementResult[] {
  const isVictory = sim.ending === 'A' || sim.ending === 'B' || sim.ending === 'C';
  const avgBrightness = getAverageBrightness(sim);
  const hasUncleanedRogue = sim.processes.some((p) => p.isRogue);

  return [
    {
      id: 'cold_reaper',
      name: '冷血内存收割机',
      condition: '单局强杀进程 ≥ 12 次',
      quote: '在你的控制台里，没有一个后台能活过三秒。',
      unlocked: sim.killedLog.length >= 12,
    },
    {
      id: 'worker_hero',
      name: '打工人最佳嘴替',
      condition: '第二幕老板消息弹出 2 秒内光速强杀微信',
      quote: '已精准拦截深夜加班需求，替机主延长寿命 2 小时。',
      unlocked: Boolean(sim.actFlags.worker_hero),
    },
    {
      id: 'cyber_filial',
      name: '赛博孝子',
      condition: '达成结局 B（把最后 1% 留给妈妈的来电）',
      quote: '淋点雨没关系，报平安这件事不能等明天。',
      unlocked: sim.ending === 'B',
    },
    {
      id: 'miracle_1_percent',
      name: '1% 奇迹工程师',
      condition: '达成结局 C（双线极限保活隐藏真结局）',
      quote: '你把 250 mAh 用出了 5000 mAh 的气势。',
      unlocked: sim.ending === 'C',
    },
    {
      id: 'night_vision',
      name: '夜视仪成精',
      condition: '通关且整局平均屏幕亮度 ≤ 25%',
      quote: '机主虽然快看瞎了，但手机确实活下来了。',
      unlocked: isVictory && avgBrightness <= 25,
    },
    {
      id: 'rogue_bane',
      name: '流氓克星',
      condition: '所有流氓进程均在 1.5 秒内清除且拦截总电量 ≥ 45 mAh',
      quote: '系统更新与砍一刀连夜将你拉进了黑名单。',
      unlocked:
        sim.rogueSpawnCount > 0 &&
        sim.allRoguesFastCleared &&
        !hasUncleanedRogue &&
        sim.rogueSavedMah >= 45,
    },
  ];
}
