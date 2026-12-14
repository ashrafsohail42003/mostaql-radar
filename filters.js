// filters.js — تطبيع النص العربي ومنطق الفلترة.
// بدون التطبيع، كلمة "تصميم" لا تطابق "التصميم"، و"إصطناعي" لا تطابق "اصطناعي".

/**
 * يطبّع النص لمقارنة متسامحة:
 * إزالة التشكيل والتطويل، توحيد الألف والياء والهاء، تحويل الأرقام العربية، وتصغير اللاتينية.
 */
export function normalizeArabic(input) {
  if (!input) return '';
  return String(input)
    // التشكيل والعلامات القرآنية والتطويل
    .replace(/[ً-ٰٟـ]/g, '')
    // توحيد الألف: أ إ آ ٱ ٲ ٳ → ا
    .replace(/[آأإاٱٲٳ]/g, 'ا')
    .replace(/ى/g, 'ي')   // ى → ي
    .replace(/ة/g, 'ه')   // ة → ه
    .replace(/ؤ/g, 'و')   // ؤ → و
    .replace(/ئ/g, 'ي')   // ئ → ي
    // الأرقام العربية-الهندية والفارسية → لاتينية
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** يحوّل نص حقل (سطر لكل كلمة، أو مفصولاً بفاصلة) إلى مصفوفة نظيفة. */
export function parseKeywordList(text) {
  if (!text) return [];
  return String(text)
    .split(/[\n،,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * يفحص مشروعاً واحداً ضد الفلاتر.
 * الاستثناء له الأولوية المطلقة. قائمة التضمين الفارغة تعني "اقبل الكل".
 * @returns {{pass:boolean, reason?:string, keyword?:string, matched?:string[]}}
 */
export function matchProject(project, settings) {
  const hay = normalizeArabic((project.title || '') + ' ' + (project.description || ''));
  if (!hay) return { pass: false, reason: 'empty' };

  const exclude = settings.excludeKeywords || [];
  for (const raw of exclude) {
    const needle = normalizeArabic(raw);
    if (needle && hay.includes(needle)) {
      return { pass: false, reason: 'excluded', keyword: raw };
    }
  }

  const include = settings.includeKeywords || [];
  if (include.length === 0) return { pass: true, matched: [] };

  const matched = include.filter((raw) => {
    const needle = normalizeArabic(raw);
    return needle && hay.includes(needle);
  });

  return matched.length
    ? { pass: true, matched }
    : { pass: false, reason: 'no-include-match' };
}
