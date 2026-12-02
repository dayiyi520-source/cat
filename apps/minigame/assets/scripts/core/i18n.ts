import type { Level } from './rules';

export type Language = 'en' | 'zh';
export const LANGUAGES = ['en', 'zh'] as const;

const en = {
  gameTitle: '猫咪小电工', settings: 'Settings', gameSettings: 'Game settings',
  stars: 'Total stars', workshop: 'Workshop & Tools', mute: 'Mute', unmute: 'Enable sound',
  level: 'Level', target: '3-Star', targetGoal: '3-Star Goal', moves: 'Moves', lit: 'Lit',
  undo: 'Undo', restart: 'Restart', hint: 'Hint', computing: 'Thinking', levels: 'Levels',
  levelActions: 'Level actions', loading: 'Loading', loadError: 'Artwork failed to load', retry: 'Retry',
  storageError: 'Progress cannot be saved in this browser', hintError: 'Hint unavailable. Try again.',
  backBoard: 'Back to board', close: 'Close', repairComplete: 'Repair Complete', townComplete: 'Town Restored!',
  levelNumber: 'Level {level}', thisMoves: 'Moves', best: 'Best', starUnit: 'stars',
  hintUsed: 'Hint used', tryAgain: 'Try Again', next: 'Next Level', backLevels: 'Back to Levels',
  sound: 'Game Sound', motion: 'Reduce Motion', on: 'On', off: 'Off', backGame: 'Back to Game',
  language: 'Language', initialSkin: 'Default', starPrice: '{count} stars',
  skinLocked: 'Requires {count} stars', selected: 'Selected', locked: 'Locked',
  coins: 'Power', doubleCoins: 'Bonus ×2', freeHint: 'Free hint', adFallback: 'Unavailable',
  superConduct: 'Superconduct chain',
  themeLabel: 'Theme', themeDusk: 'Dusk shift', themeMorning: 'Morning patrol', themeRain: 'Rainy night', themeFestival: 'Festival lights',
  themeStorm: 'Storm night', themeDawn: 'First light',
  houseTitle: 'Cat House', houseDesc: 'Spend power on a cosy room', houseBuy: 'Build', houseOwned: 'Built',
  houseNeed: 'Need {count} power', houseBonus: 'Daily output +{count} power',
  housePost: 'Scratching post', houseLamp: 'Floor lamp', houseFeeder: 'Auto feeder',
  houseCushion: 'Soft cushion', housePinwheel: 'Star pinwheel', houseShelf: 'Treat shelf',
  dailyBox: 'Daily chest', boxReady: 'Ready', boxClaimed: 'Claimed', boxReward: '+{power} power · shard {frag}/3', boxHint: '{frag}/3 shards',
  modes: 'Modes', campaign: '120-Level Campaign', daily: 'Daily Challenge', endless: 'Circuit Speed Run',
  start: 'Start', streak: 'Streak', stage: 'Stage', revive: 'Extra Time / Moves', endRun: 'Back to Home',
  nextStage: 'Next Stage', runOver: 'Circuit Stalled!', bestStreak: 'Best Streak', dailyDone: 'Daily Cleared',
  lostSteps: 'Out of moves', lostTime: 'Time is up', limitSteps: 'Moves', limitTime: 'Time',
  modTight: 'Tight moves', modTimed: 'Time attack', modCrowded: 'More obstacles', stageClear: 'Stage Clear!',
  shuffle: 'Shuffle', shuffleHint: 'Shuffle', shuffled: 'Board shuffled',
  ruleStreet: 'Connect power to every lamp', ruleCampus: 'Locked wires stay fixed',
  ruleStation: 'Bridges keep H & V separate', ruleSquare: 'Linked tiles turn together',
  levelLabel: 'Level {level}: {name}, {status}', boardLabel: 'Circuit board, {size} by {size}, {count} lights on',
  home: 'Home', continueLevel: 'Continue Lv.{level}', campaignDesc: '4 Districts · 120 Levels',
  endlessDesc: 'Timed Speed Run & Tools', dailyDesc: '3 Circuits · +20 Power',
  workshopDesc: 'Skins, Gear & Tools', coinPrice: '{count} power',
  needCoins: 'Need {count} power', unlocked: 'Unlocked', equip: 'Equip',
  tabBulbs: 'Bulbs', tabCatGear: 'Cat Gear', tabCatPoses: 'Poses', tabTools: 'Tools',
  victoryPose: 'Victory Pose', failPose: 'Fail Pose', setVictory: 'Set Victory', setFail: 'Set Fail',
  catHeroTitle: 'Master Whiskers', catTapTip: 'Tap cat to chat!',
  mechBridge: 'Overpass', mechLocked: 'Locked', mechLinked: 'Linked',
  mechRock: 'Rock', mechPit: 'Pit',
  toolDrill: 'Drill', toolPatch: 'Patch', toolWrench: 'Wrench',
  toolDrillTip: 'Smash a Rock into a 4-way wire',
  toolPatchTip: 'Fill a Circuit Pit into a 4-way wire',
  toolWrenchTip: 'Unlock a bolted or linked wire',
  buyTool: 'Buy +1', toolOwned: 'Owned: {count}',
  noToolLeft: 'No {tool} left — buy in Workshop',
  selectToolTarget: 'Tap a glowing target tile on the board',
  toolCancel: 'Cancel',
  progressLabel: '{done} / {total}', coinsEarned: '+{count} Power',
  reviveCost: 'Revive ({count} power)', reviveFree: 'Free Revive',
  helpTitle: 'Circuit Guide', helpBtn: 'Guide', clearedCount: 'Cleared {done}/{total}',
  helpRule1: 'Power flows from the right port; light every bulb from its bottom port.',
  helpRule2: 'Bridges keep horizontal and vertical wires insulated separately.',
  helpRule3: 'Rocks use Drill, Pits use Patch, Locked or Linked tiles use Wrench.',
  helpRule4: 'Tap Master Whiskers anytime for scene tips and cute poses!',
  leaderboard: 'Leaderboard', leaderboardTitle: 'Circuit Speed Run Ranking',
  toolOnlyEndless: 'Tactical tools can only be used in Circuit Speed Run!',
};
export type TextKey = keyof typeof en;
const zh: Record<TextKey, string> = {
  gameTitle: '猫咪小电工', settings: '设置', gameSettings: '游戏设置',
  stars: '累计星星', workshop: '工坊', mute: '静音', unmute: '开启声音',
  level: '关卡', target: '三星目标', targetGoal: '三星目标', moves: '步数', lit: '已点亮',
  undo: '撤销', restart: '重开', hint: '提示', computing: '思考中', levels: '选关',
  levelActions: '关卡操作', loading: '正在载入', loadError: '素材载入失败', retry: '重试',
  storageError: '当前环境无法保存进度', hintError: '提示暂不可用，请重试',
  backBoard: '返回棋盘', close: '关闭', repairComplete: '电路全通啦', townComplete: '全城大停电解除！',
  levelNumber: '第 {level} 关', thisMoves: '本次步数', best: '历史最佳', starUnit: '星',
  hintUsed: '已用提示', tryAgain: '再玩一次', next: '下一关', backLevels: '返回选关',
  sound: '游戏音效', motion: '减少动效', on: '开启', off: '关闭', backGame: '返回游戏',
  language: '语言切换', initialSkin: '默认样式', starPrice: '{count} 颗星',
  skinLocked: '需 {count} 颗星', selected: '使用中', locked: '未解锁',
  coins: '电量', doubleCoins: '双倍领取', freeHint: '免费提示', adFallback: '暂不可用',
  superConduct: '超导连击',
  themeLabel: '主题', themeDusk: '黄昏班', themeMorning: '清晨巡检', themeRain: '雨夜抢修', themeFestival: '节日灯会',
  themeStorm: '暴风夜', themeDawn: '破晓',
  houseTitle: '猫窝', houseDesc: '用电量布置一间温暖小屋', houseBuy: '布置', houseOwned: '已布置',
  houseNeed: '还差 {count} 电量', houseBonus: '每日产出 +{count} 电量',
  housePost: '猫抓板', houseLamp: '暖光落地灯', houseFeeder: '自动喂食器',
  houseCushion: '软垫', housePinwheel: '星空小风车', houseShelf: '鱼干罐架',
  dailyBox: '每日宝箱', boxReady: '可开启', boxClaimed: '今日已领', boxReward: '+{power} 电量 · 提示碎片 {frag}/3', boxHint: '{frag}/3 碎片',
  modes: '模式', campaign: '开始闯关', daily: '每日三关', endless: '电路速通赛',
  start: '开始', streak: '连胜', stage: '第', revive: '补充步数 / 时间', endRun: '返回首页',
  nextStage: '继续下一关', runOver: '电力中断啦', bestStreak: '最高连胜', dailyDone: '今日挑战通关',
  lostSteps: '步数已耗尽', lostTime: '时间已耗尽', limitSteps: '剩余步数', limitTime: '剩余时间',
  modTight: '步数紧张', modTimed: '限时抢修', modCrowded: '障碍加倍', stageClear: '本关过关！',
  shuffle: '重排', shuffleHint: '重排', shuffled: '线路已重排',
  ruleStreet: '旋转导线连接电源与灯泡', ruleCampus: '锁定导线不可转，可用扳手解锁',
  ruleStation: '立交桥横竖绝缘，岩石坑洼用道具打通', ruleSquare: '同组联动方块同步转，巧用扳手拆解',
  levelLabel: '第{level}关 {name}，{status}', boardLabel: '电路棋盘，{size}行{size}列，{count}盏已点亮',
  home: '首页', continueLevel: '继续第 {level} 关', campaignDesc: '萌猫电路大作战 · 120关',
  endlessDesc: '限时极速爬塔与道具连胜', dailyDesc: '每日3关 · +20电量',
  workshopDesc: '装扮与电工道具', coinPrice: '{count} 电量',
  needCoins: '还差 {count} 电量', unlocked: '已拥有', equip: '佩戴',
  tabBulbs: '灯泡', tabCatGear: '饰品', tabCatPoses: '动作', tabTools: '道具',
  victoryPose: '胜利动作', failPose: '失败动作', setVictory: '设为胜利', setFail: '设为失败',
  catHeroTitle: '橘师傅', catTapTip: '点点橘师傅互动',
  mechBridge: '立交桥', mechLocked: '锁定', mechLinked: '联动',
  mechRock: '岩石', mechPit: '坑洼',
  toolDrill: '电钻', toolPatch: '填补', toolWrench: '扳手',
  toolDrillTip: '敲碎坚固岩石，变成四向十字导线',
  toolPatchTip: '填平电路坑洼，铺设四向十字导线',
  toolWrenchTip: '解开锁定导线，或拆分联动方块',
  buyTool: '购买 +1', toolOwned: '已有 {count} 个',
  noToolLeft: '{tool}用完啦，去工坊补充吧',
  selectToolTarget: '请点击棋盘上发光的目标格',
  toolCancel: '取消',
  progressLabel: '{done} / {total}', coinsEarned: '+{count} 电量',
  reviveCost: '电量续关 ({count}电量)', reviveFree: '免费续关一次',
  helpTitle: '电工小课堂', helpBtn: '玩法', clearedCount: '已通关 {done}/{total}',
  helpRule1: '电源固定从右侧出口供电，灯泡需从底部接口通电点亮。',
  helpRule2: '立交桥横竖双层完全绝缘，两条电路互不串电。',
  helpRule3: '岩石用【电钻】敲碎，坑洼用【填补】铺平，锁定/联动用【扳手】解开。',
  helpRule4: '点击橘师傅可以互动换姿势，还能提示当前街区技巧哦！',
  leaderboard: '排行榜', leaderboardTitle: '电路速通精英榜',
  toolOnlyEndless: '战术道具仅可在【电路速通赛】中解锁使用喵！',
};
export const TEXT: Record<Language, Record<TextKey, string>> = { en, zh };
export function text(language: Language, key: TextKey, values: Record<string, string | number> = {}): string {
  return TEXT[language][key].replace(/\{(\w+)\}/g, (match, name: string) => values[name] === undefined ? match : String(values[name]));
}
export function isLanguage(value: unknown): value is Language {
  return value === 'en' || value === 'zh';
}
export const REGION_NAMES: Record<Language, readonly string[]> = {
  en: ['Street', 'Campus', 'Station', 'Square'], zh: ['街角', '校园', '车站', '广场'],
};
const AUTHORED_NAMES = [
  'First Light', 'Corner Lights', 'Alley Echoes', 'Around the Bend', 'Street-end Light',
  'Winding Path', 'Distant Glow', 'Backstreet Route', 'Home by Lamplight', 'Street Restored',
  'Classroom Ends', 'Hallway Fork', 'Playground Lights', 'Window Reading', 'Corner Classroom',
  'After School', 'Three Little Lamps', 'Campus Night', 'Crossing Paths', 'Campus Restored',
  'Next Stop: Light', 'Platform Detour', 'Signals Aligned', 'Waiting Lights', 'Service Passage',
  'Train Approaching', 'Loop Line', 'Homebound Branch', 'Four-way Crossing', 'Station Restored',
  'Morning Square', 'Fountain Sides', 'Garden Depths', 'Four Streetlights', 'Lantern Street',
  'City of Stars', 'Light Loop', 'Sea of Lights', 'Last Dark Corner', 'Every Home Alight',
] as const;
const EN_REGIONS = ['Street', 'Campus', 'Station', 'Plaza'] as const;
export const ENGLISH_LEVEL_NAMES: string[] = Array.from({ length: 120 }, (_unused, index) => {
  const region = Math.floor(index / 30);
  const slot = index % 30;
  return slot < 10 ? AUTHORED_NAMES[region * 10 + slot] : `${EN_REGIONS[region]} ${slot + 1}`;
});
export function levelName(language: Language, level: Pick<Level, 'id' | 'name'>): string {
  return language === 'en' ? ENGLISH_LEVEL_NAMES[level.id - 1] ?? level.name : level.name;
}
export const SKIN_NAMES: Record<Language, Record<string, string>> = {
  en: { sunlight: 'Sunshine', mint: 'Mint', ocean: 'Ocean', rose: 'Rose' },
  zh: { sunlight: '暖阳', mint: '薄荷', ocean: '海蓝', rose: '玫瑰' },
};

