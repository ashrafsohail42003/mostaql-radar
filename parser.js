// parser.js — محلّل RSS مخصّص لخلاصة مستقل.
// السبب: DOMParser غير متوفر داخل service worker في Manifest V3،
// ومكتبات XML الخارجية ثقيلة بلا داعٍ لخلاصة بأربعة حقول ثابتة.

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  middot: '·', bull: '•', deg: '°', copy: '©', reg: '®', trade: '™',
  euro: '€', pound: '£', times: '×', divide: '÷', shy: '', zwnj: '‌'
};

/** يفك ترميز الكيانات الاسمية والرقمية (مهم جداً للنص العربي: &#1575; ...). */
export function decodeEntities(str) {
  if (!str) return '';
  return str.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (full, body) => {
    if (body[0] === '#') {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const code = parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10FFFF) return full;
      try { return String.fromCodePoint(code); } catch { return full; }
    }
    const key = body.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key)
      ? NAMED_ENTITIES[key] : full;
  });
}

/** يزيل وسوم HTML ويطوي المسافات. */
export function stripTags(str) {
  if (!str) return '';
  return str
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6])>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function unwrapCdata(value) {
  const m = value.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return m ? m[1] : value;
}

function readTag(block, name) {
  const re = new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + name + '\\s*>', 'i');
  const m = block.match(re);
  if (!m) return '';
  return unwrapCdata(m[1]).trim();
}

/** ينظّف حقلاً نصياً: فك ترميز ← إزالة وسوم ← فك ترميز مرة ثانية (لحالة &amp;lt;). */
function cleanText(raw) {
  return stripTags(decodeEntities(stripTags(decodeEntities(raw))));
}

/** يستخرج رقم المشروع من الرابط — المعرّف الفريد المستخدم لمنع تكرار الإشعار. */
export function extractId(link) {
  if (!link) return null;
  const go = link.match(/\/go\/(\d+)/);
  if (go) return go[1];
  const proj = link.match(/\/project\/(\d+)/);
  if (proj) return proj[1];
  return null;
}

/**
 * يحلّل نص الخلاصة ويعيد مصفوفة مشاريع مرتّبة من الأحدث إلى الأقدم.
 * @returns {{id:string,title:string,link:string,description:string,pubDate:string,pubTs:number}[]}
 */
export function parseFeed(xmlText) {
  if (!xmlText || typeof xmlText !== 'string') return [];
  const out = [];
  const itemRe = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item\s*>/gi;
  let m;
  while ((m = itemRe.exec(xmlText)) !== null) {
    const block = m[1];
    const link = cleanText(readTag(block, 'link'));
    const id = extractId(link) || cleanText(readTag(block, 'guid')) || null;
    if (!id) continue;
    const pubDate = cleanText(readTag(block, 'pubDate'));
    const parsed = pubDate ? Date.parse(pubDate) : NaN;
    out.push({
      id: String(id),
      title: cleanText(readTag(block, 'title')),
      link: link || ('https://mostaql.com/go/' + id),
      description: cleanText(readTag(block, 'description')),
      pubDate,
      pubTs: Number.isFinite(parsed) ? parsed : 0
    });
  }
  out.sort((a, b) => b.pubTs - a.pubTs);
  return out;
}
