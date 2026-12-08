// يُهيّئ ملفات التطبيق لتعمل على متصفح النظام القديم (Android System WebView)
// في الشاشات الذكية مثل CLEVERMAX TE8631 (أندرويد 12)، وعلى الشاشات الكبيرة 4K.
// الاستعمال: node oldwebview.mjs <مجلد أو ملف> [...]
// - يخفض صياغة JavaScript إلى Chrome 80 (??= و static {} والحقول الخاصة...)
// - يضيف بدائل للدوال الحديثة (structuredClone و .at و findLast و Promise.withResolvers...)
// - يضيف بدائل CSS (dvh ← vh، color-mix ← لون ثابت، inset والتداخل)
// - يكبّر الواجهة على شاشات 4K التي تعرض عرضًا أكبر من 2300 نقطة
// - يعرض رسالة واضحة بإصدار المتصفح إن تعطل التشغيل
// تشغيله مرة ثانية على الملفات نفسها لا يضر.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, 'package.json'));
const esbuild = require('esbuild');
const TARGET = 'chrome80';
const SKIP = new Set(['node_modules', '.git', 'books', 'fonts', 'cmaps', 'standard_fonts']);

const POLY = [
  'actual/array/at', 'actual/string/at', 'actual/typed-array/at', 'actual/object/has-own',
  'actual/array/find-last', 'actual/array/find-last-index', 'actual/typed-array/find-last',
  'actual/array/to-sorted', 'actual/array/to-reversed', 'actual/array/to-spliced', 'actual/array/with',
  'actual/typed-array/to-sorted', 'actual/typed-array/to-reversed', 'actual/typed-array/with',
  'actual/promise/with-resolvers', 'actual/promise/all-settled', 'actual/promise/any',
  'actual/structured-clone', 'actual/string/replace-all', 'actual/string/is-well-formed',
  'actual/string/to-well-formed', 'actual/object/group-by', 'actual/map/group-by',
  'actual/array/flat', 'actual/array/flat-map', 'actual/object/from-entries', 'actual/global-this',
  'actual/array/from-async', 'actual/set', 'full/typed-array/from-base64', 'full/typed-array/to-base64',
  'actual/aggregate-error', 'actual/queue-microtask',
];

let polyCode = null;
function polyfills() {
  if (polyCode) return polyCode;
  const entry = POLY.map(p => `import 'core-js/${p}';`).join('\n');
  const r = esbuild.buildSync({
    stdin: { contents: entry, resolveDir: HERE }, bundle: true, minify: true,
    format: 'iife', target: 'es2015', write: false, legalComments: 'none',
  });
  polyCode = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  return polyCode;
}

// يعمل قبل أي سطر من التطبيق؛ مكتوب بصياغة قديمة عمدًا
const BOOT = `(function(){var ua=navigator.userAgent,m=ua.match(/Chrome\\/(\\d+)/),v=m?+m[1]:0,t0=Date.now(),de=document.documentElement;window.__chromeMajor=v;
try{var big=/Android/.test(ua)&&window.top===window&&Math.max(screen.width,screen.height)>=2300;if(big){var mv=document.querySelector('meta[name=viewport]');if(!mv){mv=document.createElement('meta');mv.name='viewport';document.head.appendChild(mv);}mv.setAttribute('content','width=1920, user-scalable=no, viewport-fit=cover');}
var coarse=window.matchMedia&&matchMedia('(pointer:coarse)').matches;if((big||Math.max(screen.width,screen.height)>=1500)&&coarse)de.className+=' board';}catch(e){}
var shown=0;function show(msg){if(shown++)return;var go=function(){var d=document.createElement('div');d.setAttribute('dir','rtl');d.style.cssText='position:fixed;left:10px;right:10px;bottom:10px;z-index:2147483647;background:#7a1f1f;color:#fff;font:16px/1.7 sans-serif;padding:12px 16px;border-radius:12px;text-align:right;box-shadow:0 8px 30px rgba(0,0,0,.4)';
d.innerHTML='<b>تعذّر تشغيل جزء من التطبيق على هذا الجهاز.</b><br>إصدار متصفح النظام (WebView): '+(v||'غير معروف')+(v&&v<91?' (قديم؛ حدّث «Android System WebView» من متجر الشاشة أو إعداداتها)':'')+'<br><small style="opacity:.8;direction:ltr;display:block;text-align:left">'+String(msg).replace(/</g,'&lt;').slice(0,300)+'</small><small>المس الرسالة لإخفائها.</small>';
d.onclick=function(){d.parentNode&&d.parentNode.removeChild(d)};(document.body||de).appendChild(d)};document.body?go():document.addEventListener('DOMContentLoaded',go)}
window.__compatShow=show;
window.addEventListener('error',function(e){if(Date.now()-t0<20000&&e&&e.message&&!/ResizeObserver|Script error/.test(e.message))show(e.message+' @ '+String(e.filename||'').split('/').pop()+':'+(e.lineno||''))});
window.addEventListener('unhandledrejection',function(e){var r=e&&e.reason;if(Date.now()-t0<20000&&r&&(r instanceof SyntaxError||r instanceof TypeError))show(String(r&&r.stack||r))});
if(v&&v<80)show('Chrome '+v);})();`;

