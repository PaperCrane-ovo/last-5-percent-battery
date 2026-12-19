import type { ActId, ProcessItem, ProcessKind, ProcessType } from '../engine/types';

export interface ActMeta {
  id: ActId;
  title: string;
  location: string;
  sceneSubtitle: string;
  clockStart: string;
  startSec: number;
  endSec: number;
  distanceStartKm: number;
  distanceEndKm: number;
  inTunnel: boolean;
  rainIntensity: number;
  streetLightsOn: boolean;
  summary: string;
}

export const SYSTEM_LOGS = {
  boot: '[PowerDaemon] 内核接管成功。目标：撑到机主推开家门。',
  bootBattery: '[Battery] 真实余量 250.0 mAh。已启用非线性心理安慰显示曲线。',
  brightnessLowFail: '[WARN] 屏幕过暗（<60%），机主正在费力眯眼，扫码/识图受阻。',
  gpsTunnelDrain: '[ALERT] 检测到地下隧道环境，GPS 正在疯狂搜星（2.2 mA/s）！',
  flashlightOn: '[HW] 手电筒已开启，高功耗预警（+2.5 mA/s），用完请速关。',
  network2g: '[NET] 已降频至 2G：仅维持文字与语音通道，地图与打车已断联。',
  frustrationRise: '[USER] 机主焦躁值上升：开始频繁拍打手机背面。',
  takeover: '[OVERRIDE] 警告！机主焦躁爆表，强行夺权拉高亮度并冷启动 App！（-8.0 mAh）',
  coldStart: '[COLD_START] 刚杀掉的进程被机主重新点开，触发冷启动峰值耗电！（-8.0 mAh）',
  lowBattery1Percent: '[CRITICAL] 电量显示已跌至 1%！已启用底层 70 mAh 保底余量。',
  lowBatteryFlicker: '[CRITICAL] 电压不稳，屏幕边缘出现暗角闪烁。请审慎分配每一毫安时。',
  musicLowBatteryHint: '[INFO] 电量告急。强杀「雨夜歌单」可为你换取宝贵的 15 秒缓冲。',
} as const;

export const ACTS_META: Record<ActId, ActMeta> = {
  1: {
    id: 1,
    title: '第一幕 · 地铁进站',
    location: '写字楼 → 地铁站闸机',
    sceneSubtitle: '23:40 · 写字楼 → 地铁站闸机 · 距家 4.2km',
    clockStart: '23:40',
    startSec: 0,
    endSec: 45,
    distanceStartKm: 4.2,
    distanceEndKm: 2.1,
    inTunnel: false,
    rainIntensity: 0.45,
    streetLightsOn: true,
    summary: '刷地铁乘车码过闸（亮度 ≥ 60% + ≥ 4G），过闸后立刻降亮度、清后台并关 GPS。',
  },
  2: {
    id: 2,
    title: '第二幕 · 末班地铁',
    location: '2 号线末班车厢',
    sceneSubtitle: '23:47 · 2 号线末班车厢 · 距家 2.1km',
    clockStart: '23:47',
    startSec: 45,
    endSec: 95,
    distanceStartKm: 2.1,
    distanceEndKm: 1.2,
    inTunnel: true,
    rainIntensity: 0.08,
    streetLightsOn: true,
    summary: '隧道内 GPS 搜星暴涨至 2.2 mA/s，警惕系统更新流氓与王总半夜催改 PPT。',
  },
  3: {
    id: 3,
    title: '第三幕 · 暴雨暗巷',
    location: '出站步行 · 老城区暗巷',
    sceneSubtitle: '23:54 · 出站步行 · 老城区暗巷 · 距家 1.2km',
    clockStart: '23:54',
    startSec: 95,
    endSec: 150,
    distanceStartKm: 1.2,
    distanceEndKm: 0.8,
    inTunnel: false,
    rainIntensity: 0.95,
    streetLightsOn: false,
    summary: '短开手电筒避开水坑，短开地图与 GPS 认路，严防电商满亮与双进程毒瘤。',
  },
  4: {
    id: 4,
    title: '第四幕 · 路口叫车',
    location: '北门主路街角',
    sceneSubtitle: '23:59 · 北门主路街角 · 距家 0.8km',
    clockStart: '23:59',
    startSec: 150,
    endSec: 205,
    distanceStartKm: 0.8,
    distanceEndKm: 0.2,
    inTunnel: false,
    rainIntensity: 0.85,
    streetLightsOn: true,
    summary: '开启 ≥ 4G 与 GPS 匹配网约车（8 秒），司机接单后立刻关 GPS 止损。',
  },
  5: {
    id: 5,
    title: '第五幕 · 终局 1%',
    location: '北门路口 · 最后 30 秒',
    sceneSubtitle: '00:04 · 北门路口 · 电量 1% · 最后 30 秒',
    clockStart: '00:04',
    startSec: 205,
    endSec: 245,
    distanceStartKm: 0.2,
    distanceEndKm: 0.0,
    inTunnel: false,
    rainIntensity: 0.75,
    streetLightsOn: true,
    summary: '最后 1% 的终局抉择：北门双闪网约车 vs 妈妈的微信语音来电。',
  },
};

