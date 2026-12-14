import { parseKeywordList } from './filters.js';

const $ = (id) => document.getElementById(id);
const send = (message) => new Promise((r) => chrome.runtime.sendMessage(message, r));

function showMessage(text, kind) {
  const el = $('msg');
  el.textContent = text;
  el.className = 'msg ' + kind;
  el.hidden = false;
  setTimeout(() => { el.hidden = true; }, 4500);
}

function renderCategories(categories, selected) {
  const box = $('cats');
  box.innerHTML = '';
  for (const c of categories) {
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = c.slug;
    cb.checked = selected.includes(c.slug);
    const span = document.createElement('span');
    span.textContent = c.name;
    label.append(cb, span);
    box.appendChild(label);
  }
}

function collect() {
  return {
    enabled: $('enabled').checked,
    categories: [...document.querySelectorAll('#cats input:checked')].map((i) => i.value),
    includeKeywords: parseKeywordList($('include').value),
    excludeKeywords: parseKeywordList($('exclude').value),
    intervalMinutes: Number($('interval').value) || 1,
    batchThreshold: Math.min(20, Math.max(1, Number($('batch').value) || 3)),
    requireInteraction: $('requireInteraction').checked,
    showBadge: $('showBadge').checked
  };
}

async function load() {
  const state = await send({ type: 'GET_STATE' });
  if (!state || !state.ok) { showMessage('تعذّر تحميل الإعدادات.', 'err'); return; }
  const s = state.settings;
  $('enabled').checked = s.enabled;
  $('include').value = (s.includeKeywords || []).join('\n');
  $('exclude').value = (s.excludeKeywords || []).join('\n');
  $('interval').value = String(s.intervalMinutes || 1);
  $('batch').value = s.batchThreshold || 3;
  $('requireInteraction').checked = !!s.requireInteraction;
  $('showBadge').checked = !!s.showBadge;
  renderCategories(state.categories, s.categories || []);
}

$('save').addEventListener('click', async () => {
  const res = await send({ type: 'SAVE_SETTINGS', settings: collect() });
  if (res && res.ok) showMessage('تم الحفظ. الرادار يعمل بالإعدادات الجديدة من الدورة القادمة.', 'ok');
  else showMessage('فشل الحفظ: ' + ((res && res.error) || 'خطأ غير معروف'), 'err');
});

$('test').addEventListener('click', async () => {
  const btn = $('test');
  const out = $('testOut');
  btn.disabled = true;
  out.hidden = false;
  out.textContent = 'جارٍ جلب الخلاصة وقياس الفلاتر…';
  const res = await send({ type: 'TEST_FILTERS', settings: collect() });
  btn.disabled = false;

  if (!res || !res.ok) {
    out.innerHTML = '';
    const p = document.createElement('p');
    p.textContent = 'فشل الاختبار: ' + ((res && res.error) || 'خطأ غير معروف');
    out.appendChild(p);
    return;
  }

  out.innerHTML = '';
  const head = document.createElement('p');
  head.innerHTML = `وصل <strong>${res.total}</strong> مشروعاً في الخلاصة، ` +
    `ونجا <span class="big">${res.passed}</span> من الفلاتر` +
    (res.excluded ? ` (استُبعد ${res.excluded} بكلمات الاستثناء)` : '') + '.';
  out.appendChild(head);

  const hits = Object.entries(res.keywordHits || {});
  if (hits.length) {
    const p = document.createElement('p');
    p.textContent = 'الكلمات التي طابقت: ' + hits.map(([k, n]) => `${k} (${n})`).join(' · ');
    out.appendChild(p);
  }

  if (res.sample && res.sample.length) {
    const p = document.createElement('p');
    p.textContent = 'أمثلة لما سيصلك:';
    out.appendChild(p);
    const ul = document.createElement('ul');
    res.sample.forEach((t) => {
      const li = document.createElement('li');
      li.textContent = t;
      ul.appendChild(li);
    });
    out.appendChild(ul);
  } else if (res.passed === 0) {
    const p = document.createElement('p');
    p.textContent = 'لم ينجُ أي مشروع. وسّع التصنيفات أو قلّل كلمات التنبيه.';
    out.appendChild(p);
  }
});

$('reset').addEventListener('click', async () => {
  const res = await send({ type: 'RESET_HISTORY' });
  if (res && res.ok) {
    showMessage('تم تصفير السجل. أُعيد تسجيل المشاريع الحالية كمقروءة دون إشعار، والتنبيه يبدأ من المشروع القادم.', 'ok');
  } else {
    showMessage('فشل التصفير: ' + ((res && res.error) || 'خطأ غير معروف'), 'err');
  }
});

load();