// ---------- CSS ----------
function splitTop(s) {
  const out = []; let d = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') d++; else if (ch === ')') d--;
    if (ch === ',' && d === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim()); return out;
}
function hex(c) {
  let m = c.match(/^#([0-9a-f]{3,8})$/i); if (!m) return null; let h = m[1];
  if (h.length <= 4) h = h.split('').map(x => x + x).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function approxMix(args) {
  const parts = splitTop(args).slice(1).map(p => {
    const m = p.match(/^(.*?)(?:\s+(\d+(?:\.\d+)?)%)?$/); return { c: m[1].trim(), p: m[2] != null ? +m[2] : null };
  });
  if (parts.length < 2) return parts[0] ? parts[0].c : 'transparent';
  let [a, b] = parts;
  if (a.p == null && b.p == null) a.p = 50;
  if (a.p == null) a.p = 100 - b.p;
  const pa = a.p / 100;
  if (/^transparent$/i.test(b.c)) {
    const h = hex(a.c);
    return h ? `rgba(${h.join(',')},${+pa.toFixed(3)})` : `rgba(127,127,127,${+(pa * 0.6).toFixed(3)})`;
  }
  const ha = hex(a.c), hb = hex(b.c);
  if (ha && hb) return '#' + ha.map((x, i) => Math.round(x * pa + hb[i] * (1 - pa)).toString(16).padStart(2, '0')).join('');
  if (/currentcolor/i.test(a.c) && hb) return `rgba(${hb.join(',')},1)`;
  return pa >= 0.5 ? a.c : b.c;
}
function replaceMix(v) {
  let i;
  while ((i = v.indexOf('color-mix(')) >= 0) {
    let d = 0, j = i + 9;
    for (; j < v.length; j++) { if (v[j] === '(') d++; else if (v[j] === ')') { d--; if (d === 0) break; } }
    v = v.slice(0, i) + approxMix(v.slice(i + 10, j)) + v.slice(j + 1);
  }
  return v;
}
// الخصائص المنطقية (Chrome 87+): بديل فيزيائي قبلها، والتطبيقات عربية من اليمين
function logicalFallback(prop, val) {
  const v = []; { let d = 0, cur = '';
    for (const ch of val.replace(/\s*!important/, '').trim()) {
      if (ch === '(') d++; else if (ch === ')') d--;
      if (/\s/.test(ch) && d === 0) { if (cur) v.push(cur); cur = ''; } else cur += ch;
    } if (cur) v.push(cur); }
  const imp = /!important/.test(val) ? '!important' : '';
  const a = v[0], b = v[1] ?? v[0];
  const m = prop.match(/^(inset|margin|padding|border)-(inline|block)(?:-(start|end))?(-width|-color|-style)?$/);
  if (!m) return null;
  const [, base, axis, edge, sub = ''] = m;
  const sides = axis === 'inline' ? ['right', 'left'] : ['top', 'bottom'];
  const name = s => (base === 'inset' ? s : `${base}-${s}${sub}`);
  if (edge) return `${name(edge === 'start' ? sides[0] : sides[1])}:${val.trim()}`;
  return `${name(sides[0])}:${a}${imp};${name(sides[1])}:${b}${imp}`;
}
function cssFallbacks(css) {
  css = css.replace(/([{;]\s*)((?:inset|margin|padding|border)-(?:inline|block)(?:-start|-end)?(?:-width|-color|-style)?)\s*:\s*([^;{}]+)(?=[;}])/gi,
    (all, pre, prop, val) => { const fb = logicalFallback(prop.toLowerCase(), val); return fb ? `${pre}${fb};${prop}:${val}` : all; });
  return css.replace(/([{;]\s*)([-a-z]+)\s*:\s*([^;{}]*?(?:color-mix\(|\d(?:dvh|svh|lvh|dvw|svw|lvw)\b)[^;{}]*)(?=[;}])/gi,
    (all, pre, prop, val) => {
      const fb = replaceMix(val.replace(/(\d)[dsl]v([hw])\b/g, '$1v$2'));
      return fb === val ? all : `${pre}${prop}:${fb};${prop}:${val}`;
    });
}
function cssCompat(css, name) {
  if (css.includes('/*compat*/')) return css;
  let out = css;
  try { out = esbuild.transformSync(css, { loader: 'css', target: TARGET, charset: 'utf8', logLevel: 'silent' }).code; }
  catch (e) { console.warn('  CSS كما هو:', name, e.message.split('\n')[0]); }
  return '/*compat*/' + cssFallbacks(out);
}

// ---------- JS ----------
function jsCompat(code, name) {
  try { return esbuild.transformSync(code, { loader: 'js', target: TARGET, charset: 'utf8', logLevel: 'silent' }).code; }
  catch (e) { console.warn('  JS كما هو:', name, e.message.split('\n')[0]); return code; }
}

// ---------- HTML ----------
function htmlCompat(html, name) {
  html = html.replace(/<style([^>]*)>([\s\S]*?)<\/style>/gi, (all, attrs, css) =>
    /fontsEmbed/.test(attrs) || css.length < 4 ? all : `<style${attrs}>${cssCompat(css, name)}</style>`);
  html = html.replace(/<script([^>]*)>([\s\S]*?)<\/script>/gi, (all, attrs, js) => {
    if (/\bsrc=|data-compat/.test(attrs) || !js.trim()) return all;
    const t = (attrs.match(/type=["']?([^"'\s>]+)/i) || [])[1];
    if (t && !/^(module|text\/javascript|application\/javascript)$/i.test(t)) return all;
    return `<script${attrs}>${jsCompat(js, name).replace(/<\/script/gi, '<\\/script')}</script>`;
  });
  if (!html.includes('data-compat="boot"')) {
    const tag = `<script data-compat="poly">${polyfills()}</script><script data-compat="boot">${BOOT}</script>`;
    const vp = html.match(/<meta[^>]+name=["']?viewport[^>]*>/i);
    if (vp) html = html.replace(vp[0], () => vp[0] + tag);
    else if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + tag);
    else html = tag + html;
  }
  return html;
}

function processFile(f) {
  const ext = path.extname(f).toLowerCase();
  if (!['.html', '.htm', '.js', '.mjs', '.css'].includes(ext)) return 0;
  const src = fs.readFileSync(f, 'utf8');
  const out = ext === '.css' ? cssCompat(src, f) : ext.startsWith('.htm') ? htmlCompat(src, f) : jsCompat(src, f);
  if (out !== src) { fs.writeFileSync(f, out); return 1; }
  return 0;
}
function walk(p) {
  const st = fs.statSync(p); if (st.isFile()) return processFile(p);
  let n = 0;
  for (const e of fs.readdirSync(p)) { if (!SKIP.has(e) && !e.startsWith('.')) n += walk(path.join(p, e)); }
  return n;
}
let total = 0;
for (const p of process.argv.slice(2)) total += walk(p);
console.log(`oldwebview: ${total} ملف هُيّئ لـ ${TARGET}`);
