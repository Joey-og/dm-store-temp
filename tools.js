/* Health calculators for the Doctor Muhammad pharmacy store.
   All computation is client-side; nothing leaves the visitor's device.
   Pure logic lives on window.TC (also exported for headless tests);
   DOM wiring at the bottom binds each tools-*.html form by data-tool. */
var TC = (function () {
  'use strict';

  /* ---------- date helpers ---------- */
  function pdate(v) {
    if (!v) return null;
    var p = String(v).split('-');
    if (p.length !== 3) return null;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  function fmt(d) { return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear(); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function daysBetween(a, b) { return Math.round((b - a) / 864e5); }
  function todayStr() {
    var t = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate());
  }
  /* Gregorian y/m/d difference (same algorithm as the previous round, verified) */
  function ymdDiff(from, to) {
    var y = to.getFullYear() - from.getFullYear(),
        m = to.getMonth() - from.getMonth(),
        d = to.getDate() - from.getDate();
    if (d < 0) { m--; d += new Date(to.getFullYear(), to.getMonth(), 0).getDate(); }
    if (m < 0) { y--; m += 12; }
    return { y: y, m: m, d: d };
  }

  /* ---------- Hijri (Islamic Umalqura) via Intl ---------- */
  function hijriParts(date) {
    var parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(date);
    var o = {};
    parts.forEach(function (p) { if (p.type === 'day' || p.type === 'month' || p.type === 'year') o[p.type] = parseInt(p.value, 10); });
    return { y: o.year, m: o.month, d: o.day };
  }
  function hijriAge(dob, today) {
    var a = hijriParts(dob), b = hijriParts(today);
    var y = b.y - a.y, m = b.m - a.m, d = b.d - a.d;
    if (d < 0) {
      m--;
      var firstOfMonth = addDays(today, -(b.d - 1));      // Gregorian date of 1st of today's Hijri month
      var lastOfPrev = hijriParts(addDays(firstOfMonth, -1));
      d += lastOfPrev.d;                                   // length of previous Hijri month
    }
    if (m < 0) { y--; m += 12; }
    return { y: y, m: m, d: d };
  }
  function hijriLong(date) {
    return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  }
  function weekdayLong(date) {
    return new Intl.DateTimeFormat('ar-EG', { weekday: 'long' }).format(date);
  }

  /* ---------- calculators ---------- */
  function ageCalc(dobStr, today) {
    var dob = pdate(dobStr); today = today || new Date();
    if (!dob) return { error: 'من فضلك اختر تاريخ الميلاد.' };
    if (dob > today) return { error: 'تاريخ الميلاد لازم يكون قبل النهاردة.' };
    var g = ymdDiff(dob, today);
    return {
      greg: g,
      totalDays: daysBetween(dob, today),
      totalMonths: g.y * 12 + g.m,
      weekday: weekdayLong(dob),
      hijri: hijriAge(dob, today),
      hijriDob: hijriLong(dob)
    };
  }

  function pregnancyCalc(lmpStr, today) {
    var lmp = pdate(lmpStr); today = today || new Date();
    if (!lmp) return { error: 'من فضلك اختاري أول يوم في آخر دورة.' };
    var days = daysBetween(lmp, today);
    if (days < 0) return { error: 'تاريخ آخر دورة لازم يكون قبل النهاردة.' };
    var due = addDays(lmp, 280);
    var out = {
      due: due, dueStr: fmt(due), days: days,
      week: Math.floor(days / 7) + 1, dayInWeek: days % 7,
      remaining: 280 - days,
      progress: Math.max(0, Math.min(100, Math.round(days / 280 * 100)))
    };
    out.trimester = out.week <= 13 ? 'الأول' : (out.week <= 27 ? 'الثاني' : 'الثالث');
    out.overdue = days > 280;
    return out;
  }

  function ovulationCalc(lmpStr, cycle) {
    var lmp = pdate(lmpStr);
    if (!lmp || !cycle || cycle < 21 || cycle > 35) return { error: 'من فضلك املأ الخانات بقيم صحيحة (طول الدورة من 21 إلى 35 يوم).' };
    var next = addDays(lmp, cycle);
    var ov = addDays(next, -14);
    return {
      nextStr: fmt(next), ovStr: fmt(ov),
      fertileFromStr: fmt(addDays(ov, -5)), fertileToStr: fmt(addDays(ov, 1))
    };
  }

  function periodCalc(lmpStr, cycle, dur) {
    var lmp = pdate(lmpStr);
    if (!lmp || !cycle || cycle < 21 || cycle > 35 || !dur || dur < 2 || dur > 10) {
      return { error: 'من فضلك املأ الخانات بقيم صحيحة (طول الدورة من 21 إلى 35 يوم، ومدة الدورة من 2 إلى 10 أيام).' };
    }
    var list = [];
    for (var i = 1; i <= 3; i++) {
      var s = addDays(lmp, cycle * i);
      list.push({ startStr: fmt(s), endStr: fmt(addDays(s, dur - 1)) });
    }
    return { list: list };
  }

  var ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, high: 1.725, athlete: 1.9 };
  function caloriesCalc(sex, age, w, h, actKey) {
    if (!sex || !age || !w || !h || !ACTIVITY[actKey]) return { error: 'من فضلك املأ كل الخانات بقيم صحيحة.' };
    if (age < 10 || age > 100 || w < 25 || w > 400 || h < 100 || h > 250) return { error: 'في قيمة خارج النطاق المعقول، راجع الوزن والطول والعمر.' };
    var bmr = 10 * w + 6.25 * h - 5 * age + (sex === 'm' ? 5 : -161);
    var tdee = Math.round(bmr * ACTIVITY[actKey]);
    return { bmr: Math.round(bmr), maintain: tdee, lose: tdee - 500, gain: tdee + 500 };
  }

  function bmiCalc(w, h) {
    if (!w || !h || h < 50 || h > 250 || w < 10 || w > 500) return { error: 'من فضلك املأ الوزن والطول بقيم صحيحة.' };
    var m = h / 100, bmi = w / (m * m);
    var cat, cls;
    if (bmi < 18.5) { cat = 'نحافة'; cls = 'warn'; }
    else if (bmi < 25) { cat = 'وزن طبيعي'; cls = 'ok'; }
    else if (bmi < 30) { cat = 'زيادة وزن'; cls = 'warn'; }
    else { cat = 'سمنة'; cls = 'bad'; }
    return {
      bmi: bmi, bmiStr: bmi.toFixed(1), cat: cat, cls: cls,
      loStr: (18.5 * m * m).toFixed(1), hiStr: (24.9 * m * m).toFixed(1),
      barPct: Math.max(0, Math.min(100, (bmi - 14) / (40 - 14) * 100))
    };
  }

  /* ---------- WHO growth engine (LMS) ---------- */
  function lmsAt(table, x) {
    if (!table || !table.length) return null;
    if (x <= table[0][0]) return { L: table[0][1], M: table[0][2], S: table[0][3] };
    var last = table[table.length - 1];
    if (x >= last[0]) return { L: last[1], M: last[2], S: last[3] };
    for (var i = 1; i < table.length; i++) {
      if (x <= table[i][0]) {
        var a = table[i - 1], b = table[i], t = (x - a[0]) / (b[0] - a[0]);
        return { L: a[1] + (b[1] - a[1]) * t, M: a[2] + (b[2] - a[2]) * t, S: a[3] + (b[3] - a[3]) * t };
      }
    }
    return null;
  }
  function xAtZ(lms, z) {
    if (Math.abs(lms.L) < 1e-7) return lms.M * Math.exp(lms.S * z);
    return lms.M * Math.pow(1 + lms.L * lms.S * z, 1 / lms.L);
  }
  function zScore(lms, v) {
    var z;
    if (Math.abs(lms.L) < 1e-7) z = Math.log(v / lms.M) / lms.S;
    else z = (Math.pow(v / lms.M, lms.L) - 1) / (lms.L * lms.S);
    /* WHO adjustment beyond +/-3 SD (igrowup specification) */
    if (z > 3) { var s3 = xAtZ(lms, 3), s2 = xAtZ(lms, 2); z = 3 + (v - s3) / (s3 - s2); }
    else if (z < -3) { var n3 = xAtZ(lms, -3), n2 = xAtZ(lms, -2); z = -3 + (v - n3) / (n2 - n3); }
    return z;
  }
  function phi(z) { /* standard normal CDF, Abramowitz-Stegun 7.1.26 */
    var t = 1 / (1 + 0.2316419 * Math.abs(z));
    var d = 0.3989422804014327 * Math.exp(-z * z / 2);
    var p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return z > 0 ? 1 - p : p;
  }
  function metric(table, x, v) {
    var lms = lmsAt(table, x);
    if (!lms || !(v > 0)) return null;
    var z = zScore(lms, v);
    return {
      value: v, z: z, pct: phi(z) * 100,
      median: lms.M, lo: xAtZ(lms, -2), hi: xAtZ(lms, 2)
    };
  }

  function growthCalc(D, inp) {
    var dob = pdate(inp.dob), meas = pdate(inp.meas);
    if (!dob || !meas) return { error: 'من فضلك اختر تاريخ الميلاد وتاريخ القياس.' };
    if (meas < dob) return { error: 'تاريخ القياس لازم يكون بعد تاريخ الميلاد.' };
    if (!inp.weight || inp.weight <= 0 || !inp.len || inp.len <= 0) return { error: 'من فضلك املأ الوزن والطول بقيم صحيحة.' };
    var ageDays = daysBetween(dob, meas);
    var ageM = ageDays / 30.4375;
    if (ageM > 229) return { error: 'الحاسبة دي للأطفال والمراهقين لحد 19 سنة.' };
    var sex = inp.sex === 'f' ? 'f' : 'm';
    var young = ageM < 24;
    /* WHO: convert the measurement to the standard for the age
       (recumbent length under 2y, standing height from 2y; difference 0.7 cm) */
    var stdLen = inp.len;
    if (young && inp.position === 'standing') stdLen = inp.len + 0.7;
    if (!young && inp.position === 'lying') stdLen = inp.len - 0.7;

    var out = { ageText: ymdDiff(dob, meas), ageMonths: ageM, sex: sex, stdLen: stdLen, notes: [] };

    var wfaT = ageM <= 60 ? D.wfa[sex] : (ageM <= 121 ? D.wfa07[sex] : null);
    out.wfa = wfaT ? metric(wfaT, ageM, inp.weight) : null;
    if (!out.wfa) out.notes.push('الوزن مقابل العمر: منظمة الصحة العالمية لا تنشر مرجعا له بعد عمر 10 سنوات.');

    var lhT = young ? D.lhfa_len[sex] : (ageM <= 60 ? D.lhfa_hgt[sex] : D.hfa07[sex]);
    out.lhfa = metric(lhT, ageM, stdLen);

    var bmi = inp.weight / Math.pow(stdLen / 100, 2);
    out.bmiVal = bmi;
    out.bmifa = metric(ageM <= 60 ? D.bmifa[sex] : D.bfa07[sex], ageM, bmi);

    if (young) {
      out.wfh = (stdLen >= 45 && stdLen <= 110) ? metric(D.wfl[sex], stdLen, inp.weight) : null;
      out.wfhName = 'الوزن مقابل الطول';
      if (!out.wfh) out.notes.push('الوزن مقابل الطول: الطول خارج نطاق جدول المنظمة (45 إلى 110 سم).');
    } else if (ageM <= 60) {
      out.wfh = (stdLen >= 65 && stdLen <= 120) ? metric(D.wfh[sex], stdLen, inp.weight) : null;
      out.wfhName = 'الوزن مقابل الطول';
      if (!out.wfh) out.notes.push('الوزن مقابل الطول: الطول خارج نطاق جدول المنظمة (65 إلى 120 سم).');
    } else {
      out.wfh = null;
      out.notes.push('الوزن مقابل الطول: لا يوجد مرجع له من منظمة الصحة بعد عمر 5 سنوات، ويُستخدم مؤشر كتلة الجسم مقابل العمر بدلا منه.');
    }

    if (inp.head && inp.head > 0) {
      if (ageM <= 60) out.hcfa = metric(D.hcfa[sex], ageM, inp.head);
      else { out.hcfa = null; out.notes.push('محيط الرأس مقابل العمر: مرجعه متاح لحد عمر 5 سنوات فقط.'); }
    }
    return out;
  }

  return {
    pdate: pdate, fmt: fmt, addDays: addDays, daysBetween: daysBetween, todayStr: todayStr,
    age: ageCalc, pregnancy: pregnancyCalc, ovulation: ovulationCalc, period: periodCalc,
    calories: caloriesCalc, bmi: bmiCalc, growth: growthCalc,
    _lmsAt: lmsAt, _zScore: zScore, _phi: phi, _metric: metric
  };
})();