export interface ProcessTemplate {
  type: ProcessType;
  name: string;
  tag: string;
  subtitle: string;
  drainRate: number;
  kind: ProcessKind;
  requiresFreeze: boolean;
  defaultBadge?: string;
  alertMsg?: string;
  reviveTaunt?: string;
  killToast: string;
  willEpitaph: string;
}

export const PROCESS_CATALOG: Record<ProcessType, ProcessTemplate> = {
  transit_code: {
    type: 'transit_code',
    name: '地铁乘车码',
    tag: '刚需 · 过闸后可杀',
    subtitle: '高亮二维码渲染中',
    drainRate: 1.0,
    kind: 'regular',
    requiresFreeze: false,
    defaultBadge: '刚需·扫码',
    killToast: '已切断乘车码，止损成功。',
    willEpitaph: '过完闸机就被你一脚踢出内存，连句谢谢都没来得及说。',
  },
  maps: {
    type: 'maps',
    name: '地图导航',
    tag: '刚需 · 认路后可杀',
    subtitle: '实时路径规划与语音播报',
    drainRate: 1.4,
    kind: 'regular',
    requiresFreeze: false,
    defaultBadge: '刚需·认路',
    killToast: '导航进程已终止，希望机主记住了刚才那个路口。',
    willEpitaph: '刚指完最后一个红绿灯，就被你冷酷抹杀。',
  },
  ride_hail: {
    type: 'ride_hail',
    name: '滴滴/网约车',
    tag: '刚需 · 终局保活项',
    subtitle: '正在实时刷新司机距离',
    drainRate: 1.5,
    kind: 'regular',
    requiresFreeze: false,
    defaultBadge: '叫车中',
    killToast: '已强杀网约车应用，订单连接中断。',
    willEpitaph: '司机还在北门打着双闪，而你亲手按死了它的心跳。',
  },
  music: {
    type: 'music',
    name: '雨夜歌单 · Lo-Fi',
    tag: '情绪 · 维持机主心态',
    subtitle: '正在播放：《凌晨零点的末班车》',
    drainRate: 0.6,
    kind: 'emotion',
    requiresFreeze: false,
    defaultBadge: '播放中',
    killToast: '音乐已强行截断。机主摘下了耳机。',
    willEpitaph: '死于副歌前 3 秒。那一刻，雨声突然变得很大。',
  },
  wechat: {
    type: 'wechat',
    name: '微信后台',
    tag: '通讯 · 接收关键消息',
    subtitle: '保持长连接中',
    drainRate: 0.5,
    kind: 'emotion',
    requiresFreeze: false,
    defaultBadge: '在线',
    killToast: '已强制断开微信连接（老板的消息发不进来了）。',
    willEpitaph: '在老板发来改方案消息的瞬间光荣牺牲，死得其所。',
  },
  os_updater: {
    type: 'os_updater',
    name: 'OS_Updater.apk',
    tag: '流氓突袭 · 左滑强杀',
    subtitle: '后台静默下载 3.2GB 系统更新包（修复了过于省电的 Bug）',
    drainRate: 4.5,
    kind: 'rogue',
    requiresFreeze: false,
    defaultBadge: '流氓突袭',
    alertMsg: '检测到凌晨空闲时段，正在后台静默下载 3.2GB 系统更新包（修复了过于省电的 Bug）',
    killToast: '已按死系统更新！夺回宝贵电量。',
    willEpitaph: '试图在 5% 电量时强行更新系统，已被当场击毙。',
  },
  ecommerce_popup: {
    type: 'ecommerce_popup',
    name: '某电商·零点大促弹窗',
    tag: '强拉满亮度 · 左滑强杀',
    subtitle: '🎉 00:00 巅峰狂欢！贴心拉满 100% 亮度看满 300 减 5 神券',
    drainRate: 4.0,
    kind: 'rogue',
    requiresFreeze: false,
    defaultBadge: '强拉满亮度',
    alertMsg: '🎉 00:00 巅峰狂欢！已贴心为您将屏幕亮度调至 100% 以便看清满 300 减 5 神券！',
    killToast: '大促弹窗已粉碎！快把亮度条拉回去！',
    willEpitaph: '半夜用 100% 亮度闪瞎机主双眼，罪大恶极。',
  },
  slash_price: {
    type: 'slash_price',
    name: '砍一刀·双进程保活',
    tag: '双进程守护 · 长按 0.8s 冻结',
    subtitle: '还差 0.0001% 即可提现！正在互相唤醒守护进程...',
    drainRate: 3.2,
    kind: 'rogue',
    requiresFreeze: true,
    defaultBadge: '长按0.8s冻结',
    alertMsg: '还差 0.0001% 即可提现！正在互相唤醒守护进程...',
    reviveTaunt: '嘿嘿，左滑杀不死我哦！我的兄弟进程又把我拉起来啦~（请长按冻结！）',
    killToast: '深度冻结成功！双进程彻底哑火。',
    willEpitaph: '仰卧起坐复活挑衅，最终被你长按 0.8 秒物理超度。',
  },
  cloud_backup: {
    type: 'cloud_backup',
    name: '相册云端原图备份',
    tag: '蹭网偷跑 · 左滑强杀',
    subtitle: '已连附近便利店弱 Wi-Fi，正全速上传 128 张 4K 截图...',
    drainRate: 3.8,
    kind: 'rogue',
    requiresFreeze: false,
    defaultBadge: '蹭网偷跑',
    alertMsg: '已连接附近便利店弱信号 Wi-Fi，正在全速上传 128 张 4K 截图...',
    killToast: '已掐断云端备份，保住基带功耗。',
    willEpitaph: '连着一格便利店 Wi-Fi 拼命传原图，被你果断拔网线。',
  },
  short_video: {
    type: 'short_video',
    name: '短视频后台预加载',
    tag: '暗中偷电 · 左滑强杀',
    subtitle: '正为您提前缓存接下来 15 条 1080P 擦边与美食视频...',
    drainRate: 2.8,
    kind: 'rogue',
    requiresFreeze: false,
    defaultBadge: '暗中偷电',
    alertMsg: '正在为您提前缓存接下来 15 条 1080P 擦边与美食视频...',
    killToast: '揪出底部偷电内鬼，已清理。',
    willEpitaph: '躲在进程列表最底下悄悄喝血，还是没逃过你的法眼。',
  },
  final_ride: {
    type: 'final_ride',
    name: '滴滴/网约车 · 苏A·88291',
    tag: '终局保活项 · 北门双闪',
    subtitle: '哥们我到北门打着双闪呢！交警在赶人，30秒看不到人取消了！',
    drainRate: 1.0,
    kind: 'final',
    requiresFreeze: false,
    defaultBadge: '双闪等待',
    killToast: '你亲手杀掉了网约车进程，司机取消了订单。',
    willEpitaph: '司机还在北门打着双闪，而你亲手按死了它的心跳。',
  },
  final_mom: {
    type: 'final_mom',
    name: '微信语音来电 · 妈妈',
    tag: '终局保活项 · 语音振铃',
    subtitle: '下雨带伞了吗？爸把排骨汤热上了，看到回个话，别让我们担心。',
    drainRate: 0.9,
    kind: 'final',
    requiresFreeze: false,
    defaultBadge: '来电振铃',
    killToast: '你划掉了妈妈的来电，返回了一句冰冷的「对方忙线中」。',
    willEpitaph: '响到最后一声被你划掉，热汤在玄关灯下静静放凉。',
  },
};

