/* Qaydly store catalog wiring (test slice, dm-store-temp only).
   Display scope (owner rule, 2026-12-09): listings render ONLY the items
   that entered this pharmacy's warehouse (e-Stock batch records), 1,367
   items. Stock pills show the REAL availability state from the PH1
   snapshot (summed batch balance > 0 = in stock, zero = out of stock);
   no quantities are published. Search still covers the full spine and
   marks never-stocked items as not carried by this pharmacy. */
(function () {
  'use strict';
  var DATA = 'data/';
  var PLACEHOLDER = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
    '<rect width="200" height="200" fill="#EEF1F6"/>' +
    '<g fill="none" stroke="#9AA7BD" stroke-width="7">' +
    '<rect x="52" y="78" width="96" height="44" rx="22" transform="rotate(-30 100 100)"/></g>' +
    '<line x1="86" y1="66" x2="114" y2="134" stroke="#9AA7BD" stroke-width="7"/></svg>');

  function getJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ' -> ' + r.status);
      return r.json();
    });
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtPrice(x) { return (Number(x) || 0).toFixed(2) + ' ج.م'; }
  function fmtCount(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function pill(stock) {
    return stock ? '<span class="newb">متوفر</span>' : '<span class="stout">غير متوفر</span>';
  }
  var nawP = null, NAW = {};
  function nawaqis() {
    if (!nawP) {
      nawP = getJSON(DATA + 'nawaqis.json').then(function (m) { NAW = m || {}; return NAW; })
        .catch(function () { NAW = {}; return NAW; });
    }
    return nawP;
  }
  function nawBadge(sid) {
    return NAW[sid] ? '<span class="stout">نواقص السوق</span>' : '';
  }
  function statePill(state) {
    if (state > 0) return '<span class="newb">متوفر</span>';
    if (state === 0) return '<span class="stout">غير متوفر</span>';
    return '<span class="stout">غير متوفر لدى هذه الصيدلية</span>';
  }
  function pillNotCarried() {
    return '<span class="stout">غير متوفر لدى هذه الصيدلية</span>';
  }
  function waitingHref(nameAr) {
    return 'checkout.html?otype=waiting&item=' + encodeURIComponent(nameAr || '');
  }
  function imgSrc(img) { return img || PLACEHOLDER; }

  var metaP = null;
  function meta() {
    if (!metaP) metaP = getJSON(DATA + 'meta.json');
    return metaP;
  }
  function shardFor(shards, pid) {
    for (var i = 0; i < shards.length; i++) {
      if (pid >= shards[i].from_pid && pid <= shards[i].to_pid) return shards[i].file;
    }
    return shards[shards.length - 1].file;
  }
  function loadItem(sid) {
    var pid = parseInt(String(sid).replace(/^E/, ''), 10);
    return meta().then(function (m) {
      return getJSON(DATA + shardFor(m.item_shards, pid)).then(function (recs) {
        for (var i = 0; i < recs.length; i++) if (recs[i][0] === sid) return recs[i];
        return null;
      });
    });
  }
  // Resolve display records for similars/related from the item shards
  // themselves; returns dir-shaped records [sid, name_ar, name_en, company,
  // price, img, stock, altcount] mapped from the full item record fields.
  function loadDir(sids) {
    return meta().then(function (m) {
      var need = {}, files = {};
      sids.forEach(function (sid) {
        need[sid] = true;
        files[shardFor(m.item_shards, parseInt(String(sid).replace(/^E/, ''), 10))] = true;
      });
      var names = Object.keys(files);
      return Promise.all(names.map(function (f) { return getJSON(DATA + f); })).then(function (all) {
        var map = {};
        all.forEach(function (recs) {
          recs.forEach(function (r) {
            if (need[r[0]]) map[r[0]] = [r[0], r[2], r[3], r[11], r[4], r[6], r[16], r[18]];
          });
        });
        return map;
      });
    });
  }

  /* ---------- shared renderers (existing template markup) ---------- */
  // home rec: [sid, name_ar, name_en, company, price, price_old, img, stock, altcount, sub]
  function homeCard(rec, withOld) {
    var bt = '<span class="pr">' + fmtPrice(rec[4]) + '</span>';
    var inner = '';
    if (withOld && rec[5]) {
      var pct = Math.round((1 - rec[4] / rec[5]) * 100);
      bt += '<span class="old">' + fmtPrice(rec[5]) + '</span><span class="pct">-' + pct + '%</span>';
    } else if (!withOld) {
      bt += '<a class="altbtn" href="product.html?id=' + rec[0] + '">بدائل ' + rec[8] + '</a>';
    }
    bt += pill(rec[7]) + nawBadge(rec[0]);
    inner = '<span class="th"><img src="' + esc(imgSrc(rec[6])) + '" alt="' + esc(rec[1]) + '" loading="lazy"></span>' +
      '<span class="inf"><h3>' + esc(rec[1]) + '</h3><span class="en">' + esc(rec[2]) + '</span>' +
      '<span class="meta">' + esc(rec[3]) + '</span><span class="bt">' + bt + '</span></span>';
    if (withOld) return '<a class="card mcard" href="product.html?id=' + rec[0] + '">' + inner + '</a>';
    return '<div class="card mcard">' + inner + '</div>';
  }
  // row rec: [sid, name_ar, name_en, company, price, stock]
  function rowHTML(rec) {
    return '<a class="card arow" href="product.html?id=' + rec[0] + '">' +
      '<span class="inf"><h3>' + esc(rec[1]) + '</h3><span class="en">' + esc(rec[2]) + '</span>' +
      '<span class="meta">' + esc(rec[3]) + '</span></span>' + pill(rec[5]) + nawBadge(rec[0]) +
      '<span class="pr">' + fmtPrice(rec[4]) + '</span></a>';
  }
  // dir rec: [sid, name_ar, name_en, company, price, img, stock, altcount]
  function dirCard(rec) {
    return '<div class="card mcard">' +
      '<span class="th"><img src="' + esc(imgSrc(rec[5])) + '" alt="' + esc(rec[1]) + '" loading="lazy"></span>' +
      '<span class="inf"><h3>' + esc(rec[1]) + '</h3><span class="en">' + esc(rec[2]) + '</span>' +
      '<span class="meta">' + esc(rec[3]) + '</span><span class="bt"><span class="pr">' + fmtPrice(rec[4]) + '</span>' +
      '<a class="altbtn" href="product.html?id=' + rec[0] + '">بدائل ' + rec[7] + '</a>' +
      nawBadge(rec[0]) + '</span></span></div>';
  }

  /* ---------- normalization: port of data-system common.normalize_text ---------- */
  var AR_MAP = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ة': 'ه', 'ى': 'ي', 'ؤ': 'و', 'ئ': 'ي', 'ـ': '', 'ٰ': '' };
  function normalize(s) {
    s = String(s || '').toLowerCase();
    s = s.replace(/[أإآٱةىؤئـٰ]/g, function (c) { return AR_MAP[c] || c; });
    s = s.replace(/[ً-ٟ]/g, '');
    s = s.replace(/[٠-٩]/g, function (c) { return '0123456789'['٠١٢٣٤٥٦٧٨٩'.indexOf(c)]; });
    s = s.replace(/\s+/g, ' ').trim();
    return s;
  }

  // search rec: [sid, name_ar, name_en, price, img, stock, fame, search_text, carried]
  function searchRow(rec) {
    if (rec[8]) return rowHTML([rec[0], rec[1], rec[2], '', rec[3], rec[5]]);
    return '<div class="card arow">' +
      '<span class="inf"><h3>' + esc(rec[1]) + '</h3><span class="en">' + esc(rec[2]) + '</span></span>' +
      pillNotCarried() + nawBadge(rec[0]) +
      '<span class="pr">' + fmtPrice(rec[3]) + '</span>' +
      '<a class="altbtn" href="' + waitingHref(rec[1]) + '">اطلب عند التوفر</a></div>';
  }

  window.QCatalog = {
    getJSON: getJSON, esc: esc, fmtPrice: fmtPrice, fmtCount: fmtCount,
    pill: pill, pillNotCarried: pillNotCarried, waitingHref: waitingHref,
    nawaqis: nawaqis, nawBadge: nawBadge, statePill: statePill,
    imgSrc: imgSrc, meta: meta, loadItem: loadItem, loadDir: loadDir,
    homeCard: homeCard, rowHTML: rowHTML, dirCard: dirCard, searchRow: searchRow,
    normalize: normalize, PLACEHOLDER: PLACEHOLDER, DATA: DATA
  };
})();
