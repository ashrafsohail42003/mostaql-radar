const $ = (id) => document.getElementById(id);
const PROJECTS_URL = 'https://mostaql.com/projects';

function timeAgo(ts) {
  if (!ts) return '';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return 'منذ لحظات';
  const min = Math.floor(sec / 60);
  if (min < 60) return min === 1 ? 'منذ دقيقة' : `منذ ${min} دقيقة`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return hr === 1 ? 'منذ ساعة' : `منذ ${hr} ساعة`;
  const d = Math.floor(hr / 24);
  return d === 1 ? 'منذ يوم' : `منذ ${d} يوم`;
}

function send(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
}

function renderStatus(status, settings) {
  const el = $('status');
  el.classList.toggle('err', !!status.lastError);
  if (status.lastError) {
    el.textContent = `لا يوجد اتصال — ${status.lastError} · آخر نجاح ${timeAgo(status.lastOkAt) || 'غير معروف'}`;
    return;
  }
  const cats = settings.categories.length ? `${settings.categories.length} تصنيف` : 'كل التصنيفات';
  const kw = settings.includeKeywords.length ? ` · ${settings.includeKeywords.length} كلمة` : '';
  el.textContent = `آخر تحديث ${timeAgo(status.lastOkAt) || '—'} · ${cats}${kw}`;
}

function renderList(recent, unread) {
  const list = $('list');
  list.innerHTML = '';
  if (!recent.length) {
    list.innerHTML = '<li class="empty">لا توجد مشاريع بعد.<br>اضغط ↻ للتحديث، أو اختر تصنيفاتك من ⚙</li>';
    return;
  }
  const unreadSet = new Set(unread);
  for (const p of recent) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = p.link;
    a.target = '_blank';
    a.rel = 'noopener';

    const t = document.createElement('div');
    t.className = 't';
    t.textContent = p.title;

    const d = document.createElement('div');
    d.className = 'd';
    d.textContent = p.description;

    const meta = document.createElement('div');
    meta.className = 'meta';
    if (unreadSet.has(p.id)) {
      const tag = document.createElement('span');
      tag.className = 'tag-new';
      tag.textContent = 'جديد';
      meta.appendChild(tag);
    }
    const when = document.createElement('span');
    when.textContent = timeAgo(p.pubTs);
    meta.appendChild(when);

    a.append(t, d, meta);
    li.appendChild(a);
    list.appendChild(li);
  }
}

async function load() {
  const state = await send({ type: 'GET_STATE' });
  if (!state || !state.ok) {
    $('status').textContent = 'تعذّر الوصول إلى خدمة الإضافة.';
    return;
  }
  renderStatus(state.status, state.settings);
  renderList(state.recent, state.unreadIds);
  // فتح النافذة = قراءة: تصفير الشارة
  if (state.unreadIds.length) await send({ type: 'CLEAR_UNREAD' });
}

$('refresh').addEventListener('click', async () => {
  const btn = $('refresh');
  btn.disabled = true;
  $('status').textContent = 'جارٍ التحديث…';
  await send({ type: 'POLL_NOW' });
  await load();
  btn.disabled = false;
});

$('settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('openMostaql').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: PROJECTS_URL });
});

load();