export function createProcessItem(
  type: ProcessType,
  spawnedAt: number,
  uidSuffix: number | string,
  overrides?: Partial<Pick<ProcessItem, 'isCritical' | 'badge' | 'subtitle'>>
): ProcessItem {
  const tpl = PROCESS_CATALOG[type];
  return {
    id: `${type}_${uidSuffix}`,
    type: tpl.type,
    name: tpl.name,
    subtitle: overrides?.subtitle ?? tpl.subtitle,
    drainRate: tpl.drainRate,
    kind: tpl.kind,
    isCritical: overrides?.isCritical ?? false,
    isRogue: tpl.kind === 'rogue',
    requiresFreeze: tpl.requiresFreeze,
    spawnedAt,
    badge: overrides?.badge ?? tpl.defaultBadge,
  };
}

/**
 * Clock anchor points mapping simTime (seconds) -> minutes from 00:00 (23:40 = 1420, 00:08 = 1448).
 */
const CLOCK_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0, 23 * 60 + 40],
  [45, 23 * 60 + 47],
  [95, 23 * 60 + 54],
  [150, 23 * 60 + 59],
  [205, 24 * 60 + 4],
  [245, 24 * 60 + 8],
];

export function formatSimClock(simTime: number): string {
  const t = Math.max(0, simTime);
  let minutes = CLOCK_ANCHORS[CLOCK_ANCHORS.length - 1][1];

  for (let i = 0; i < CLOCK_ANCHORS.length - 1; i++) {
    const [t0, m0] = CLOCK_ANCHORS[i];
    const [t1, m1] = CLOCK_ANCHORS[i + 1];
    if (t <= t1) {
      const ratio = (t - t0) / (t1 - t0);
      minutes = m0 + ratio * (m1 - m0);
      break;
    }
  }

  const totalMins = Math.floor(minutes) % (24 * 60);
  const hh = Math.floor(totalMins / 60);
  const mm = totalMins % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function formatElapsedTime(simTime: number): string {
  const totalSec = Math.max(0, Math.floor(simTime));
  const mm = Math.floor(totalSec / 60);
  const ss = totalSec % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function computeRemainingKm(simTime: number): number {
  const t = Math.max(0, Math.min(245, simTime));
  const acts: ActId[] = [1, 2, 3, 4, 5];
  for (const actId of acts) {
    const meta = ACTS_META[actId];
    if (t <= meta.endSec) {
      const ratio = (t - meta.startSec) / Math.max(1, meta.endSec - meta.startSec);
      const km = meta.distanceStartKm + ratio * (meta.distanceEndKm - meta.distanceStartKm);
      return Math.max(0, Math.round(km * 10) / 10);
    }
  }
  return 0;
}
