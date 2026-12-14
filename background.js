// background.js — عقل الإضافة: المؤقّت، الجلب، منع التكرار، الإشعارات.
import { parseFeed } from './parser.js';
import { matchProject } from './filters.js';

const FEED_URL = 'https://mostaql.com/rss';
const ALARM_NAME = 'poll';
const MAX_SEEN = 500;          // سقف أرقام المشاريع المحفوظة
const MAX_RECENT = 30;         // ما تعرضه النافذة المنبثقة
const MAX_CLICK_TARGETS = 200;
const FETCH_TIMEOUT_MS = 10000;
const BACKOFF_AFTER_FAILURES = 3;
const BACKOFF_MINUTES = 5;

// التصنيفات — سلاگات محققة فعلياً من صفحات مستقل
export const CATEGORIES = [
  { slug: 'business', name: 'أعمال وخدمات استشارية' },
  { slug: 'development', name: 'برمجة وتطوير المواقع والتطبيقات' },
  { slug: 'ai-machine-learning', name: 'ذكاء اصطناعي وتعلم الآلة' },
  { slug: 'engineering-architecture', name: 'هندسة وعمارة وتصميم داخلي' },
  { slug: 'design', name: 'تصميم وفيديو وصوت' },
  { slug: 'marketing', name: 'تسويق ومبيعات' },
  { slug: 'writing-translation', name: 'كتابة وترجمة' },
  { slug: 'support', name: 'دعم ومساعدة' },
  { slug: 'training', name: 'تدريب وتعليم عن بعد' }
];

const DEFAULT_SETTINGS = {
  enabled: true,
  categories: ['development', 'ai-machine-learning'],
  includeKeywords: [],
  excludeKeywords: [],
  intervalMinutes: 1,
  batchThreshold: 3,
  requireInteraction: false,
  showBadge: true
};

const DEFAULT_STATUS = {
  bootstrapped: false,
  lastOkAt: 0,
  lastErrorAt: 0,
  lastError: null,
  lastCount: 0,
  consecutiveFailures: 0,
  backoffActive: false,
  totalNotified: 0
};

/* ───────────────────────────── التخزين ───────────────────────────── */

async function readState() {
  const raw = await chrome.storage.local.get(['settings', 'status', 'seenIds', 'recent', 'unreadIds']);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
    status: { ...DEFAULT_STATUS, ...(raw.status || {}) },
    seenIds: Array.isArray(raw.seenIds) ? raw.seenIds : [],
    recent: Array.isArray(raw.recent) ? raw.recent : [],
    unreadIds: Array.isArray(raw.unreadIds) ? raw.unreadIds : []
  };
}

async function patchStatus(patch) {
  const { status } = await readState();
  const next = { ...status, ...patch };
  await chrome.storage.local.set({ status: next });
  return next;
}

/* ───────────────────────────── الشبكة ───────────────────────────── */

export function buildFeedUrl(categories) {
  const valid = (categories || []).filter((c) => CATEGORIES.some((x) => x.slug === c));
  if (!valid.length) return FEED_URL;             // كل التصنيفات
  return `${FEED_URL}?category=${valid.join(',')}`;
}