if (typeof module !== 'undefined' && module.exports) { module.exports = TC; }

/* ---------- DOM wiring (browser only) ---------- */
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', function () {
    var form = document.getElementById('toolForm');
    if (!form) return;
    var kind = form.getAttribute('data-tool');
    var res = document.getElementById('toolRes');
    function val(id) { var el = document.getElementById(id); return el ? el.value : ''; }
    function num(id) { var v = parseFloat(val(id)); return isNaN(v) ? null : v; }
    function show(html) { res.innerHTML = html; res.hidden = false; res.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    function fail(msg) { show('<p><b>' + msg + '</b></p>'); }
    function pill(txt, cls) { return '<span class="pill ' + cls + '">' + txt + '</span>'; }
    function r1(x) { return Math.round(x * 10) / 10; }

    var measEl = document.getElementById('in_meas');
    if (measEl && !measEl.value) measEl.value = TC.todayStr();

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (kind === 'age') {
        var a = TC.age(val('in_dob'));
        if (a.error) return fail(a.error);
        show('<p>' + pill('العمر بالميلادي', 'ok') + '</p>' +
          '<p>عمرك: <b>' + a.greg.y + ' سنة و' + a.greg.m + ' شهر و' + a.greg.d + ' يوم</b> (إجمالي ' + a.totalDays.toLocaleString('en') + ' يوم).</p>' +
          '<p>اتولدت يوم <b>' + a.weekday + '</b>.</p>' +
          '<p>' + pill('العمر بالهجري', 'ok') + '</p>' +
          '<p>عمرك بالهجري: <b>' + a.hijri.y + ' سنة و' + a.hijri.m + ' شهر و' + a.hijri.d + ' يوم</b>.</p>' +
          '<p>تاريخ ميلادك بالهجري: ' + a.hijriDob + '.</p>');
      }
      else if (kind === 'pregnancy') {
        var p = TC.pregnancy(val('in_lmp'));
        if (p.error) return fail(p.error);
        var html = '<p>' + pill('الثلث ' + p.trimester + ' من الحمل', 'ok') + '</p>' +
          '<p>موعد الولادة المتوقع: <b>' + p.dueStr + '</b>.</p>' +
          '<p>أنتِ دلوقتي في <b>الأسبوع ' + p.week + '</b> (اليوم ' + (p.dayInWeek + 1) + ' منه)، وعدى ' + p.days + ' يوم من آخر دورة.</p>' +
          '<div class="prog"><span style="width:' + p.progress + '%"></span></div>' +
          '<p>أنجزتِ حوالي <b>' + p.progress + '%</b> من مدة الحمل';
        html += p.overdue ? '، وتاريخ الولادة المتوقع عدى من ' + (-p.remaining) + ' يوم، فالمتابعة مع الطبيب دلوقتي أهم من أي وقت.</p>'
                          : '، وفاضل حوالي <b>' + p.remaining + ' يوم</b> على الموعد المتوقع.</p>';
        show(html);
      }
      else if (kind === 'ovulation') {
        var o = TC.ovulation(val('in_lmp'), num('in_cycle'));
        if (o.error) return fail(o.error);
        show('<p>' + pill('يوم التبويض المتوقع: ' + o.ovStr, 'ok') + '</p>' +
          '<p>أيام الخصوبة الأعلى: من <b>' + o.fertileFromStr + '</b> إلى <b>' + o.fertileToStr + '</b>.</p>' +
          '<p>الدورة الجاية متوقعة يوم <b>' + o.nextStr + '</b>.</p>' +
          '<p>الحساب ده تقديري وبيعتمد على انتظام الدورة، وممكن يختلف من شهر للتاني.</p>');
      }
      else if (kind === 'period') {
        var per = TC.period(val('in_lmp'), num('in_cycle'), num('in_dur'));
        if (per.error) return fail(per.error);
        var rows = per.list.map(function (it, i) {
          return '<div class="perrow"><b>الدورة ' + (i + 1) + ':</b> من ' + it.startStr + ' إلى ' + it.endStr + '</div>';
        }).join('');
        show('<p>' + pill('الدورات الجاية المتوقعة', 'ok') + '</p>' + rows +
          '<p>التواريخ تقديرية وبتتغير مع أي تغير في طول دورتك المعتاد.</p>');
      }
      else if (kind === 'calories') {
        var c = TC.calories(val('in_sex'), num('in_age'), num('in_w'), num('in_h'), val('in_act'));
        if (c.error) return fail(c.error);
        show('<p>' + pill('احتياجك اليومي: ' + c.maintain.toLocaleString('en') + ' سعرة', 'ok') + '</p>' +
          '<p>معدل الحرق الأساسي (جسمك بيحرقه في الراحة التامة): <b>' + c.bmr.toLocaleString('en') + ' سعرة</b>.</p>' +
          '<p>للحفاظ على وزنك: <b>' + c.maintain.toLocaleString('en') + ' سعرة</b> يوميا.<br>' +
          'لإنقاص الوزن تدريجيا: حوالي <b>' + c.lose.toLocaleString('en') + ' سعرة</b> يوميا.<br>' +
          'لزيادة الوزن تدريجيا: حوالي <b>' + c.gain.toLocaleString('en') + ' سعرة</b> يوميا.</p>');
      }
      else if (kind === 'bmi') {
        var b = TC.bmi(num('in_w'), num('in_h'));
        if (b.error) return fail(b.error);
        show('<p>' + pill('مؤشر كتلة الجسم: ' + b.bmiStr + ' - ' + b.cat, b.cls) + '</p>' +
          '<p>المؤشر بيتحسب من الوزن والطول، وقيمته عندك <b>' + b.bmiStr + '</b> وده بيتحط في فئة <b>' + b.cat + '</b>.</p>' +
          '<div class="bmibar" dir="ltr"><span class="s1"></span><span class="s2"></span><span class="s3"></span><span class="s4"></span><i style="left:' + b.barPct + '%"></i></div>' +
          '<p>نطاق الوزن الطبيعي لطولك: من <b>' + b.loStr + '</b> إلى <b>' + b.hiStr + ' كجم</b>.</p>' +
          '<p>المؤشر مقياس عام ومش بيفرق بين العضلات والدهون، فلو طبيعة جسمك رياضية خلي الحكم النهائي للطبيب.</p>');
      }
      else if (kind === 'growth') {
        if (typeof WHO_DATA === 'undefined') return fail('بيانات النمو لم تحمل، حدث الصفحة وحاول تاني.');
        var g = TC.growth(WHO_DATA, {
          sex: val('in_sex'), dob: val('in_dob'), meas: val('in_meas'),
          weight: num('in_w'), len: num('in_len'), position: val('in_pos'), head: num('in_head')
        });
        if (g.error) return fail(g.error);
        var sexWord = g.sex === 'f' ? 'بنت' : 'ولد';
        function pctTxt(p) { return p < 0.5 ? 'أقل من 1' : (p > 99.5 ? 'أكثر من 99' : String(Math.round(p))); }
        function zTxt(z) { return (z > 0 ? '+' : '') + z.toFixed(2); }
        function catOf(key, z) {
          if (key === 'wfa') {
            if (z < -3) return ['نقص وزن شديد', 'bad'];
            if (z < -2) return ['أقل من الطبيعي', 'warn'];
            if (z <= 2) return ['وزن طبيعي لعمره', 'ok'];
            if (z <= 3) return ['أعلى من المعتاد', 'warn'];
            return ['مرتفع جدا', 'bad'];
          }
          if (key === 'lhfa') {
            if (z < -3) return ['قصر قامة شديد', 'bad'];
            if (z < -2) return ['أقصر من المعتاد', 'warn'];
            if (z <= 2) return ['طول طبيعي لعمره', 'ok'];
            return ['أطول من المعتاد', 'ok'];
          }
          if (key === 'hcfa') {
            if (z < -3) return ['صغير جدا', 'bad'];
            if (z < -2) return ['أصغر من المعتاد', 'warn'];
            if (z <= 2) return ['محيط رأس طبيعي', 'ok'];
            if (z <= 3) return ['أكبر من المعتاد', 'warn'];
            return ['كبير جدا', 'bad'];
          }
          /* wfh + bmifa share WHO cut-offs */
          if (z < -3) return ['نحافة شديدة', 'bad'];
          if (z < -2) return ['نحافة', 'warn'];
          if (z <= 1) return ['وزن طبيعي لطوله', 'ok'];
          if (z <= 2) return ['احتمال زيادة وزن', 'warn'];
          if (z <= 3) return ['زيادة وزن', 'warn'];
          return ['سمنة', 'bad'];
        }
        var metrics = [];
        if (g.wfa) metrics.push({ key: 'wfa', name: 'الوزن مقابل العمر', unit: 'كجم', m: g.wfa, sent: 'وزن طفلك' });
        if (g.lhfa) metrics.push({ key: 'lhfa', name: 'الطول مقابل العمر', unit: 'سم', m: g.lhfa, sent: 'طول طفلك' });
        if (g.bmifa) metrics.push({ key: 'bmifa', name: 'مؤشر كتلة الجسم مقابل العمر', unit: '', m: g.bmifa, sent: 'مؤشر كتلة جسم طفلك', val: g.bmiVal });
        if (g.wfh) metrics.push({ key: 'wfh', name: g.wfhName, unit: 'كجم', m: g.wfh, sent: 'وزن طفلك' });
        if (g.hcfa) metrics.push({ key: 'hcfa', name: 'محيط الرأس مقابل العمر', unit: 'سم', m: g.hcfa, sent: 'محيط رأس طفلك' });
        var worst = 0;
        metrics.forEach(function (it) { var c = catOf(it.key, it.m.z); it.cat = c[0]; it.cls = c[1]; if (c[1] === 'bad') worst = 2; else if (c[1] === 'warn' && worst < 1) worst = 1; });
        var overall = worst === 2 ? ['في قياس خارج النطاق الطبيعي، يستحسن مراجعة طبيب الأطفال', 'bad']
                    : worst === 1 ? ['النمو قريب من حدود الطبيعي في قياس أو أكثر، تابع المسار', 'warn']
                    : ['النمو ضمن الطبيعي حسب القياسات', 'ok'];
        var ageT = g.ageText;
        var html = '<p>' + pill(overall[0], overall[1]) + '</p>' +
          '<p>عمر الطفل يوم القياس: <b>' + ageT.y + ' سنة و' + ageT.m + ' شهر و' + ageT.d + ' يوم</b>، والمقارنة معمولة مع ' + (g.sex === 'f' ? 'البنات' : 'الأولاد') + ' الأصحاء حسب معايير منظمة الصحة العالمية.</p>';
        html += '<p class="calcnote">النسبة جنب كل قياس معناها طفلك أعلى من كام في المية من الأطفال اللي في سنه، ورقم «البعد عن المتوسط» صفر يعني القياس في المتوسط بالظبط، وكل ما يبعد عن الصفر يبقى القياس أبعد عن المتوسط.</p>';
        html += '<div class="sumgrid">' + metrics.map(function (it) {
          return '<div class="sumcard"><span>' + it.name + '</span><b>النسبة ' + pctTxt(it.m.pct) + '%</b><span class="pill ' + it.cls + '">' + it.cat + '</span></div>';
        }).join('') + '</div>';
        html += metrics.map(function (it) {
          var v = it.val !== undefined ? it.val : it.m.value;
          var vStr = r1(v) + (it.unit ? ' ' + it.unit : '');
          return '<div class="metric"><div class="mhead"><b>' + it.name + '</b>' + pill(it.cat, it.cls) + '</div>' +
            '<p>' + it.sent + ' ' + vStr + ' أعلى من <b>' + pctTxt(it.m.pct) + '%</b> من ' + (g.sex === 'f' ? 'البنات' : 'الأولاد') + ' الأصحاء في نفس ' + (it.key === 'wfh' ? 'الطول' : 'العمر') + '.</p>' +
            '<div class="pctbar" dir="ltr"><i style="left:' + Math.max(0, Math.min(100, it.m.pct)) + '%"></i></div>' +
            '<div class="pctscale" dir="ltr"><span>0%</span><span>50%</span><span>100%</span></div>' +
            '<div class="statgrid">' +
            '<div class="statbox"><span>القياس</span><b>' + vStr + '</b></div>' +
            '<div class="statbox"><span>المتوسط في نفس ' + (it.key === 'wfh' ? 'الطول' : 'العمر') + '</span><b>' + r1(it.m.median) + (it.unit ? ' ' + it.unit : '') + '</b></div>' +
            '<div class="statbox"><span>المعدل الطبيعي</span><b>' + r1(it.m.lo) + ' - ' + r1(it.m.hi) + (it.unit ? ' ' + it.unit : '') + '</b></div>' +
            '<div class="statbox"><span>البعد عن المتوسط</span><b>' + zTxt(it.m.z) + '</b></div>' +
            '</div></div>';
        }).join('');
        if (g.notes.length) html += '<p class="calcnote">' + g.notes.join('<br>') + '</p>';
        show(html);
      }
    });
  });
}
