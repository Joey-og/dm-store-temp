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

  /* ---------- extended calculators (2026-12-09 deepening round) ----------
     The original calculators above are unchanged. These add the richer
     outputs: pregnancy by five methods with week-by-week fetal data, age
     with Hijri input and totals, ovulation with peak days and test dates,
     multi-cycle period forecasts with today's phase, calories with macro
     plans and water, BMI with ideal-weight formulas and body-fat estimate. */

  /* Hijri (y, m, d) -> Gregorian Date, by binary search over Intl Umalqura.
     Hijri tuples increase monotonically with the Gregorian date. */
  function hijriToGregorian(hy, hm, hd) {
    if (!hy || !hm || !hd || hm < 1 || hm > 12 || hd < 1 || hd > 30 || hy < 1300 || hy > 1600) return null;
    function cmp(date) {
      var p = hijriParts(date);
      if (p.y !== hy) return p.y < hy ? -1 : 1;
      if (p.m !== hm) return p.m < hm ? -1 : 1;
      if (p.d !== hd) return p.d < hd ? -1 : 1;
      return 0;
    }
    /* rough estimate: 1/1/1445 AH = 19/7/2023, Hijri year ~354.37 days */
    var estDays = Math.round((hy - 1445) * 354.367 + (hm - 1) * 29.53 + (hd - 1));
    var anchor = new Date(2023, 6, 19);
    var lo = addDays(anchor, estDays - 45), hi = addDays(anchor, estDays + 45);
    while (daysBetween(lo, hi) > 0) {
      var mid = addDays(lo, Math.floor(daysBetween(lo, hi) / 2));
      var c = cmp(mid);
      if (c === 0) return mid;
      if (c < 0) lo = addDays(mid, 1); else hi = addDays(mid, -1);
    }
    return cmp(lo) === 0 ? lo : null; /* null: that Hijri date does not exist (e.g. 30th of a 29-day month) */
  }
  function dateToStr(d) {
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function ageX(dobStr, today) {
    var base = ageCalc(dobStr, today);
    if (base.error) return base;
    var dob = pdate(dobStr); today = today || new Date();
    var nb = new Date(today.getFullYear(), dob.getMonth(), dob.getDate());
    if (dob.getMonth() === 1 && dob.getDate() === 29 && nb.getDate() !== 29) nb = new Date(today.getFullYear(), 1, 28);
    if (daysBetween(today, nb) < 0) {
      nb = new Date(today.getFullYear() + 1, dob.getMonth(), dob.getDate());
      if (dob.getMonth() === 1 && dob.getDate() === 29 && nb.getDate() !== 29) nb = new Date(today.getFullYear() + 1, 1, 28);
    }
    base.totalWeeks = Math.floor(base.totalDays / 7);
    base.totalHours = base.totalDays * 24;
    base.totalMinutes = base.totalDays * 1440;
    base.nextBirthdayStr = fmt(nb);
    base.daysToBirthday = daysBetween(today, nb);
    base.turningAge = nb.getFullYear() - dob.getFullYear();
    base.day10000Str = fmt(addDays(dob, 10000));
    return base;
  }

  /* week-by-week fetal development: [size analogy, length, weight, note]
     Average published figures, for orientation only. */
  var FETAL = {
    4: ['بذرة خشخاش', '0.2 سم', 'أقل من 1 جم', 'بيتكون الأنبوب العصبي اللي هيبقى المخ والحبل الشوكي، وبداية القلب.'],
    5: ['حبة سمسم', '0.3 سم', 'أقل من 1 جم', 'القلب بيبدأ ينبض، وملامح الوجه الأولى بتظهر.'],
    6: ['حبة عدس', '0.6 سم', 'حوالي 1 جم', 'براعم الدراعين والرجلين بتظهر، ونبض القلب بيبقى أوضح في السونار.'],
    7: ['حبة توت أزرق', '1 سم', 'حوالي 1 جم', 'المخ بينمو بسرعة كبيرة، والأصابع بتبدأ تتكون.'],
    8: ['حبة فاصوليا', '1.6 سم', 'حوالي 1 جم', 'كل الأعضاء الأساسية اتكونت، والجنين بيبدأ حركات بسيطة.'],
    9: ['حبة عنب', '2.3 سم', 'حوالي 2 جم', 'الذيل الجنيني بيختفي، وأصابع الإيدين والرجلين بتبان بوضوح.'],
    10: ['حبة فراولة', '3.1 سم', 'حوالي 4 جم', 'المفاصل بتشتغل، والأظافر بتبدأ تتكون.'],
    11: ['حبة ليمون أخضر', '4.1 سم', 'حوالي 7 جم', 'براعم الأسنان بتتكون، والجنين يقدر يفتح ويقفل صوابعه.'],
    12: ['حبة برقوق', '5.4 سم', 'حوالي 14 جم', 'ردود الأفعال بتبدأ، وده وقت سونار قياس الشفافية القفوية تقريبا.'],
    13: ['قرن بسلة', '7.4 سم', 'حوالي 23 جم', 'بصمات الأصابع بتتكون، والأمعاء بترجع لمكانها الطبيعي في البطن.'],
    14: ['ليمونة', '8.7 سم', 'حوالي 43 جم', 'الجنين بيبدأ يعمل تعبيرات بوشه، والكبد بيبدأ شغله.'],
    15: ['تفاحة', '10.1 سم', 'حوالي 70 جم', 'الجنين بيحس بالضوء من بره البطن، والهيكل العظمي بيقوى.'],
    16: ['حبة أفوكادو', '11.6 سم', 'حوالي 100 جم', 'العينين والودنين بقوا في مكانهم تقريبا، والحركة بتزيد.'],
    17: ['حبة كمثرى', '13 سم', 'حوالي 140 جم', 'طبقة واقية بيضاء (الطلاء الدهني) بتبدأ تتكون على الجلد.'],
    18: ['حبة فلفل رومي', '14.2 سم', 'حوالي 190 جم', 'الأذن الداخلية اكتملت، والجنين ممكن يبدأ يسمع.'],
    19: ['حبة طماطم كبيرة', '15.3 سم', 'حوالي 240 جم', 'الحواس بتتطور بسرعة، والطلاء الدهني بيزيد.'],
    20: ['موزة', '25.7 سم', 'حوالي 300 جم', 'وصلتِ لنص الحمل، وده وقت سونار فحص الأعضاء التفصيلي المعتاد.'],
    21: ['حبة جزر كبيرة', '26.7 سم', 'حوالي 360 جم', 'حركات الجنين بتبقى أوضح وبتتحس أكتر.'],
    22: ['حبة بابايا صغيرة', '27.8 سم', 'حوالي 430 جم', 'الشفايف والحواجب باينة، والعينين لسه مقفولين.'],
    23: ['حبة جريب فروت', '28.9 سم', 'حوالي 500 جم', 'الجنين بيبدأ يميز الأصوات اللي حواليه أكتر.'],
    24: ['شمامة صغيرة', '30 سم', 'حوالي 600 جم', 'الرئتين بتتفرع وبتتطور، والجلد لسه رقيق وشفاف.'],
    25: ['قرنبيطة', '34.6 سم', 'حوالي 660 جم', 'الجنين بيستجيب لصوتك، وشعره بيبدأ يبان.'],
    26: ['حبة خس', '35.6 سم', 'حوالي 760 جم', 'العينين بيبدأوا يفتحوا، والرئتين بيكملوا نمو.'],
    27: ['حبة كرنب', '36.6 سم', 'حوالي 875 جم', 'الجنين بينام ويصحى بانتظام، والمخ بينمو بسرعة.'],
    28: ['باذنجانة كبيرة', '37.6 سم', 'حوالي 1 كجم', 'الجنين بيرمش، والرموش اتكونت.'],
    29: ['قرعة صغيرة', '38.6 سم', 'حوالي 1.15 كجم', 'العضلات والرئتين بيكملوا نضج، والراس بتكبر عشان المخ.'],
    30: ['حبة كرنب كبيرة', '39.9 سم', 'حوالي 1.3 كجم', 'المخ بيتطور بسرعة وبيتكون فيه تجاعيد أكتر.'],
    31: ['جوزة هند', '41.1 سم', 'حوالي 1.5 كجم', 'الجنين يقدر يدير راسه، وحركاته بقت قوية.'],
    32: ['حزمة كرفس', '42.4 سم', 'حوالي 1.7 كجم', 'أظافر الرجلين اكتملت، والجنين بيتدرب على حركات التنفس.'],
    33: ['أناناسة', '43.7 سم', 'حوالي 1.9 كجم', 'عضم الجمجمة لسه لين، وده بيسهل الولادة بعد كده.'],
    34: ['شمامة', '45 سم', 'حوالي 2.15 كجم', 'الجهاز العصبي والرئتين بيكملوا نضج.'],
    35: ['شمامة عسلية', '46.2 سم', 'حوالي 2.4 كجم', 'الكلى اكتملت، والكبد بيبدأ يشتغل.'],
    36: ['حزمة خس روماني', '47.4 سم', 'حوالي 2.6 كجم', 'الجنين بيتمرن على المص والبلع استعدادا للرضاعة.'],
    37: ['قرعة كبيرة', '48.6 سم', 'حوالي 2.9 كجم', 'الحمل بقى مكتمل مبكر، والجنين بيستعد للولادة.'],
    38: ['حبة بطيخ صغيرة', '49.5 سم', 'حوالي 3.1 كجم', 'المخ والأعصاب بيكملوا تطورهم لحد يوم الولادة.'],
    39: ['بطيخة صغيرة', '50.7 سم', 'حوالي 3.3 كجم', 'الحمل مكتمل، والجنين جاهز تقريبا للخروج.'],
    40: ['بطيخة', '51.7 سم', 'حوالي 3.5 كجم', 'ده أسبوع موعد الولادة المتوقع، ونسبة قليلة بس من الأطفال بييجوا في اليوم بالظبط.']
  };
  var PREG_MONTHS = [[4, 1], [8, 2], [13, 3], [17, 4], [22, 5], [27, 6], [31, 7], [35, 8], [40, 9]];
  function pregMonth(week) {
    for (var i = 0; i < PREG_MONTHS.length; i++) if (week <= PREG_MONTHS[i][0]) return PREG_MONTHS[i][1];
    return 9;
  }

  /* Pregnancy from any of the five methods. Everything is reduced to the
     implied first day of the last period, then the same math as the
     original LMP calculator applies. */
  function pregnancyBy(method, v, today) {
    today = today || new Date();
    var lmp = null;
    if (method === 'lmp') {
      lmp = pdate(v.lmp);
      if (!lmp) return { error: 'من فضلك اختاري أول يوم في آخر دورة.' };
    } else if (method === 'conc') {
      var c = pdate(v.conc);
      if (!c) return { error: 'من فضلك اختاري تاريخ الإخصاب.' };
      lmp = addDays(c, -14);
    } else if (method === 'ivf') {
      var t = pdate(v.ivf);
      if (!t) return { error: 'من فضلك اختاري تاريخ إرجاع الأجنة.' };
      lmp = addDays(t, -(v.day === 5 ? 19 : 17));
    } else if (method === 'us') {
      var s = pdate(v.us), ga = (v.weeks || 0) * 7 + (v.days || 0);
      if (!s || ga <= 0 || ga >= 280) return { error: 'من فضلك اختاري تاريخ السونار وعمر الحمل وقتها بالأسابيع والأيام.' };
      lmp = addDays(s, -ga);
    } else if (method === 'edd') {
      var e = pdate(v.edd);
      if (!e) return { error: 'من فضلك اختاري موعد الولادة المعروف.' };
      lmp = addDays(e, -280);
    } else {
      return { error: 'طريقة حساب غير معروفة.' };
    }
    var due = addDays(lmp, 280);
    var days = daysBetween(lmp, today);
    var out = {
      due: due, dueStr: fmt(due), dueHijri: hijriLong(due),
      lmpStr: fmt(lmp), concStr: fmt(addDays(lmp, 14)), days: days,
      remaining: 280 - days,
      endT1Str: fmt(addDays(lmp, 91)), endT2Str: fmt(addDays(lmp, 189)),
      fullTermStr: fmt(addDays(lmp, 259)),
      notStarted: days < 0
    };
    if (days >= 0) {
      out.week = Math.floor(days / 7) + 1;
      out.dayInWeek = days % 7;
      out.progress = Math.max(0, Math.min(100, Math.round(days / 280 * 100)));
      out.trimester = out.week <= 13 ? 'الأول' : (out.week <= 27 ? 'الثاني' : 'الثالث');
      out.month = pregMonth(Math.min(out.week, 40));
      out.overdue = days > 280;
      out.fetal = FETAL[Math.max(4, Math.min(40, out.week))] || null;
    }
    return out;
  }

  function ovulationX(lmpStr, cycle) {
    var base = ovulationCalc(lmpStr, cycle);
    if (base.error) return base;
    var lmp = pdate(lmpStr);
    var ov = addDays(lmp, cycle - 14);
    base.peakFromStr = fmt(addDays(ov, -2));
    base.peakToStr = fmt(ov);
    base.bloodTestStr = fmt(addDays(ov, 11));
    base.homeTestStr = base.nextStr;
    base.eddStr = fmt(addDays(lmp, 280));
    base.cycles = [];
    for (var i = 1; i <= 3; i++) {
      var s = addDays(lmp, cycle * i), o2 = addDays(s, cycle - 14);
      base.cycles.push({
        startStr: fmt(s), ovStr: fmt(o2),
        fertileFromStr: fmt(addDays(o2, -5)), fertileToStr: fmt(addDays(o2, 1))
      });
    }
    return base;
  }

  function periodN(lmpStr, cycle, dur, n, today) {
    var lmp = pdate(lmpStr);
    if (!lmp || !cycle || cycle < 21 || cycle > 35 || !dur || dur < 2 || dur > 10) {
      return { error: 'من فضلك املأ الخانات بقيم صحيحة (طول الدورة من 21 إلى 35 يوم، ومدة الدورة من 2 إلى 10 أيام).' };
    }
    var list = [];
    for (var i = 1; i <= n; i++) {
      var s = addDays(lmp, cycle * i), ov = addDays(s, cycle - 14);
      list.push({
        startStr: fmt(s), endStr: fmt(addDays(s, dur - 1)), ovStr: fmt(ov),
        fertileFromStr: fmt(addDays(ov, -5)), fertileToStr: fmt(addDays(ov, 1))
      });
    }
    var out = { list: list };
    today = today || new Date();
    var since = daysBetween(lmp, today);
    if (since >= 0) {
      var pos = since % cycle, ovOff = cycle - 14;
      var phase;
      if (pos < dur) phase = { name: 'مرحلة الحيض', txt: 'أنتِ في أيام الدورة نفسها. الراحة والأكل الغني بالحديد بيساعدوا في الأيام دي.' };
      else if (pos < ovOff - 5) phase = { name: 'الطور الجريبي', txt: 'جسمك بيجهز بويضة جديدة، والطاقة والمزاج بيتحسنوا تدريجيا عند معظم السيدات.' };
      else if (pos <= ovOff + 1) phase = { name: 'أيام التبويض والخصوبة', txt: 'دي أعلى أيام الخصوبة في دورتك، والتبويض المتوقع حوالين اليوم ده.' };
      else phase = { name: 'الطور الأصفري (ما قبل الدورة)', txt: 'جسمك بيستعد للدورة الجاية، وأعراض ما قبل الدورة زي التوتر وحساسية الصدر ممكن تظهر في الأيام دي.' };
      out.phase = { dayNum: pos + 1, name: phase.name, txt: phase.txt };
    }
    return out;
  }

  var MACRO_PLANS = [
    { key: 'balanced', name: 'متوازن', p: 20, c: 50, f: 30 },
    { key: 'hipro', name: 'عالي البروتين', p: 30, c: 40, f: 30 },
    { key: 'lowcarb', name: 'قليل الكربوهيدرات', p: 30, c: 25, f: 45 }
  ];
  function macrosFor(cal) {
    return MACRO_PLANS.map(function (pl) {
      return {
        name: pl.name,
        proteinG: Math.round(cal * pl.p / 100 / 4),
        carbsG: Math.round(cal * pl.c / 100 / 4),
        fatG: Math.round(cal * pl.f / 100 / 9)
      };
    });
  }
  function caloriesX(sex, age, w, h, actKey, bfPct) {
    var base = caloriesCalc(sex, age, w, h, actKey);
    if (base.error) return base;
    var hb = sex === 'm' ? 88.362 + 13.397 * w + 4.799 * h - 5.677 * age
                         : 447.593 + 9.247 * w + 3.098 * h - 4.330 * age;
    base.hbBmr = Math.round(hb);
    if (bfPct && bfPct >= 3 && bfPct <= 60) {
      base.kmBmr = Math.round(370 + 21.6 * w * (1 - bfPct / 100));
    }
    base.macros = macrosFor(base.maintain);
    base.sugar10G = Math.round(base.maintain * 0.10 / 4);
    base.sugar5G = Math.round(base.maintain * 0.05 / 4);
    var waterMl = Math.round(w * 35);
    base.waterL = (waterMl / 1000).toFixed(1);
    base.waterCups = Math.round(waterMl / 240);
    return base;
  }

  function bmiX(w, h, sex, age) {
    var base = bmiCalc(w, h);
    if (base.error) return base;
    var m = h / 100, inches = h / 2.54, over = inches - 60, male = sex === 'm';
    base.ideal = {
      devine: (male ? 50 : 45.5) + 2.3 * over,
      robinson: (male ? 52 : 49) + (male ? 1.9 : 1.7) * over,
      miller: (male ? 56.2 : 53.1) + (male ? 1.41 : 1.36) * over,
      hamwi: (male ? 48 : 45.5) + (male ? 2.7 : 2.2) * over
    };
    var lo = 18.5 * m * m, hi = 24.9 * m * m;
    base.toLose = base.bmi >= 25 ? Math.round((w - hi) * 10) / 10 : 0;
    base.toGain = base.bmi < 18.5 ? Math.round((lo - w) * 10) / 10 : 0;
    if (age && age >= 18 && age <= 100) {
      var bf = 1.20 * base.bmi + 0.23 * age - 10.8 * (male ? 1 : 0) - 5.4;
      base.bodyFat = Math.round(bf * 10) / 10;
      base.fatMass = Math.round(w * bf / 100 * 10) / 10;
      var cats = male ? [[5, 'دهون أساسية'], [13, 'رياضي'], [17, 'لياقة جيدة'], [24, 'متوسط'], [1e9, 'مرتفع (سمنة)']]
                      : [[13, 'دهون أساسية'], [20, 'رياضية'], [24, 'لياقة جيدة'], [31, 'متوسط'], [1e9, 'مرتفع (سمنة)']];
      for (var i = 0; i < cats.length; i++) if (bf <= cats[i][0]) { base.bodyFatCat = cats[i][1]; break; }
    }
    return base;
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
    ageX: ageX, pregnancyBy: pregnancyBy, ovulationX: ovulationX, periodN: periodN,
    caloriesX: caloriesX, bmiX: bmiX, hijriToGregorian: hijriToGregorian,
    dateToStr: dateToStr, hijriLong: hijriLong,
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

    /* method tabs inside the card (pregnancy methods, age input mode):
       toggle the active tab + its pane, and swap the button label if the
       tab carries data-btn. Panes are the form's [data-pane] blocks. */
    function activePane() {
      var on = form.querySelector('.tctab.on');
      return on ? on.getAttribute('data-pane') : null;
    }
    var tabs = form.querySelectorAll('.tctab');
    if (tabs.length) {
      var submitBtn = form.querySelector('.tcbtn');
      function applyPanes(target) {
        form.querySelectorAll('.tcpane').forEach(function (pn) {
          var active = pn.getAttribute('data-pane') === target;
          pn.hidden = !active;
          pn.querySelectorAll('input, select').forEach(function (inp) { inp.disabled = !active; });
        });
      }
      tabs.forEach(function (tab) {
        tab.addEventListener('click', function () {
          tabs.forEach(function (t) { t.classList.toggle('on', t === tab); });
          applyPanes(tab.getAttribute('data-pane'));
          if (submitBtn && tab.getAttribute('data-btn')) submitBtn.textContent = tab.getAttribute('data-btn');
        });
      });
      var firstOn = form.querySelector('.tctab.on');
      if (firstOn) applyPanes(firstOn.getAttribute('data-pane'));
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (kind === 'age') {
        var dobStr = val('in_dob');
        if (activePane() === 'hijri') {
          var hg = TC.hijriToGregorian(num('in_hy'), num('in_hm'), num('in_hd'));
          if (!hg) return fail('من فضلك اكتب تاريخ ميلاد هجري صحيح (يوم وشهر وسنة).');
          dobStr = TC.dateToStr(hg);
        }
        var a = TC.ageX(dobStr);
        if (a.error) return fail(a.error);
        show('<p>' + pill('العمر بالميلادي', 'ok') + '</p>' +
          '<p>عمرك: <b>' + a.greg.y + ' سنة و' + a.greg.m + ' شهر و' + a.greg.d + ' يوم</b>.</p>' +
          '<p>يعني عشت لحد النهاردة <b>' + a.totalDays.toLocaleString('en') + ' يوم</b>، وده يساوي <b>' + a.totalWeeks.toLocaleString('en') + ' أسبوع</b>، أو <b>' + a.totalHours.toLocaleString('en') + ' ساعة</b>، أو <b>' + a.totalMinutes.toLocaleString('en') + ' دقيقة</b>.</p>' +
          '<p>اتولدت يوم <b>' + a.weekday + '</b>، ويوم ميلادك رقم 10,000 كان أو هيكون يوم <b>' + a.day10000Str + '</b>.</p>' +
          '<p>عيد ميلادك الجاي يوم <b>' + a.nextBirthdayStr + '</b>' + (a.daysToBirthday === 0 ? '، وهو النهاردة، كل سنة وأنت طيب.' : '، فاضل عليه <b>' + a.daysToBirthday + ' يوم</b>، وهتكمل فيه <b>' + a.turningAge + ' سنة</b>.') + '</p>' +
          '<p>' + pill('العمر بالهجري', 'ok') + '</p>' +
          '<p>عمرك بالهجري: <b>' + a.hijri.y + ' سنة و' + a.hijri.m + ' شهر و' + a.hijri.d + ' يوم</b>.</p>' +
          '<p>تاريخ ميلادك بالهجري: ' + a.hijriDob + '.</p>');
      }
      else if (kind === 'pregnancy') {
        var method = activePane() || 'lmp';
        var p = TC.pregnancyBy(method, {
          lmp: val('in_lmp'), conc: val('in_conc'),
          ivf: val('in_ivf'), day: num('in_ivf_day'),
          us: val('in_us'), weeks: num('in_us_w'), days: num('in_us_d'),
          edd: val('in_edd')
        });
        if (p.error) return fail(p.error);
        var html = '<p>موعد الولادة المتوقع: <b>' + p.dueStr + '</b>، وبالهجري: <b>' + p.dueHijri + '</b>.</p>' +
          '<p>بداية الحمل (أول يوم في آخر دورة): <b>' + p.lmpStr + '</b>، ويوم الإخصاب التقديري: <b>' + p.concStr + '</b>.</p>';
        if (p.notStarted) {
          html += '<p>حسب التواريخ اللي دخلتيها، الحمل لسه هيبدأ يوم <b>' + p.lmpStr + '</b>، فتابعي من هنا بعد ما يبدأ.</p>';
        } else {
          html += '<p>' + pill('الثلث ' + p.trimester + ' من الحمل - الشهر ' + p.month, 'ok') + '</p>' +
            '<p>أنتِ دلوقتي في <b>الأسبوع ' + p.week + '</b> (اليوم ' + (p.dayInWeek + 1) + ' منه)، وعدى ' + p.days + ' يوم من بداية الحمل.</p>' +
            '<div class="prog"><span style="width:' + p.progress + '%"></span></div>' +
            '<p>أنجزتِ حوالي <b>' + p.progress + '%</b> من مدة الحمل';
          html += p.overdue ? '، وتاريخ الولادة المتوقع عدى من ' + (-p.remaining) + ' يوم، فالمتابعة مع الطبيب دلوقتي أهم من أي وقت.</p>'
                            : '، وفاضل حوالي <b>' + p.remaining + ' يوم</b> على الموعد المتوقع.</p>';
          if (p.fetal && p.week >= 4 && p.week <= 40) {
            html += '<div class="fetalcard"><p><b>جنينك في الأسبوع ' + p.week + ':</b> حجمه تقريبا زي <b>' + p.fetal[0] + '</b>، طوله حوالي <b>' + p.fetal[1] + '</b> ووزنه <b>' + p.fetal[2] + '</b>.</p>' +
              '<p>' + p.fetal[3] + '</p>' +
              '<p class="calcnote">الأحجام والأوزان دي متوسطات تقريبية، وكل جنين بينمو بمعدله.</p></div>';
          }
          html += '<div class="statgrid">' +
            '<div class="statbox"><span>إتمام الثلث الأول</span><b>' + p.endT1Str + '</b></div>' +
            '<div class="statbox"><span>إتمام الثلث الثاني</span><b>' + p.endT2Str + '</b></div>' +
            '<div class="statbox"><span>اكتمال الحمل (37 أسبوع)</span><b>' + p.fullTermStr + '</b></div>' +
            '</div>' +
            '<p>الولادة بين الأسبوع 37 و42 بتعتبر في وقتها، ونسبة قليلة بس من الأطفال بييجوا في يوم الموعد المتوقع بالظبط.</p>';
        }
        show(html);
      }
      else if (kind === 'ovulation') {
        var o = TC.ovulationX(val('in_lmp'), num('in_cycle'));
        if (o.error) return fail(o.error);
        var ocyc = o.cycles.map(function (cy, i) {
          return '<div class="perrow"><b>الدورة ' + (i + 2) + ':</b> تبدأ ' + cy.startStr + '، والتبويض المتوقع ' + cy.ovStr + '، وأيام الخصوبة من ' + cy.fertileFromStr + ' إلى ' + cy.fertileToStr + '</div>';
        }).join('');
        show('<p>' + pill('يوم التبويض المتوقع: ' + o.ovStr, 'ok') + '</p>' +
          '<p>أيام الخصوبة: من <b>' + o.fertileFromStr + '</b> إلى <b>' + o.fertileToStr + '</b>، وأعلى 3 أيام خصوبة من <b>' + o.peakFromStr + '</b> إلى <b>' + o.peakToStr + '</b> (اليومين اللي قبل التبويض ويوم التبويض نفسه).</p>' +
          '<p>الدورة الجاية متوقعة يوم <b>' + o.nextStr + '</b>.</p>' +
          '<p>لو بتخططي للحمل: تحليل الدم ممكن يبين الحمل من يوم <b>' + o.bloodTestStr + '</b> تقريبا، والاختبار المنزلي أدق من يوم تأخر الدورة (<b>' + o.homeTestStr + '</b>)، ولو طلع سلبي قبله أعيديه بعد 3 أيام. ولو حصل حمل في الدورة دي، موعد الولادة المتوقع هيكون <b>' + o.eddStr + '</b>.</p>' +
          '<p><b>الدورات الجاية:</b></p>' + ocyc +
          '<p>الحساب ده تقديري وبيعتمد على انتظام الدورة، وممكن يختلف من شهر للتاني، ومش بيصلح كوسيلة وحيدة لمنع الحمل.</p>');
      }
      else if (kind === 'period') {
        var per = TC.periodN(val('in_lmp'), num('in_cycle'), num('in_dur'), 6);
        if (per.error) return fail(per.error);
        var rows = per.list.map(function (it, i) {
          return '<div class="perrow"><b>الدورة ' + (i + 1) + ':</b> من ' + it.startStr + ' إلى ' + it.endStr + '<br>التبويض المتوقع: ' + it.ovStr + '، وأيام الخصوبة من ' + it.fertileFromStr + ' إلى ' + it.fertileToStr + '</div>';
        }).join('');
        var phHtml = '';
        if (per.phase) {
          phHtml = '<p>' + pill('مرحلتك اليوم: ' + per.phase.name + ' (اليوم ' + per.phase.dayNum + ' من دورتك)', 'ok') + '</p>' +
            '<p>' + per.phase.txt + '</p>';
        }
        show(phHtml + '<p>' + pill('الدورات الجاية المتوقعة', 'ok') + '</p>' + rows +
          '<p>التواريخ تقديرية وبتتغير مع أي تغير في طول دورتك المعتاد.</p>');
      }
      else if (kind === 'calories') {
        var c = TC.caloriesX(val('in_sex'), num('in_age'), num('in_w'), num('in_h'), val('in_act'), num('in_bf'));
        if (c.error) return fail(c.error);
        var mrows = c.macros.map(function (mp) {
          return '<tr><td>' + mp.name + '</td><td>' + mp.proteinG + ' جم</td><td>' + mp.carbsG + ' جم</td><td>' + mp.fatG + ' جم</td></tr>';
        }).join('');
        var cmpHtml = '<p>بمعادلة هاريس-بنديكت المعدلة، معدل حرقك الأساسي <b>' + c.hbBmr.toLocaleString('en') + ' سعرة</b>، وهو قريب من نتيجة ميفلين-سانت جور اللي بنعتمدها هنا.</p>';
        if (c.kmBmr) cmpHtml += '<p>وبمعادلة كاتش-مكاردل (من نسبة الدهون اللي دخلتها): <b>' + c.kmBmr.toLocaleString('en') + ' سعرة</b>، وهي الأنسب للرياضيين وأصحاب الكتلة العضلية العالية.</p>';
        show('<p>' + pill('احتياجك اليومي: ' + c.maintain.toLocaleString('en') + ' سعرة', 'ok') + '</p>' +
          '<p>معدل الحرق الأساسي (جسمك بيحرقه في الراحة التامة): <b>' + c.bmr.toLocaleString('en') + ' سعرة</b>.</p>' + cmpHtml +
          '<p>للحفاظ على وزنك: <b>' + c.maintain.toLocaleString('en') + ' سعرة</b> يوميا.<br>' +
          'لإنقاص الوزن تدريجيا: حوالي <b>' + c.lose.toLocaleString('en') + ' سعرة</b> يوميا.<br>' +
          'لزيادة الوزن تدريجيا: حوالي <b>' + c.gain.toLocaleString('en') + ' سعرة</b> يوميا.</p>' +
          '<p><b>توزيع سعرات التثبيت على البروتين والكربوهيدرات والدهون:</b></p>' +
          '<table class="ttable"><tr><th>النظام</th><th>بروتين</th><th>كربوهيدرات</th><th>دهون</th></tr>' + mrows + '</table>' +
          '<p>حد السكر المضاف الموصى به من منظمة الصحة العالمية: أقل من <b>' + c.sugar10G + ' جم</b> في اليوم، والأفضل أقل من <b>' + c.sugar5G + ' جم</b>.</p>' +
          '<p>واحتياجك التقريبي من الماء: حوالي <b>' + c.waterL + ' لتر</b> في اليوم (حوالي ' + c.waterCups + ' كوباية)، وبيزيد مع الحر والرياضة.</p>');
      }
      else if (kind === 'bmi') {
        var b = TC.bmiX(num('in_w'), num('in_h'), val('in_sex'), num('in_age'));
        if (b.error) return fail(b.error);
        var catRows = [
          ['أقل من 16', 'نحافة شديدة'], ['16 - 16.9', 'نحافة متوسطة'], ['17 - 18.4', 'نحافة خفيفة'],
          ['18.5 - 24.9', 'وزن طبيعي'], ['25 - 29.9', 'زيادة وزن'], ['30 - 34.9', 'سمنة (درجة أولى)'],
          ['35 - 39.9', 'سمنة (درجة ثانية)'], ['40 أو أكتر', 'سمنة (درجة ثالثة)']
        ];
        var myRow = b.bmi < 16 ? 0 : b.bmi < 17 ? 1 : b.bmi < 18.5 ? 2 : b.bmi < 25 ? 3 : b.bmi < 30 ? 4 : b.bmi < 35 ? 5 : b.bmi < 40 ? 6 : 7;
        var catHtml = catRows.map(function (r, i) {
          return '<tr' + (i === myRow ? ' class="me"' : '') + '><td>' + r[0] + '</td><td>' + r[1] + (i === myRow ? ' (أنت هنا)' : '') + '</td></tr>';
        }).join('');
        var goalHtml = '';
        if (b.toLose > 0) goalHtml = '<p>عشان توصل لحدود الوزن الطبيعي لطولك، محتاج تنقص حوالي <b>' + b.toLose + ' كجم</b> على الأقل، بمعدل آمن من نص كيلو لكيلو في الأسبوع.</p>';
        else if (b.toGain > 0) goalHtml = '<p>عشان توصل لحدود الوزن الطبيعي لطولك، محتاج تزيد حوالي <b>' + b.toGain + ' كجم</b> على الأقل، ويفضل بمتابعة طبية لو النحافة جديدة أو مصحوبة بأعراض.</p>';
        else goalHtml = '<p>وزنك داخل النطاق الطبيعي لطولك، حافظ عليه بنشاط منتظم وأكل متوازن.</p>';
        var bfHtml = '';
        if (b.bodyFat !== undefined) {
          bfHtml = '<p>نسبة الدهون التقديرية في جسمك: حوالي <b>' + b.bodyFat + '%</b> (تصنيفها: <b>' + b.bodyFatCat + '</b>)، ووزن الدهون حوالي <b>' + b.fatMass + ' كجم</b>. دي نسبة تقديرية من المؤشر والعمر، والقياس الأدق بيبقى بجهاز تحليل مكونات الجسم.</p>';
        }
        show('<p>' + pill('مؤشر كتلة الجسم: ' + b.bmiStr + ' - ' + b.cat, b.cls) + '</p>' +
          '<p>المؤشر بيتحسب من الوزن والطول، وقيمته عندك <b>' + b.bmiStr + '</b> وده بيتحط في فئة <b>' + b.cat + '</b>.</p>' +
          '<div class="bmibar" dir="ltr"><span class="s1"></span><span class="s2"></span><span class="s3"></span><span class="s4"></span><i style="left:' + b.barPct + '%"></i></div>' +
          '<p>نطاق الوزن الطبيعي لطولك: من <b>' + b.loStr + '</b> إلى <b>' + b.hiStr + ' كجم</b>.</p>' + goalHtml +
          '<p><b>جدول تصنيف المؤشر للبالغين (منظمة الصحة العالمية):</b></p>' +
          '<table class="ttable"><tr><th>المؤشر</th><th>التصنيف</th></tr>' + catHtml + '</table>' +
          '<p><b>الوزن المثالي لطولك بأربع معادلات طبية معروفة:</b> ديفاين <b>' + b.ideal.devine.toFixed(1) + ' كجم</b>، روبنسون <b>' + b.ideal.robinson.toFixed(1) + ' كجم</b>، ميلر <b>' + b.ideal.miller.toFixed(1) + ' كجم</b>، هاموي <b>' + b.ideal.hamwi.toFixed(1) + ' كجم</b>. المعادلات دي تقديرات قديمة بتختلف بينها، والنطاق الطبيعي اللي فوق هو المرجع الأهم.</p>' + bfHtml +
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