async function fetchFeed(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      credentials: 'omit'   // لا كوكيز: لا يلمس جلستك ولا يحتاج تسجيل دخول
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    if (!/<rss|<channel/i.test(text)) throw new Error('رد غير متوقع من الخلاصة');
    return parseFeed(text);
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('انتهت المهلة (10 ثوان)');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* ───────────────────────────── المؤقّت ───────────────────────────── */

async function scheduleAlarm(overrideMinutes) {
  const { settings } = await readState();
  const minutes = overrideMinutes || Math.max(1, Number(settings.intervalMinutes) || 1);
  await chrome.alarms.clear(ALARM_NAME);
  await chrome.alarms.create(ALARM_NAME, {
    periodInMinutes: minutes,
    delayInMinutes: Math.min(minutes, 1)
  });
}

/* ───────────────────────────── الإشعارات ───────────────────────────── */

function truncate(text, max) {
  if (!text) return '';
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;
}

async function rememberClickTarget(notificationId, url) {
  const { clickTargets = {} } = await chrome.storage.local.get('clickTargets');
  clickTargets[notificationId] = url;
  const keys = Object.keys(clickTargets);
  if (keys.length > MAX_CLICK_TARGETS) {
    keys.slice(0, keys.length - MAX_CLICK_TARGETS).forEach((k) => delete clickTargets[k]);
  }
  await chrome.storage.local.set({ clickTargets });
}

const ICON = () => chrome.runtime.getURL('icons/icon128.png');

async function notifyProjects(projects, settings) {
  if (!projects.length) return;

  // تجميع ذكي: فوق الحد → إشعار ملخّص واحد بدل سيل إشعارات
  if (projects.length > Math.max(1, Number(settings.batchThreshold) || 3)) {
    const id = 'batch:' + Date.now();
    await chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: ICON(),
      title: `${projects.length} مشاريع جديدة على مستقل`,
      message: projects.slice(0, 4).map((p) => '• ' + truncate(p.title, 60)).join('\n'),
      contextMessage: 'رادار مستقل',
      requireInteraction: !!settings.requireInteraction,
      priority: 2
    });
    await rememberClickTarget(id, 'https://mostaql.com/projects');
    return;
  }

  for (const project of projects) {
    const id = 'proj:' + project.id;
    await chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: ICON(),
      title: truncate(project.title, 90) || 'مشروع جديد على مستقل',
      message: truncate(project.description, 200) || 'اضغط لعرض تفاصيل المشروع.',
      contextMessage: 'رادار مستقل',
      requireInteraction: !!settings.requireInteraction,
      priority: 2
    });
    await rememberClickTarget(id, project.link);
  }
}

async function updateBadge() {
  const { settings, unreadIds } = await readState();
  const n = unreadIds.length;
  if (!settings.showBadge || !n) {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }
  await chrome.action.setBadgeText({ text: n > 99 ? '99+' : String(n) });
  await chrome.action.setBadgeBackgroundColor({ color: '#c0392b' });
}

async function clearUnread() {
  await chrome.storage.local.set({ unreadIds: [] });
  await updateBadge();
}

/* ───────────────────────────── الدورة الأساسية ───────────────────────────── */

/**
 * @param {{silent?:boolean, manual?:boolean}} opts
 *   silent: يسجّل كل الموجود كمقروء دون إشعار (أول تشغيل / إعادة تهيئة).
 */
async function poll(opts = {}) {
  const { silent = false, manual = false } = opts;
  const state = await readState();
  const { settings } = state;

  if (!settings.enabled && !manual) return { ok: false, reason: 'disabled' };

  let items;
  try {
    items = await fetchFeed(buildFeedUrl(settings.categories));
  } catch (err) {
    // فشل الشبكة: لا يُحدَّث seenIds إطلاقاً، فلا يُفقد أي مشروع
    const status = await patchStatus({
      lastError: String(err.message || err),
      lastErrorAt: Date.now(),
      consecutiveFailures: state.status.consecutiveFailures + 1
    });
    if (status.consecutiveFailures >= BACKOFF_AFTER_FAILURES && !status.backoffActive) {
      await patchStatus({ backoffActive: true });
      await scheduleAlarm(BACKOFF_MINUTES);
    }
    return { ok: false, error: status.lastError };
  }

  const seen = new Set(state.seenIds);
  const fresh = items.filter((it) => !seen.has(it.id));

  // قائمة العرض في النافذة: دائماً أحدث ما في الخلاصة
  const recent = items.slice(0, MAX_RECENT);

  // ترتيب زمني تصاعدي حتى تصل الإشعارات بترتيب النشر
  const freshAsc = [...fresh].sort((a, b) => a.pubTs - b.pubTs);

  let matched = [];
  if (!silent) {
    matched = freshAsc.filter((p) => matchProject(p, settings).pass);
  }

  // كل الجديد يُعلَّم كمقروء — حتى ما رفضته الفلاتر — حتى لا يعود لاحقاً عند تغيير الفلاتر
  const nextSeen = [...state.seenIds, ...fresh.map((p) => p.id)].slice(-MAX_SEEN);
  const nextUnread = silent
    ? state.unreadIds
    : [...new Set([...state.unreadIds, ...matched.map((p) => p.id)])].slice(-MAX_SEEN);

  await chrome.storage.local.set({ seenIds: nextSeen, recent, unreadIds: nextUnread });

  if (!silent && matched.length) {
    await notifyProjects(matched, settings);
  }

  const wasBackoff = state.status.backoffActive;
  await patchStatus({
    bootstrapped: true,
    lastOkAt: Date.now(),
    lastError: null,
    lastCount: items.length,
    consecutiveFailures: 0,
    backoffActive: false,
    totalNotified: state.status.totalNotified + matched.length
  });
  if (wasBackoff) await scheduleAlarm();   // العودة للوتيرة الطبيعية فور أول نجاح

  await updateBadge();
  return { ok: true, total: items.length, fresh: fresh.length, notified: matched.length, silent };
}

