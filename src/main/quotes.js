/**
 * 哥伦比娅（少女）人设台词与 DDL 提醒文案生成器。
 */

const IDLE_QUOTES = [
  '月亮在看着你哦……今天也要记得好好休息，别太勉强自己。',
  '♪ 啦啦…啦啦啦…（轻轻哼着静谧的歌谣，发间羽饰微微晃动）',
  '风声很安静呢……你要不要也停下来喝口水？',
  '我一直都在这里，只要你回头就能看见我。',
  '时间就像水波一样流淌，别让重要的约定溜走了呀。'
];

const INTERACT_QUOTES = [
  '嘘……听见了吗？时间在月光下轻轻地流淌。',
  '我的眼睛虽然合着，但你身边的每一件事，我都有认真记住。',
  '♪ 啦…啦啦…（轻声哼唱）……嗯？你刚刚在叫我吗？',
  '为什么大家总是那么着急呢？其实，慢慢把事情一件件做完也很好。',
  '无论你想做什么，我都会安静地陪在你身边的。',
  '呼……稍微有点困了呢。如果今天的工作完成了，就早点休息吧。',
  '哪怕是再小的约定，只要记在心里，就一定会发芽的。',
  '听说冬夜里如果一直盯着月亮看，会忘记时间的流逝哦……你也是吗？',
  '需要我为你提醒接下来的安排吗？右键点我就可以打开列表了。',
  '发间的小翅膀好像被风吹动了呢……今天也是温柔的一天。'
];

const RANDOM_REMINDER_TEMPLATES = [
  (title, timeText) => `「${title}」${timeText}哦，要记得提前准备呀~`,
  (title, timeText) => `悄悄提醒你一下，「${title}」目前${timeText}呢。`,
  (title, timeText) => `月光记下了你的约定：「${title}」（${timeText}）。`
];

const URGENT_24H_TEMPLATES = [
  (title, timeText) => `「${title}」${timeText}了，今天之内要多留意哦。`,
  (title, timeText) => `距离「${title}」截止${timeText}，现在开始做刚刚好。`
];

const URGENT_1H_TEMPLATES = [
  (title, timeText) => `唔……「${title}」只${timeText}了！快去处理吧！`,
  (title, timeText) => `紧急提醒：「${title}」${timeText}，可不能再拖延啦。`
];

const URGENT_15M_TEMPLATES = [
  (title, timeText) => `「${title}」${timeText}就要截止了！快点快点！`,
  (title, timeText) => `只${timeText}了！「${title}」马上就要来不及了哦！`
];

const OVERDUE_TEMPLATES = [
  (title, timeText) => `「${title}」已经${timeText}了……现在补救还来得及吗？`,
  (title, timeText) => `（轻轻戳了戳你）「${title}」${timeText}哦，记得去确认一下。`
];

const COMPLETE_TEMPLATES = [
  (title) => `辛苦了，「${title}」已经圆满画上句号了呢。`,
  (title) => `做得很棒哦~「${title}」完成了，稍微放松一下吧。`,
  (title) => `月光见证了你的努力，「${title}」已妥善收尾。`,
  (title) => `又完成了一件约定呢，「${title}」——给你一个小小的鼓励。`
];

const COMPLETE_MEMES = ['抱抱.png', '贴贴.png', '谢幕.png', '好耶.png'];
const DAY_IDLE_MEMES = ['唱歌.png', '期待.png', '思考.png', '好吃.png'];
const NIGHT_IDLE_MEMES = ['晚安.png', '困了.png', '抱抱.png'];
const URGENT_MEMES = ['思考.png', '期待.png'];
const NORMAL_DDL_MEMES = ['期待.png', '思考.png', '唱歌.png'];

/**
 * 洗牌袋（Shuffle Bag）抽取器：
 * 每轮用 Fisher-Yates 洗牌无放回抽取，确保全部候选项均匀出现；
 * 新一轮洗牌时检查首项不与上一轮末项撞车，杜绝连续重复。
 * @template T
 * @param {T[]} list
 * @returns {{ next: (avoidItem?: T) => T }}
 */