export const ACCESSORY_NAMES: Record<Language, Record<string, string>> = {
  en: { none: 'Hard Hat', goggles: 'Brass Goggles', scarf: 'Volt Scarf', cape: 'Hero Cape', crown: 'Master Crown' },
  zh: { none: '标准安全帽', goggles: '铜框护目镜', scarf: '闪电工作巾', cape: '电力小披风', crown: '首席电工冠' },
};

export const POSE_NAMES: Record<Language, Record<string, string>> = {
  en: { celebrate: 'Double Paw Cheer', idle: 'Cool Supervisor', salute: 'Cat Salute', wave: 'Lucky Paw Wave' },
  zh: { celebrate: '欢呼举爪', idle: '淡定监工', salute: '敬礼待命', wave: '招财挥爪' },
};

export const CAT_SCENE_LINES: Record<Language, readonly (readonly string[])[]> = {
  en: [
    [
      'Meow! Power exits right from the box — aim it to each lamp bottom!',
      'Streetlamps are waiting! Rotate elbows to guide the current.',
      'Purrfect! Every lit corner brings warmth back to the street.',
    ],
    [
      'Campus alert! Locked tiles stay fixed, or use a Wrench to free them!',
      'Solid rocks block paths — tap Drill to smash a 4-way shortcut!',
      'Evening bell soon — let us brighten every classroom!',
    ],
    [
      'Station Overpass! Horizontal and vertical bridge wires stay insulated!',
      'See a sunken circuit pit? Use Patch to build a 4-way junction!',
      'Trains are arriving — keep those platform signals glowing!',
    ],
    [
      'Grand Square! Linked badges turn together — or break links with Wrench!',
      'Combine Drill, Patch and Wrench for clever shortcuts, meow!',
      'Almost there! Light up the whole city square tonight!',
    ],
  ],
  zh: [
    [
      '喵呜～电源固定从右侧输出，记得对准灯泡底部的接口哦！',
      '街角路灯都在等我们点亮呢，点一点转弯导线试试！',
      '喵～每点亮一盏路灯，这条街就更温暖一点！',
    ],
    [
      '进入校园区啦！锁定导线不能旋转，急着改道可以用扳手解开哦！',
      '遇到挡路的坚固岩石？拿出电钻一键钻开四通捷径喵！',
      '晚自习要开始啦，快帮同学们把教室灯接通吧～',
    ],
    [
      '欢迎来到车站！立体立交桥的横线和竖线完全绝缘互不串电！',
      '发现电路坑洼不要慌，点击填补就能变身四向十字路口！',
      '列车快进站了，橘师傅帮你一起检查信号灯线路！',
    ],
    [
      '终极广场！联动方块同步旋转，必要时用扳手拆开联动组！',
      '电钻开石、填补修坑、扳手解锁，大人的策略谜题更有味道喵！',
      '全城万家灯火就靠你了，橘师傅为你加油打气！',
    ],
  ],
};