/** تشغيل تجريبي: يقيس الفلاتر على الخلاصة الحالية دون إشعار ودون تعليم أي شيء كمقروء. */
async function testRun(candidateSettings) {
  const { settings } = await readState();
  const merged = { ...settings, ...(candidateSettings || {}) };
  let items;
  try {
    items = await fetchFeed(buildFeedUrl(merged.categories));
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
  const results = items.map((p) => ({ project: p, verdict: matchProject(p, merged) }));
  const passed = results.filter((r) => r.verdict.pass);
  const keywordHits = {};
  passed.forEach((r) => (r.verdict.matched || []).forEach((k) => {
    keywordHits[k] = (keywordHits[k] || 0) + 1;
  }));
  return {
    ok: true,
    total: items.length,
    passed: passed.length,
    excluded: results.filter((r) => r.verdict.reason === 'excluded').length,
    keywordHits,
    sample: passed.slice(0, 5).map((r) => r.project.title)
  };
}

async function resetHistory() {
  await chrome.storage.local.set({ seenIds: [], unreadIds: [], recent: [] });
  await patchStatus({ bootstrapped: false, totalNotified: 0 });
  const result = await poll({ silent: true, manual: true });
  return result;
}

/* ───────────────────────────── الأحداث ───────────────────────────── */

chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await readState();
  await chrome.storage.local.set({ settings });
  await scheduleAlarm();
  // أول تشغيل صامت: الخلاصة فيها 20 مشروعاً قائماً — لا يصحّ الإشعار عنها
  await poll({ silent: true, manual: true });
});

chrome.runtime.onStartup.addListener(async () => {
  await scheduleAlarm();
  const { status } = await readState();
  await poll({ silent: !status.bootstrapped });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  readState().then(({ status }) => poll({ silent: !status.bootstrapped }));
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  const { clickTargets = {} } = await chrome.storage.local.get('clickTargets');
  const url = clickTargets[notificationId] || 'https://mostaql.com/projects';
  await chrome.tabs.create({ url });
  await chrome.notifications.clear(notificationId);
  delete clickTargets[notificationId];
  await chrome.storage.local.set({ clickTargets });
  await clearUnread();
});

chrome.notifications.onClosed.addListener(async (notificationId) => {
  const { clickTargets = {} } = await chrome.storage.local.get('clickTargets');
  if (clickTargets[notificationId]) {
    delete clickTargets[notificationId];
    await chrome.storage.local.set({ clickTargets });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  (async () => {
    try {
      switch (message && message.type) {
        case 'GET_STATE':
          respond({ ok: true, ...(await readState()), categories: CATEGORIES });
          break;
        case 'POLL_NOW':
          respond(await poll({ manual: true }));
          break;
        case 'TEST_FILTERS':
          respond(await testRun(message.settings));
          break;
        case 'SAVE_SETTINGS': {
          const { settings } = await readState();
          const next = { ...settings, ...(message.settings || {}) };
          await chrome.storage.local.set({ settings: next });
          await scheduleAlarm();
          await updateBadge();
          respond({ ok: true, settings: next });
          break;
        }
        case 'CLEAR_UNREAD':
          await clearUnread();
          respond({ ok: true });
          break;
        case 'RESET_HISTORY':
          respond(await resetHistory());
          break;
        default:
          respond({ ok: false, error: 'رسالة غير معروفة' });
      }
    } catch (err) {
      respond({ ok: false, error: String(err.message || err) });
    }
  })();
  return true;   // رد غير متزامن
});