function createShufflePicker(list) {
  let bag = [];
  let lastPicked = null;

  function refill(avoidItem) {
    bag = list.slice();
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    // bag.pop() 取队尾，若队尾与上次抽取项或外部避让项相同则与袋内安全项交换
    if (bag.length > 1) {
      const top = bag[bag.length - 1];
      if (top === lastPicked || (avoidItem !== undefined && top === avoidItem)) {
        let swapIdx = bag.findIndex((item) => item !== lastPicked && item !== avoidItem);
        if (swapIdx === -1) {
          swapIdx = bag.findIndex((item) => item !== avoidItem);
        }
        if (swapIdx === -1) {
          swapIdx = 0;
        }
        [bag[swapIdx], bag[bag.length - 1]] = [bag[bag.length - 1], bag[swapIdx]];
      }
    }
  }

  return {
    next(avoidItem) {
      if (!list.length) return undefined;
      if (list.length === 1) {
        lastPicked = list[0];
        return list[0];
      }
      if (bag.length === 0) {
        refill(avoidItem);
      }
      let picked = bag.pop();
      // 若因跨池切换与外部指定项撞车，先在当前袋内换一个；若袋已空则开启新一轮并避开 avoidItem
      if (avoidItem !== undefined && picked === avoidItem) {
        const altIdx = bag.findIndex((item) => item !== avoidItem);
        if (altIdx !== -1) {
          const alt = bag.splice(altIdx, 1)[0];
          bag.unshift(picked);
          picked = alt;
        } else {
          refill(avoidItem);
          picked = bag.pop();
        }
      }
      lastPicked = picked;
      return picked;
    }
  };
}

const idleQuotePicker = createShufflePicker(IDLE_QUOTES);
const interactQuotePicker = createShufflePicker(INTERACT_QUOTES);
const randomReminderPicker = createShufflePicker(RANDOM_REMINDER_TEMPLATES);
const urgent24hPicker = createShufflePicker(URGENT_24H_TEMPLATES);
const urgent1hPicker = createShufflePicker(URGENT_1H_TEMPLATES);
const urgent15mPicker = createShufflePicker(URGENT_15M_TEMPLATES);
const overduePicker = createShufflePicker(OVERDUE_TEMPLATES);
const completeTemplatePicker = createShufflePicker(COMPLETE_TEMPLATES);

const memePickers = {
  complete: createShufflePicker(COMPLETE_MEMES),
  urgent: createShufflePicker(URGENT_MEMES),
  normal: createShufflePicker(NORMAL_DDL_MEMES),
  nightIdle: createShufflePicker(NIGHT_IDLE_MEMES),
  dayIdle: createShufflePicker(DAY_IDLE_MEMES)
};
let lastGlobalMeme = null;

/**
 * 生成闲聊彩蛋台词。
 * @returns {string}
 */
function getIdleQuote() {
  return idleQuotePicker.next();
}

/**
 * 生成左键点击互动台词（贴合哥伦比娅清冷静谧人设）。
 * @returns {string}
 */
function getInteractQuote() {
  return interactQuotePicker.next();
}

/**
 * 根据情境与当前时间挑选合适的静态表情文件名（防连续重复）。
 * @param {'idle'|'interact'|'overdue'|'urgent_15m'|'urgent_1h'|'urgent_24h'|'normal'|'complete'} kind
 * @param {number} [hour]
 * @returns {string}
 */
function pickContextMeme(kind, hour = new Date().getHours()) {
  let picker;
  if (kind === 'complete') {
    picker = memePickers.complete;
  } else if (kind === 'overdue' || kind === 'urgent_15m' || kind === 'urgent_1h') {
    picker = memePickers.urgent;
  } else if (kind === 'urgent_24h' || kind === 'normal') {
    picker = memePickers.normal;
  } else if (hour >= 23 || hour < 6) {
    picker = memePickers.nightIdle;
  } else {
    picker = memePickers.dayIdle;
  }
  const picked = picker.next(lastGlobalMeme);
  lastGlobalMeme = picked;
  return picked;
}

/**
 * 生成勾选完成 DDL 时的温柔鼓励气泡内容。
 * @param {string} title
 * @returns {{ text: string, meme: string }}
 */
function getCompleteBubble(title) {
  return {
    text: completeTemplatePicker.next()(title),
    meme: pickContextMeme('complete')
  };
}

/**
 * 根据 DDL 状态生成对应语气的提示词。
 * @param {object} evaluatedItem 经过 evaluateDeadline 处理后的对象
 * @returns {string}
 */
function getDeadlineBubbleText(evaluatedItem) {
  const { title, eval: ev } = evaluatedItem;
  const timeText = ev.countdownText;

  switch (ev.status) {
    case 'overdue':
      return overduePicker.next()(title, timeText);
    case 'urgent_15m':
      return urgent15mPicker.next()(title, timeText);
    case 'urgent_1h':
      return urgent1hPicker.next()(title, timeText);
    case 'urgent_24h':
      return urgent24hPicker.next()(title, timeText);
    default:
      return randomReminderPicker.next()(title, timeText);
  }
}

module.exports = {
  IDLE_QUOTES,
  INTERACT_QUOTES,
  createShufflePicker,
  getIdleQuote,
  getInteractQuote,
  getCompleteBubble,
  pickContextMeme,
  getDeadlineBubbleText
};
