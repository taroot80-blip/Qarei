/* «قارئي» — قارئ ومحرر بسيط لملفات وورد (DOCX) وPDF */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var A = window.QariAndroid || null;
  var LIB = new URL('lib/', location.href).href;

  // ---------- الحالة ----------
  var S = {
    kind: null,        // 'pdf' | 'docx'
    name: '',          // الاسم بلا امتداد
    id: null,          // معرّف الملف في «آخر الملفات»
    bytes: null,       // بايتات PDF الحالية
    pdf: null,         // مستند pdf.js
    zoom: 1,
    dirty: false,
    editing: false,
    undo: [],          // نسخ PDF السابقة للتراجع
    encrypted: false,
  };

  // ---------- أدوات صغيرة ----------
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  var toastT;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }
  function busy(msg) { $('#busyMsg').textContent = msg || 'لحظة…'; $('#busy').hidden = false; }
  function idle() { $('#busy').hidden = true; }
  function loadScript(src) {
    return new Promise(function (ok, no) {
      if (document.querySelector('script[data-src="' + src + '"]')) return ok();
      var s = el('script', { src: LIB + src, 'data-src': src });
      s.onload = ok; s.onerror = function () { no(new Error('تعذّر تحميل ' + src)); };
      document.head.appendChild(s);
    });
  }
  function readFile(f) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function () { ok(new Uint8Array(r.result)); };
      r.onerror = function () { no(r.error); };
      r.readAsArrayBuffer(f);
    });
  }
  function readDataURL(f) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function () { ok(r.result); }; r.onerror = function () { no(r.error); };
      r.readAsDataURL(f);
    });
  }
  function loadImg(src) {
    return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = src; });
  }
  function b64(u8) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }
  function kindOf(name, u8) {
    if (u8 && u8.length > 4) {
      if (u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46) return 'pdf';
      if (u8[0] === 0x50 && u8[1] === 0x4b) return 'docx';
      if (u8[0] === 0xd0 && u8[1] === 0xcf) return 'doc';
    }
    var m = /\.([a-z0-9]+)$/i.exec(name || '');
    return m ? m[1].toLowerCase() : '';
  }
  function stripExt(n) { return (n || 'ملف').replace(/\.(pdf|docx|doc)$/i, '').trim() || 'ملف'; }
  function cleanName(n) { return n.replace(/[\\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function fmtSize(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(n / 1024)) + ' ك.ب'; }
  function fmtDate(t) {
    try { return new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(t)); }
    catch (e) { return new Date(t).toLocaleString(); }
  }
  function isRTL(text) {
    var m = /[A-Za-z֐-ࣿיִ-﷿ﹰ-﻿]/.exec(text || '');
    return !m || /[֐-ࣿיִ-﷿ﹰ-﻿]/.test(m[0]);
  }

  // ---------- النوافذ ----------
  var sheetResolve = null;
  function sheet(title, body, btns) {
    return new Promise(function (ok) {
      sheetResolve = ok;
      $('#sheetTitle').textContent = title;
      var b = $('#sheetBody'); b.innerHTML = '';
      if (typeof body === 'string') b.appendChild(el('p', { text: body })); else if (body) b.appendChild(body);
      var bb = $('#sheetBtns'); bb.innerHTML = '';
      btns.forEach(function (x) {
        bb.appendChild(el('button', { class: 'btn ' + (x.cls || 'btn-ghost'), text: x.label, onclick: function () { closeSheet(x.val); } }));
      });
      $('#sheet').hidden = false;
      var f = b.querySelector('input,textarea');
      if (f) setTimeout(function () { f.focus(); if (f.select && f.tagName === 'INPUT') f.select(); }, 250);
    });
  }
  function closeSheet(v) {
    $('#sheet').hidden = true;
    var r = sheetResolve; sheetResolve = null;
    if (r) r(v);
  }
  $('#sheet').addEventListener('click', function (e) { if (e.target.id === 'sheet') closeSheet(null); });

  // ---------- «آخر الملفات» في IndexedDB ----------
  var dbp = null;
  function db() {
    if (!dbp) dbp = new Promise(function (ok, no) {
      var r = indexedDB.open('qari', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('files', { keyPath: 'id' }); };
      r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); };
    });
    return dbp;
  }
  function tx(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (ok, no) {
        var t = d.transaction('files', mode), st = t.objectStore('files'), res;
        res = fn(st);
        t.oncomplete = function () { ok(res && res.result !== undefined ? res.result : res); };
        t.onerror = function () { no(t.error); };
      });
    });
  }
  function recentAll() { return tx('readonly', function (s) { return s.getAll(); }).then(function (a) { return (a || []).sort(function (x, y) { return y.time - x.time; }); }).catch(function () { return []; }); }
  function recentPut(rec) {
    if (rec.data && rec.data.byteLength > 60 * 1048576) rec.data = null; // الضخم لا يُحفظ نسخة منه
    return tx('readwrite', function (s) { s.put(rec); }).then(trimRecent).catch(function () {});
  }
  function recentDel(id) { return tx('readwrite', function (s) { s.delete(id); }).catch(function () {}); }
  function trimRecent() {
    return recentAll().then(function (a) { a.slice(15).forEach(function (r) { recentDel(r.id); }); });
  }
  function recentGet(id) { return tx('readonly', function (s) { return s.get(id); }); }

  function renderRecent() {
    recentAll().then(function (list) {
      var ul = $('#recentList'); ul.innerHTML = '';
      $('#recentEmpty').hidden = list.length > 0;
      list.forEach(function (r, i) {
        var li = el('li', { class: 'recent-item' });
        li.style.animationDelay = (i * 45) + 'ms';
        li.appendChild(el('button', { class: 'recent-open', onclick: function () { openRecent(r.id); } }, [
          el('span', { class: 'kind ' + r.kind, text: r.kind === 'pdf' ? 'PDF' : 'W' }),
          el('span', { class: 'recent-meta' }, [
            el('span', { class: 'recent-name', text: r.name + '.' + r.kind }),
            el('span', { class: 'recent-sub', text: fmtDate(r.time) + ' · ' + fmtSize(r.size || 0) }),
          ]),
        ]));
        var del = el('button', { class: 'icon-btn recent-del', 'aria-label': 'إزالة من القائمة', onclick: function () {
          recentDel(r.id).then(renderRecent); toast('أُزيل من القائمة، والملف الأصلي باقٍ في هاتفك');
        } });
        del.innerHTML = '<svg><use href="#i-x"/></svg>';
        li.appendChild(del);
        ul.appendChild(li);
      });
    });
  }
  function openRecent(id) {
    recentGet(id).then(function (r) {
      if (!r || !r.data) { toast('لا توجد نسخة محفوظة من هذا الملف؛ افتحه من الهاتف'); return; }
      openBytes(new Uint8Array(r.data), r.name + '.' + r.kind, r.id);
    });
  }
  // يحفظ نسخة في «آخر الملفات»: آخر ما فُتح أو حُفظ، لا التعديلات غير المحفوظة في وورد
  function remember(u8) {
    if (u8 && S.kind === 'docx') S.docBytes = u8;
    var d = S.kind === 'pdf' ? S.bytes : S.docBytes;
    if (!d) return Promise.resolve();
    return recentPut({ id: S.id, name: S.name, kind: S.kind, time: Date.now(), size: d.byteLength, data: d.slice().buffer });
  }

  // ---------- الشاشات ----------
  function showHome() {
    $('#viewer').hidden = true; $('#home').hidden = false;
    S.pdf && S.pdf.destroy && S.pdf.destroy();
    S.pdf = null; S.bytes = null; S.kind = null; S.editing = false; S.undo = [];
    $('#pages').innerHTML = ''; $('#doc').innerHTML = ''; $('#doc').hidden = true;
    renderRecent();
  }
  function showViewer() {
    $('#home').hidden = true; $('#viewer').hidden = false;
    var v = $('#viewer');
    v.classList.toggle('is-pdf', S.kind === 'pdf'); v.classList.toggle('is-docx', S.kind === 'docx');
    $('#vKind').textContent = S.kind === 'pdf' ? 'PDF' : 'W';
    $('#vKind').className = 'kind ' + S.kind;
    $('#vName').textContent = S.name;
    $('#pagePill').hidden = S.kind !== 'pdf';
    $('#stage').scrollTop = 0;
    setDirty(false);
    setEditing(false);
    syncUndo();
  }
  function setDirty(d) { S.dirty = d; $('#vSave').classList.toggle('dirty', d); }

  // ---------- فتح الملفات ----------
  $('#btnOpen').addEventListener('click', function () { $('#filePick').value = ''; $('#filePick').click(); });
  $('#filePick').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    busy('يجري فتح الملف…');
    readFile(f).then(function (u8) { return openBytes(u8, f.name); }).catch(fail);
  });
  $('#btnNew').addEventListener('click', function () {
    S.kind = 'docx'; S.name = 'مستند جديد'; S.id = 'n' + Date.now(); S.docBytes = null;
    $('#pages').innerHTML = '';
    var d = $('#doc'); d.hidden = false; d.dir = 'rtl'; d.innerHTML = '<p dir="auto"><br></p>'; $('#pages').hidden = true;
    showViewer(); S.zoom = 1; applyDocZoom();
    setEditing(true);
    setTimeout(function () { d.focus(); }, 300);
  });
  function fail(e) {
    idle();
    console.error(e);
    sheet('تعذّر فتح الملف', 'قد يكون الملف تالفًا، أو بصيغة غير مدعومة. يفتح «قارئي» ملفات PDF وملفات وورد الحديثة (DOCX).', [{ label: 'حسنًا', cls: 'btn-gold' }]);
  }

  function openBytes(u8, fileName, id) {
    var k = kindOf(fileName, u8);
    if (k === 'doc') { idle(); return sheet('صيغة وورد قديمة', 'هذا ملف .doc القديم. احفظه من وورد بصيغة DOCX ثم افتحه هنا.', [{ label: 'حسنًا', cls: 'btn-gold' }]); }
    if (k !== 'pdf' && k !== 'docx') { idle(); return sheet('صيغة غير مدعومة', 'يفتح «قارئي» ملفات PDF وDOCX فقط.', [{ label: 'حسنًا', cls: 'btn-gold' }]); }
    busy('يجري فتح الملف…');
    S.kind = k; S.name = stripExt(fileName); S.id = id || ('f' + Date.now()); S.zoom = 1; S.undo = []; S.pw = null; S.docBytes = k === 'docx' ? u8 : null;
    var p = k === 'pdf' ? openPdf(u8) : openDocx(u8);
    return p.then(function () {
      showViewer(); idle();
      if (k === 'pdf') layoutPdf(); else applyDocZoom();
      remember();
    }).catch(fail);
  }

  // ---------- PDF ----------
  var pdfjs = null;
  function getPdfjs() {
    if (pdfjs) return Promise.resolve(pdfjs);
    return import(LIB + 'pdf.min.mjs').then(function (m) {
      m.GlobalWorkerOptions.workerSrc = LIB + 'pdf.worker.min.mjs';
      pdfjs = m; return m;
    });
  }
  function openPdf(u8, keepPw) {
    return getPdfjs().then(function (lib) {
      var task = lib.getDocument({ data: u8.slice(), cMapUrl: LIB + 'cmaps/', cMapPacked: true, standardFontDataUrl: LIB + 'standard_fonts/', password: keepPw || undefined });
      task.onPassword = function (update, reason) {
        idle();
        var inp = el('input', { class: 'inp', type: 'password', autocomplete: 'off' });
        sheet(reason === 2 ? 'كلمة السر غير صحيحة' : 'الملف محمي بكلمة سر', el('label', { class: 'field' }, [el('span', { text: 'اكتب كلمة السر لفتحه' }), inp]),
          [{ label: 'افتح', cls: 'btn-gold', val: 1 }, { label: 'إلغاء', val: 0 }]).then(function (v) {
          if (v) { busy('يجري فتح الملف…'); S.pw = inp.value; update(inp.value); } else task.destroy();
        });
      };
      return task.promise.then(function (doc) {
        if (S.pdf && S.pdf !== doc) S.pdf.destroy();
        S.pdf = doc; S.bytes = u8; $('#pages').hidden = false; $('#doc').hidden = true;
        S.encrypted = !!S.pw;
        return doc;
      });
    });
  }

  var pageInfo = [];  // {w,h,rot} لكل صفحة بالنقاط كما تُعرض
  function layoutPdf(keepScroll) {
    var st = $('#stage'), host = $('#pages');
    var ratio = keepScroll ? st.scrollTop / Math.max(1, st.scrollHeight) : 0;
    host.innerHTML = ''; pageInfo = [];
    var n = S.pdf.numPages, chain = Promise.resolve();
    $('#pgAll').textContent = n;
    var fitW = Math.min(st.clientWidth - 16, 900);
    for (var i = 1; i <= n; i++) (function (i) {
      var box = el('div', { class: 'pg', 'data-p': i });
      box.appendChild(el('span', { class: 'pg-no', text: i }));
      host.appendChild(box);
      chain = chain.then(function () { return S.pdf.getPage(i); }).then(function (page) {
        var vp = page.getViewport({ scale: 1 });
        pageInfo[i] = { w: vp.width, h: vp.height, rot: page.rotate };
        var w = fitW * S.zoom;
        box.style.width = w + 'px'; box.style.height = (w * vp.height / vp.width) + 'px';
        if (i === 1 && keepScroll) st.scrollTop = ratio * st.scrollHeight;
      });
    })(i);
    return chain.then(function () {
      if (keepScroll) st.scrollTop = ratio * st.scrollHeight;
      observePages();
    });
  }
  var io = null, rendering = {};
  function observePages() {
    if (io) io.disconnect();
    rendering = {};
    io = new IntersectionObserver(function (ents) {
      ents.forEach(function (e) { if (e.isIntersecting) renderPage(+e.target.dataset.p, e.target); });
    }, { root: $('#stage'), rootMargin: '600px 0px' });
    [].forEach.call(document.querySelectorAll('.pg'), function (b) { io.observe(b); });
    updatePill();
  }
  function renderPage(i, box) {
    var key = i + '@' + S.zoom;
    if (rendering[i] === key) return;
    rendering[i] = key;
    var pdf = S.pdf;
    pdf.getPage(i).then(function (page) {
      if (pdf !== S.pdf) return;
      var cssW = box.clientWidth, base = page.getViewport({ scale: 1 });
      var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      var scale = cssW / base.width * dpr;
      var maxPx = 16e6; // حدّ الذاكرة في الأجهزة الضعيفة
      if (base.width * base.height * scale * scale > maxPx) scale = Math.sqrt(maxPx / (base.width * base.height));
      var vp = page.getViewport({ scale: scale });
      var c = el('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.then(function () {
        if (rendering[i] !== key) return;
        var old = box.querySelector('canvas'); if (old) box.removeChild(old);
        box.insertBefore(c, box.firstChild);
      });
    }).catch(function (e) { console.warn(e); rendering[i] = null; });
  }
  function currentPage() {
    var st = $('#stage'), mid = st.scrollTop + st.clientHeight * 0.35, best = 1;
    [].forEach.call(document.querySelectorAll('.pg'), function (b) { if (b.offsetTop <= mid) best = +b.dataset.p; });
    return best;
  }
  function updatePill() { if (S.kind === 'pdf') $('#pgNow').textContent = currentPage(); }
  $('#stage').addEventListener('scroll', function () { if (S.kind === 'pdf') requestAnimationFrame(updatePill); }, { passive: true });
  $('#pagePill').addEventListener('click', function () {
    var inp = el('input', { class: 'inp', type: 'number', inputmode: 'numeric', min: 1, max: S.pdf.numPages, value: currentPage() });
    sheet('انتقل إلى صفحة', el('label', { class: 'field' }, [el('span', { text: 'رقم الصفحة من 1 إلى ' + S.pdf.numPages }), inp]),
      [{ label: 'انتقل', cls: 'btn-gold', val: 1 }, { label: 'إلغاء' }]).then(function (v) {
      if (!v) return;
      var n = Math.max(1, Math.min(S.pdf.numPages, parseInt(inp.value, 10) || 1));
      var b = document.querySelector('.pg[data-p="' + n + '"]');
      if (b) $('#stage').scrollTop = b.offsetTop - 8;
    });
  });

  // تعديل PDF بمكتبة pdf-lib ثم إعادة عرضه
  function pdfLib() { return loadScript('pdf-lib.min.js').then(function () { return window.PDFLib; }); }
  function guardEncrypted() {
    if (S.encrypted) { toast('هذا الملف محمي بكلمة سر؛ القراءة متاحة، والتعديل غير ممكن'); return true; }
    return false;
  }
  function editPdf(fn, msg) {
    busy(msg || 'يجري التعديل…');
    return pdfLib().then(function (L) {
      return L.PDFDocument.load(S.bytes, { ignoreEncryption: true }).then(function (doc) {
        return Promise.resolve(fn(doc, L)).then(function () { return doc.save(); });
      });
    }).then(function (out) {
      S.undo.push(S.bytes); if (S.undo.length > 6) S.undo.shift();
      return openPdf(new Uint8Array(out)).then(function () { return layoutPdf(true); });
    }).then(function () { setDirty(true); idle(); syncUndo(); }).catch(function (e) {
      idle(); console.error(e); toast('تعذّر التعديل على هذا الملف');
    });
  }

  function syncUndo() { var b = document.querySelector('[data-act=undo]'); if (b) b.disabled = !S.undo.length; }
  function undoPdf() {
    if (!S.undo.length) return;
    busy('يجري التراجع…');
    openPdf(S.undo.pop()).then(function () { return layoutPdf(true); }).then(function () {
      idle(); syncUndo(); setDirty(S.undo.length > 0); toast('أُلغي آخر تعديل');
    }).catch(function () { idle(); });
  }

  // ---------- وورد ----------
  function openDocx(u8) {
    return loadScript('mammoth.browser.min.js').then(function () {
      return window.mammoth.convertToHtml({ arrayBuffer: u8.slice().buffer }, {
        styleMap: ['p[style-name=\'Title\'] => h1:fresh', 'p[style-name=\'Subtitle\'] => h2:fresh'],
      });
    }).then(function (r) {
      var d = $('#doc');
      d.innerHTML = r.value || '<p><br></p>';
      d.dir = isRTL(d.textContent) ? 'rtl' : 'ltr';
      tidyDoc(d);
      d.hidden = false;
      $('#pages').innerHTML = ''; $('#pages').hidden = true;
    });
  }
  function tidyDoc(d) {
    [].forEach.call(d.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li'), function (p) { p.setAttribute('dir', 'auto'); });
    [].forEach.call(d.querySelectorAll('a'), function (a) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); });
  }
  function applyDocZoom() { document.documentElement.style.setProperty('--docScale', S.zoom); }

  function docxLibs() {
    return loadScript('docx.iife.js').then(function () { return loadScript('docx-math.iife.js'); })
      .then(function () { return loadScript('docx-html.iife.js'); });
  }
  function docxBytes() {
    return docxLibs().then(function () {
      var src = $('#doc').cloneNode(true);
      var rtlDoc = $('#doc').dir === 'rtl';
      [].forEach.call(src.querySelectorAll('img.sel'), function (i) { i.classList.remove('sel'); });
      [].forEach.call(src.querySelectorAll('.pbreak'), function (h) {
        var p = document.createElement('p'); p.setAttribute('style', 'page-break-before:always'); h.parentNode.replaceChild(p, h);
      });
      // اتجاه كل فقرة صريح، لتخرج العربية من اليمين في وورد
      [].forEach.call(src.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,td,th,div'), function (p) {
        var r = (p.textContent || '').trim() ? isRTL(p.textContent) : rtlDoc;
        p.setAttribute('dir', r ? 'rtl' : 'ltr');
      });
      var html = '<div dir="' + (rtlDoc ? 'rtl' : 'ltr') + '" style="font-family:Arial">' + src.innerHTML + '</div>';
      var D = window.docx;
      var kids = window.docxHtml.htmlToContent(html, { maxImageWidth: 600 });
      var doc = new D.Document({
        creator: 'قارئي',
        styles: { default: { document: { run: { font: 'Arial', size: 28 } } } },
        sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1300, bottom: 1300, left: 1200, right: 1200 } } }, children: kids }],
      });
      return D.Packer.toBlob(doc);
    }).then(function (blob) { return blob.arrayBuffer(); }).then(function (ab) { return new Uint8Array(ab); });
  }

  // التحرير
  var savedRange = null;
  function setEditing(on) {
    S.editing = on && S.kind === 'docx';
    var d = $('#doc');
    d.contentEditable = S.editing ? 'true' : 'false';
    $('#fmt').hidden = !S.editing;
    var b = document.querySelector('[data-act=edit]');
    if (b) { b.classList.toggle('on', S.editing); b.querySelector('span').textContent = S.editing ? 'إنهاء' : 'تحرير'; }
    if (!S.editing) selectImg(null);
  }
  document.addEventListener('selectionchange', function () {
    var s = window.getSelection();
    if (s && s.rangeCount && $('#doc').contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
  });
  function restoreRange() {
    var d = $('#doc');
    d.focus();
    var s = window.getSelection();
    if (savedRange && d.contains(savedRange.startContainer)) { s.removeAllRanges(); s.addRange(savedRange); return true; }
    var r = document.createRange(); r.selectNodeContents(d); r.collapse(false); s.removeAllRanges(); s.addRange(r);
    return false;
  }
  $('#doc').addEventListener('input', function () { setDirty(true); });
  $('#fmt').addEventListener('mousedown', function (e) { e.preventDefault(); }); // لا يضيع التحديد
  $('#fmt').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var c = b.dataset.cmd;
    restoreRange();
    if (c === 'bigger' || c === 'smaller') resizeSelection(c === 'bigger' ? 1.15 : 1 / 1.15);
    else document.execCommand(c, false, null);
    setDirty(true);
  });
  function resizeSelection(f) {
    var s = window.getSelection();
    if (!s.rangeCount || s.isCollapsed) { toast('حدّد كلمات أولًا ثم غيّر حجمها'); return; }
    document.execCommand('fontSize', false, '7');
    var made = [];
    [].forEach.call($('#doc').querySelectorAll('font[size="7"]'), function (fn) {
      var base = parseFloat(getComputedStyle(fn.parentNode).fontSize) || 17;
      var cur = base / (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--docScale')) || 1);
      var sp = document.createElement('span');
      sp.style.fontSize = Math.round(cur * f) + 'px';
      while (fn.firstChild) sp.appendChild(fn.firstChild);
      fn.parentNode.replaceChild(sp, fn);
      // الأحجام داخل العنصر الجديد تُلغى ليأخذ الحجم الجديد
      [].forEach.call(sp.querySelectorAll('[style*="font-size"]'), function (x) { x.style.fontSize = ''; });
      made.push(sp);
    });
    // يبقى التحديد على الكلمات نفسها، لتُكمل عليها (عريض، مائل…)
    if (made.length) {
      var r = document.createRange(); r.setStartBefore(made[0]); r.setEndAfter(made[made.length - 1]);
      s.removeAllRanges(); s.addRange(r); savedRange = r.cloneRange();
    }
  }

  // الصور داخل وورد
  var selImg = null;
  $('#doc').addEventListener('click', function (e) {
    if (e.target.tagName === 'IMG' && S.editing) selectImg(e.target); else selectImg(null);
  });
  function selectImg(img) {
    if (selImg) selImg.classList.remove('sel');
    selImg = img;
    if (img) img.classList.add('sel');
    $('#imgBar').hidden = !img;
  }
  $('#imgBar').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !selImg) return;
    var a = b.dataset.img;
    if (a === 'del') { selImg.parentNode.removeChild(selImg); selectImg(null); }
    else {
      var pw = $('#doc').clientWidth || 1;
      var cur = selImg.getBoundingClientRect().width / pw * 100;
      var nw = Math.max(10, Math.min(100, Math.round(cur + (a === '+' ? 10 : -10))));
      selImg.style.width = nw + '%'; selImg.removeAttribute('width'); selImg.style.height = 'auto';
    }
    setDirty(true);
  });

  // ---------- أزرار الأدوات ----------
  $('#tools').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var a = b.dataset.act;
    if (a === 'zin' || a === 'zout') return zoomBy(a === 'zin' ? 1.2 : 1 / 1.2);
    if (a === 'edit') { setEditing(!S.editing); if (S.editing) { toast('المس النص لتكتب فيه'); setTimeout(function () { $('#doc').focus(); }, 50); } return; }
    if (a === 'rot') return rotatePage();
    if (a === 'text') return addText();
    if (a === 'img') { $('#imgPick').value = ''; $('#imgPick').click(); return; }
    if (a === 'merge') return askMerge();
    if (a === 'undo') return undoPdf();
  });

  function zoomBy(f) {
    var z = Math.max(0.5, Math.min(S.kind === 'pdf' ? 5 : 3, S.zoom * f));
    if (Math.abs(z - S.zoom) < 0.001) return;
    S.zoom = z;
    if (S.kind === 'pdf') rezoomPdf(); else applyDocZoom();
    toast(Math.round(z * 100) + '%');
  }
  function rezoomPdf() {
    var st = $('#stage'), ratio = st.scrollTop / Math.max(1, st.scrollHeight);
    var fitW = Math.min(st.clientWidth - 16, 900);
    [].forEach.call(document.querySelectorAll('.pg'), function (b) {
      var pi = pageInfo[+b.dataset.p]; if (!pi) return;
      var w = fitW * S.zoom; b.style.width = w + 'px'; b.style.height = (w * pi.h / pi.w) + 'px';
    });
    st.scrollTop = ratio * st.scrollHeight;
    if (S.zoom > 1) st.scrollLeft = (st.scrollWidth - st.clientWidth) / 2;
    observePages();
  }

  // التكبير بإصبعين
  (function pinch() {
    var st = $('#stage'), d0 = 0, z0 = 1, target = null, f = 1;
    function dist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
    st.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2 && !placing) { d0 = dist(e.touches); z0 = S.zoom; target = S.kind === 'pdf' ? $('#pages') : $('#doc'); f = 1; }
    }, { passive: true });
    st.addEventListener('touchmove', function (e) {
      if (e.touches.length === 2 && d0) {
        e.preventDefault();
        f = Math.max(0.5 / z0, Math.min((S.kind === 'pdf' ? 5 : 3) / z0, dist(e.touches) / d0));
        target.style.transform = 'scale(' + f + ')';
      }
    }, { passive: false });
    st.addEventListener('touchend', function (e) {
      if (d0 && e.touches.length < 2) {
        target.style.transform = ''; d0 = 0;
        if (Math.abs(f - 1) > 0.04) { S.zoom = z0 * f; if (S.kind === 'pdf') rezoomPdf(); else applyDocZoom(); }
      }
    });
  })();

  function rotatePage() {
    if (guardEncrypted()) return;
    var n = currentPage();
    sheet('تدوير الصفحات', 'تدور الصفحة ربع دورة باتجاه عقارب الساعة، ويبقى ذلك عند الحفظ.', [
      { label: 'هذه الصفحة (' + n + ')', cls: 'btn-gold', val: 'one' }, { label: 'كل الصفحات', cls: 'btn-mint', val: 'all' }, { label: 'إلغاء' }]).then(function (v) {
      if (!v) return;
      editPdf(function (doc, L) {
        doc.getPages().forEach(function (p, i) {
          if (v === 'all' || i === n - 1) p.setRotation(L.degrees((p.getRotation().angle + 90) % 360));
        });
      }, 'يجري التدوير…');
    });
  }

  // ---------- إدراج رسالة (نص) ----------
  var lastText = { size: 'm', color: '#1d1d1d' };
  function addText() {
    if (S.kind === 'pdf' && guardEncrypted()) return;
    var ta = el('textarea', { class: 'inp', placeholder: 'اكتب الرسالة أو الصق نصها هنا', dir: 'auto' });
    var body = el('div', null, [el('label', { class: 'field' }, [el('span', { text: 'نص الرسالة' }), ta])]);
    if (S.kind === 'pdf') {
      var sizes = el('div', { class: 'chips' }), colors = el('div', { class: 'chips' });
      [['s', 'صغير'], ['m', 'متوسط'], ['l', 'كبير']].forEach(function (x) {
        var c = el('button', { class: 'chip' + (lastText.size === x[0] ? ' on' : ''), text: x[1], type: 'button', onclick: function () {
          lastText.size = x[0]; [].forEach.call(sizes.children, function (k) { k.classList.remove('on'); }); c.classList.add('on');
        } });
        sizes.appendChild(c);
      });
      ['#1d1d1d', '#1f4e9c', '#b3261e', '#1e7a46'].forEach(function (col) {
        var c = el('button', { class: 'swatch' + (lastText.color === col ? ' on' : ''), type: 'button', 'aria-label': 'لون', onclick: function () {
          lastText.color = col; [].forEach.call(colors.children, function (k) { k.classList.remove('on'); }); c.classList.add('on');
        } });
        c.style.background = col; colors.appendChild(c);
      });
      body.appendChild(el('div', { class: 'field' }, [el('span', { text: 'حجم الخط' }), sizes]));
      body.appendChild(el('div', { class: 'field' }, [el('span', { text: 'اللون' }), colors]));
    } else {
      body.appendChild(el('p', { text: 'تُدرج الرسالة بعد الفقرة التي فيها المؤشر، أو في آخر المستند.' }));
    }
    sheet('إدراج رسالة', body, [{ label: 'أدرج', cls: 'btn-gold', val: 1 }, { label: 'إلغاء' }]).then(function (v) {
      var t = (ta.value || '').replace(/\s+$/, '');
      if (!v || !t.trim()) return;
      if (S.kind === 'docx') insertDocText(t); else placeText(t);
    });
  }
  // يُدرج كتلة جديدة بعد الفقرة التي فيها المؤشر، أو في آخر المستند، فلا تنقسم الفقرة
  function insertBlocks(nodes) {
    var d = $('#doc'), at = null;
    if (savedRange && d.contains(savedRange.endContainer)) {
      at = savedRange.endContainer;
      while (at && at.parentNode !== d) at = at.parentNode;
    }
    var ref = at ? at.nextSibling : null;
    nodes.forEach(function (n) { d.insertBefore(n, ref); });
    var last = nodes[nodes.length - 1];
    var r = document.createRange(); r.selectNodeContents(last); r.collapse(false);
    savedRange = r;
    var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    last.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // فقرة فارغة بعد الصورة في آخر المستند، ليتمكن من الكتابة بعدها
    if (!last.nextSibling && last.querySelector && last.querySelector('img')) d.appendChild(el('p', { dir: 'auto' }, [el('br')]));
  }
  function insertDocText(t) {
    if (!S.editing) setEditing(true);
    insertBlocks(t.split(/\n/).map(function (line) {
      var p = el('p', { dir: 'auto' }); if (line) p.textContent = line; else p.appendChild(el('br'));
      return p;
    }));
    setDirty(true); toast('أُدرجت الرسالة');
  }
  function textToCanvas(t) {
    var pt = { s: 11, m: 15, l: 22 }[lastText.size], k = 4, px = pt * k;
    var c = el('canvas'), x = c.getContext('2d');
    var font = '500 ' + px + 'px Tajawal, Arial, sans-serif';
    x.font = font;
    var lines = t.split('\n'), lh = px * 1.55, w = 1;
    lines.forEach(function (l) { w = Math.max(w, x.measureText(l).width); });
    c.width = Math.ceil(w + px * 0.6); c.height = Math.ceil(lh * lines.length + px * 0.3);
    x = c.getContext('2d'); x.font = font; x.fillStyle = lastText.color; x.textBaseline = 'middle';
    lines.forEach(function (l, i) {
      var r = isRTL(l);
      x.direction = r ? 'rtl' : 'ltr'; x.textAlign = r ? 'right' : 'left';
      x.fillText(l, r ? c.width - px * 0.3 : px * 0.3, px * 0.15 + lh * (i + 0.5));
    });
    return { canvas: c, ptW: c.width / k, png: true };
  }
  function placeText(t) {
    (document.fonts && document.fonts.load ? document.fonts.load('500 20px Tajawal', 'ع') : Promise.resolve())
      .then(function () { startPlacing(textToCanvas(t)); });
  }

  // ---------- إدراج صورة ----------
  $('#imgPick').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    busy('يجري تجهيز الصورة…');
    readDataURL(f).then(loadImg).then(function (img) {
      var max = 1800, s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      var c = el('canvas'); c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      var x = c.getContext('2d');
      var png = /png|gif|webp/i.test(f.type);
      if (!png) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); }
      x.drawImage(img, 0, 0, c.width, c.height);
      idle();
      if (S.kind === 'docx') {
        if (!S.editing) setEditing(true);
        var im = el('img', { src: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88), alt: '', style: 'width:60%;height:auto' });
        insertBlocks([el('p', { dir: 'auto', style: 'text-align:center' }, [im])]);
        setDirty(true); toast('أُدرجت الصورة. المسها لتغيير حجمها');
      } else {
        if (guardEncrypted()) return;
        startPlacing({ canvas: c, ptW: null, png: png });
      }
    }).catch(function (e) { idle(); console.error(e); toast('تعذّر فتح الصورة'); });
  });

  // ---------- وضع عنصر على صفحة PDF ----------
  var placing = null;
  function startPlacing(item) {
    var n = currentPage(), box = document.querySelector('.pg[data-p="' + n + '"]'), pi = pageInfo[n];
    if (!box || !pi) return;
    var bw = box.clientWidth, bh = box.clientHeight, c = item.canvas;
    var wFrac = item.ptW ? Math.min(0.9, item.ptW / pi.w) : 0.5;
    var wPx = bw * wFrac, hPx = wPx * c.height / c.width;
    if (hPx > bh * 0.8) { hPx = bh * 0.8; wPx = hPx * c.width / c.height; }
    var ov = el('div', { class: 'ov' });
    var img = el('img', { src: c.toDataURL('image/png'), alt: '' });
    ov.appendChild(img);
    var grip = el('div', { class: 'grip', 'aria-label': 'تغيير الحجم' });
    ov.appendChild(grip);
    // يبدأ في منتصف الجزء الظاهر من الصفحة
    var st = $('#stage'), visTop = Math.max(0, st.scrollTop - box.offsetTop), visH = Math.min(bh - visTop, st.clientHeight);
    var top = Math.max(0, Math.min(bh - hPx, visTop + (visH - hPx) / 2));
    ov.style.cssText = 'left:' + (bw - wPx) / 2 + 'px;top:' + top + 'px;width:' + wPx + 'px;height:' + hPx + 'px';
    box.appendChild(ov);
    placing = { ov: ov, box: box, page: n, item: item, ratio: c.height / c.width };
    $('#placeBar').hidden = false;
    dragify(ov, grip, box);
  }
  function dragify(ov, grip, box) {
    var mode = null, sx, sy, ol, ot, ow;
    function down(e, m) {
      e.preventDefault(); e.stopPropagation(); mode = m;
      sx = e.clientX; sy = e.clientY; ol = ov.offsetLeft; ot = ov.offsetTop; ow = ov.offsetWidth;
      try { e.target.setPointerCapture(e.pointerId); } catch (x) {}
    }
    ov.addEventListener('pointerdown', function (e) { if (e.target !== grip) down(e, 'move'); });
    grip.addEventListener('pointerdown', function (e) { down(e, 'size'); });
    function move(e) {
      if (!mode) return;
      var dx = e.clientX - sx, dy = e.clientY - sy, bw = box.clientWidth, bh = box.clientHeight;
      if (mode === 'move') {
        ov.style.left = Math.max(-ov.offsetWidth * 0.5, Math.min(bw - ov.offsetWidth * 0.5, ol + dx)) + 'px';
        ov.style.top = Math.max(-ov.offsetHeight * 0.5, Math.min(bh - ov.offsetHeight * 0.5, ot + dy)) + 'px';
      } else {
        // المقبض في الزاوية اليسرى السفلى: السحب لليسار يكبّر
        var nw = Math.max(30, Math.min(bw * 1.2, ow - dx));
        ov.style.width = nw + 'px'; ov.style.height = nw * placing.ratio + 'px';
        ov.style.left = (ol + ow - nw) + 'px';
      }
    }
    function up() { mode = null; }
    ov.addEventListener('pointermove', move); grip.addEventListener('pointermove', move);
    ov.addEventListener('pointerup', up); grip.addEventListener('pointerup', up);
    ov.addEventListener('pointercancel', up); grip.addEventListener('pointercancel', up);
  }
  function endPlacing() {
    if (placing && placing.ov.parentNode) placing.ov.parentNode.removeChild(placing.ov);
    placing = null; $('#placeBar').hidden = true;
  }
  $('#placeNo').addEventListener('click', endPlacing);
  $('#placeOk').addEventListener('click', function () {
    if (!placing) return;
    var P = placing, bw = P.box.clientWidth, bh = P.box.clientHeight;
    // موضع العنصر كما يُرى، بنِسب من الصفحة المعروضة
    var u0 = P.ov.offsetLeft / bw, v0 = P.ov.offsetTop / bh, u1 = u0 + P.ov.offsetWidth / bw, v1 = v0 + P.ov.offsetHeight / bh;
    var src = P.item.canvas, pageNo = P.page;
    endPlacing();
    editPdf(function (doc) {
      var page = doc.getPage(pageNo - 1), R = ((page.getRotation().angle % 360) + 360) % 360;
      var mb = page.getMediaBox(), W = mb.width, H = mb.height;
      // من إحداثيات العرض إلى إحداثيات الصفحة غير المدوّرة
      function toPage(u, v) {
        if (R === 90) return [v, 1 - u];
        if (R === 180) return [1 - u, 1 - v];
        if (R === 270) return [1 - v, u];
        return [u, v];
      }
      var a = toPage(u0, v0), b = toPage(u1, v1);
      var x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      // الصورة تُدار عكس دوران الصفحة لتظهر مستقيمة
      var c = src;
      if (R) {
        c = el('canvas');
        var sw = R % 180 ? src.height : src.width, sh = R % 180 ? src.width : src.height;
        c.width = sw; c.height = sh;
        var x = c.getContext('2d');
        x.translate(sw / 2, sh / 2); x.rotate(-R * Math.PI / 180); x.drawImage(src, -src.width / 2, -src.height / 2);
      }
      var usePng = P.item.png;
      var data = c.toDataURL(usePng ? 'image/png' : 'image/jpeg', 0.9);
      return (usePng ? doc.embedPng(data) : doc.embedJpg(data)).then(function (im) {
        page.drawImage(im, { x: mb.x + x0 * W, y: mb.y + (1 - y1) * H, width: (x1 - x0) * W, height: (y1 - y0) * H });
      });
    }, 'يجري التثبيت على الصفحة…').then(function () { toast('ثُبّت على الصفحة ' + pageNo); });
  });

  // ---------- الدمج ----------
  function askMerge() {
    if (S.kind === 'pdf') {
      if (guardEncrypted()) return;
      sheet('دمج ملف', 'اختر ملف PDF أو صورًا، فتُضاف صفحاتها إلى آخر هذا الملف.', [{ label: 'اختر الملفات', cls: 'btn-gold', val: 1 }, { label: 'إلغاء' }]).then(function (v) {
        if (!v) return;
        var p = $('#mergePick'); p.accept = 'application/pdf,.pdf,image/*'; p.value = ''; p.click();
      });
    } else {
      sheet('دمج ملف', 'اختر ملف وورد (DOCX)، فيُضاف محتواه إلى آخر هذا المستند في صفحة جديدة.', [{ label: 'اختر الملف', cls: 'btn-gold', val: 1 }, { label: 'إلغاء' }]).then(function (v) {
        if (!v) return;
        var p = $('#mergePick'); p.accept = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx'; p.value = ''; p.click();
      });
    }
  }
  $('#mergePick').addEventListener('change', function () {
    var files = [].slice.call(this.files || []); if (!files.length) return;
    if (S.kind === 'pdf') return mergePdf(files);
    mergeDocx(files);
  });
  function mergePdf(files) {
    var added = 0;
    editPdf(function (doc, L) {
      return files.reduce(function (p, f) {
        return p.then(function () { return readFile(f); }).then(function (u8) {
          var k = kindOf(f.name, u8);
          if (k === 'pdf') {
            return L.PDFDocument.load(u8, { ignoreEncryption: true }).then(function (o) {
              return doc.copyPages(o, o.getPageIndices());
            }).then(function (pgs) { pgs.forEach(function (pg) { doc.addPage(pg); added++; }); });
          }
          if (/^image\//.test(f.type)) {
            return readDataURL(f).then(loadImg).then(function (img) {
              var c = el('canvas'), s = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
              c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
              var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
              return doc.embedJpg(c.toDataURL('image/jpeg', 0.88));
            }).then(function (im) {
              // صفحة A4 بالاتجاه المناسب للصورة
              var land = im.width > im.height, PW = land ? 842 : 595, PH = land ? 595 : 842, m = 24;
              var s = Math.min((PW - 2 * m) / im.width, (PH - 2 * m) / im.height);
              var pg = doc.addPage([PW, PH]);
              pg.drawImage(im, { x: (PW - im.width * s) / 2, y: (PH - im.height * s) / 2, width: im.width * s, height: im.height * s });
              added++;
            });
          }
          toast('تُرك «' + f.name + '»: يُدمج مع PDF ملف PDF أو صورة');
        });
      }, Promise.resolve());
    }, 'يجري الدمج…').then(function () {
      if (added) toast('أُضيفت ' + added + (added === 1 ? ' صفحة' : ' صفحات') + ' في آخر الملف');
    });
  }
  function mergeDocx(files) {
    busy('يجري الدمج…');
    loadScript('mammoth.browser.min.js').then(function () {
      return files.reduce(function (p, f) {
        return p.then(function () { return readFile(f); }).then(function (u8) {
          if (kindOf(f.name, u8) !== 'docx') { toast('تُرك «' + f.name + '»: يُدمج مع وورد ملف DOCX'); return; }
          return window.mammoth.convertToHtml({ arrayBuffer: u8.slice().buffer }).then(function (r) {
            var d = $('#doc');
            d.insertAdjacentHTML('beforeend', '<hr class="pbreak">' + r.value);
            tidyDoc(d);
          });
        });
      }, Promise.resolve());
    }).then(function () { idle(); setDirty(true); toast('أُضيف المحتوى في آخر المستند'); }).catch(function (e) { idle(); console.error(e); toast('تعذّر الدمج'); });
  }

  // ---------- تغيير الاسم ----------
  function nameField(val) {
    var inp = el('input', { class: 'inp', value: val, dir: 'auto', autocomplete: 'off' });
    var row = el('div', { class: 'name-row' }, [inp, el('span', { class: 'ext', text: '.' + S.kind })]);
    return { inp: inp, node: el('label', { class: 'field' }, [el('span', { text: 'اسم الملف' }), row]) };
  }
  $('#vTitle').addEventListener('click', function () {
    var f = nameField(S.name);
    sheet('تغيير اسم الملف', f.node, [{ label: 'غيّر الاسم', cls: 'btn-gold', val: 1 }, { label: 'إلغاء' }]).then(function (v) {
      var n = cleanName(f.inp.value || '');
      if (!v || !n || n === S.name) return;
      S.name = stripExt(n); $('#vName').textContent = S.name; setDirty(true);
      remember(); toast('سيُحفظ باسم «' + S.name + '.' + S.kind + '»');
    });
  });

  // ---------- الحفظ والمشاركة ----------
  function currentBytes() {
    if (S.kind === 'pdf') return Promise.resolve(S.bytes);
    return docxBytes();
  }
  function mime() { return S.kind === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'; }
  function doSave(share) {
    busy(share ? 'يجري تجهيز المشاركة…' : 'يجري الحفظ…');
    return currentBytes().then(function (u8) {
      var file = S.name + '.' + S.kind;
      if (A && A.saveFile) {
        var r = share ? (A.shareFile(file, b64(u8), mime()) ? 'shared' : '') : A.saveFile(file, b64(u8), mime());
        idle();
        if (r === 'saved') { toast('حُفظ في التنزيلات ‹ قارئي'); setDirty(false); }
        else if (r === 'shared') { if (!share) toast('اختر أين تحفظه'); }
        else toast('تعذّر الحفظ');
      } else {
        var url = URL.createObjectURL(new Blob([u8], { type: mime() }));
        var a = el('a', { href: url, download: file }); document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        idle(); if (!share) setDirty(false); toast('نُزّل الملف «' + file + '»');
      }
      remember(u8);
      return true;
    }).catch(function (e) { idle(); console.error(e); toast('تعذّر تجهيز الملف'); return false; });
  }
  $('#vSave').addEventListener('click', function () { askSave(); });
  function askSave() {
    if (S.editing) selectImg(null);
    var f = nameField(S.name);
    var note = el('p', { text: A ? 'يُحفظ في مجلد التنزيلات ‹ قارئي.' : 'يُنزَّل الملف إلى جهازك.' });
    return sheet('حفظ الملف', el('div', null, [f.node, note]), [
      { label: 'احفظ', cls: 'btn-gold', val: 'save' }, { label: 'شارك', cls: 'btn-mint', val: 'share' }, { label: 'إلغاء' }]).then(function (v) {
      if (!v) return false;
      var n = cleanName(f.inp.value || ''); if (n) { S.name = stripExt(n); $('#vName').textContent = S.name; }
      return doSave(v === 'share');
    });
  }

  // ---------- الرجوع ----------
  function back() {
    if (!$('#sheet').hidden) { closeSheet(null); return true; }
    if (!$('#busy').hidden) return true;
    if (placing) { endPlacing(); return true; }
    if (selImg) { selectImg(null); return true; }
    if (!$('#viewer').hidden) {
      if (S.dirty) {
        sheet('حفظ التغييرات؟', 'في الملف تغييرات لم تُحفظ بعد.', [
          { label: 'احفظ', cls: 'btn-gold', val: 'save' }, { label: 'اخرج دون حفظ', cls: 'btn-ghost danger', val: 'drop' }, { label: 'إلغاء' }]).then(function (v) {
          if (v === 'drop') { remember(); showHome(); }
          if (v === 'save') askSave().then(function (ok) { if (ok) showHome(); });
        });
        return true;
      }
      remember(); showHome(); return true;
    }
    return false;
  }
  window.qariBack = function () { return back() ? 1 : 0; };
  $('#vBack').addEventListener('click', back);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') back();
    if ((e.ctrlKey || e.metaKey) && e.key === 's' && !$('#viewer').hidden) { e.preventDefault(); askSave(); }
  });

  // ---------- الملفات القادمة من تطبيقات أخرى (واتساب، مدير الملفات) ----------
  window.qariIncoming = function () {
    if (!A || !A.hasIncoming || !A.hasIncoming()) return;
    var info; try { info = JSON.parse(A.takeIncoming()); } catch (e) { return; }
    if (!info || !info.url) return;
    var go = function () {
      busy('يجري فتح الملف…');
      fetch(info.url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then(function (ab) { return openBytes(new Uint8Array(ab), info.name); }).catch(fail);
    };
    if (!$('#viewer').hidden && S.dirty) {
      sheet('فتح ملف جديد', 'في الملف المفتوح تغييرات لم تُحفظ. أتفتح الملف الجديد وتتركها؟', [{ label: 'افتح الجديد', cls: 'btn-gold', val: 1 }, { label: 'إلغاء' }])
        .then(function (v) { if (v) go(); });
    } else go();
  };

  // ---------- البدء ----------
  renderRecent();
  setTimeout(function () { $('#splash').classList.add('gone'); }, 900);
  setTimeout(window.qariIncoming, 950);
  // سحب ملف وإفلاته في المتصفح (للحاسوب والسبورة)
  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    e.preventDefault();
    var f = e.dataTransfer && e.dataTransfer.files[0]; if (!f) return;
    busy('يجري فتح الملف…');
    readFile(f).then(function (u8) { return openBytes(u8, f.name); }).catch(fail);
  });
})();
