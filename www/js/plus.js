/* GBS المنتصر — إضافات الملاحة (تعمل كلها دون إنترنت):
   خط سير متعدد النقاط مع الانتقال التلقائي، إنذار الانحراف عن المسار، UTM/MGRS، الشروق والغروب، القبلة،
   مراقبة البطارية، شاشة الطوارئ SOS، لوحة الرحلة الحية.
   لا تغيّر منطق GPS أو البوصلة: تقرأ فقط من GBS_API.live() وحدث gbs:pos، وتستعمل upsertDest/select للوجهات. */
(function () {
    'use strict';
    var fin = Number.isFinite, D2R = Math.PI / 180;
    function api() { return window.GBS_API; }
    function T() { return window.GBS_TRIPS; }
    function $(id) { return document.getElementById(id); }
    function LS(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
    function SV(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
    function esc(s) { return window.FUN && FUN.esc ? FUN.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
    function G(a, b) { return GEO.geodesic(a.lat, a.lng, b.lat, b.lng); }
    function fmtD(m) { var A = api(); return A ? A.fmtD(m) : Math.round(m) + ' م'; }
    function dirL(b) { var A = api(); return A ? A.dirLbl(b) : ''; }
    function fmtT(ms) { if (!fin(ms) || ms < 0) return '—'; var m = Math.round(ms / 60000), h = Math.floor(m / 60); m %= 60; return h ? h + 'س ' + m + 'د' : m + 'د'; }
    function hhmm(d) { return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
    function me() { var A = api(), L = A && A.live(); return L && L.fix && !L.stale ? L.fix : null; }
    function set2(el, v) { if (el && el.textContent !== v) el.textContent = v; }
    function vib(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { } }

    /* ======================= UTM / MGRS (WGS84) ======================= */
    function toUTM(lat, lon) {
        if (!fin(lat) || !fin(lon) || lat < -80 || lat > 84) return null;
        var a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), k0 = 0.9996;
        lon = ((lon + 540) % 360) - 180;
        var zone = Math.floor((lon + 180) / 6) + 1;
        if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
        if (lat >= 72) { if (lon >= 0 && lon < 9) zone = 31; else if (lon >= 9 && lon < 21) zone = 33; else if (lon >= 21 && lon < 33) zone = 35; else if (lon >= 33 && lon < 42) zone = 37; }
        /* سلسلة Krüger (دقة أقل من مليمتر داخل النطاق) */
        var lon0 = (zone - 1) * 6 - 180 + 3, phi = lat * D2R, lam = (lon - lon0) * D2R;
        var n = f / (2 - f), e = Math.sqrt(e2), AA = a / (1 + n) * (1 + n * n / 4 + n * n * n * n / 64);
        var al = [n / 2 - 2 * n * n / 3 + 5 * n * n * n / 16, 13 * n * n / 48 - 3 * n * n * n / 5, 61 * n * n * n / 240];
        var t = Math.sinh(atanh(Math.sin(phi)) - e * atanh(e * Math.sin(phi)));
        var xi = Math.atan2(t, Math.cos(lam)), eta = atanh(Math.sin(lam) / Math.sqrt(1 + t * t)), sx = xi, se = eta;
        for (var j = 1; j <= 3; j++) { sx += al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta); se += al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta); }
        var E = 500000 + k0 * AA * se, No = k0 * AA * sx;
        if (lat < 0) No += 10000000;
        var band = 'CDEFGHJKLMNPQRSTUVWXX'.charAt(Math.floor((lat + 80) / 8));
        return { zone: zone, band: band, E: E, N: No };
    }
    function atanh(x) { return 0.5 * Math.log((1 + x) / (1 - x)); }
    function fmtUTM(u) { return u ? u.zone + u.band + ' ' + Math.floor(u.E) + 'E ' + Math.floor(u.N) + 'N' : '—'; }
    function toMGRS(lat, lon) {
        var u = toUTM(lat, lon); if (!u) return '—';
        var cols = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'][(u.zone - 1) % 3], rows = 'ABCDEFGHJKLMNPQRSTUV';
        var e100 = Math.floor(u.E / 100000), n100 = Math.floor(u.N / 100000);
        var col = cols.charAt(e100 - 1), row = rows.charAt((n100 + (u.zone % 2 === 0 ? 5 : 0)) % 20);
        var pad = function (v) { return ('00000' + Math.floor(v % 100000)).slice(-5); };
        return u.zone + u.band + ' ' + col + row + ' ' + pad(u.E) + ' ' + pad(u.N);
    }

    /* ======================= الشروق والغروب (معادلة الشروق القياسية، دقة ±دقيقتين) ======================= */
    function sunTimes(date, lat, lng) {
        var J = date.getTime() / 86400000 + 2440587.5;
        var n = Math.ceil(J - 2451545.0 + 0.0008 - 0.5);
        var Js = n - lng / 360;
        var M = (357.5291 + 0.98560028 * Js) % 360, Mr = M * D2R;
        var C = 1.9148 * Math.sin(Mr) + 0.02 * Math.sin(2 * Mr) + 0.0003 * Math.sin(3 * Mr);
        var lam = ((M + C + 180 + 102.9372) % 360) * D2R;
        var Jt = 2451545 + Js + 0.0053 * Math.sin(Mr) - 0.0069 * Math.sin(2 * lam);
        var sd = Math.sin(lam) * Math.sin(23.4397 * D2R), cd = Math.cos(Math.asin(sd));
        var cw = (Math.sin(-0.833 * D2R) - Math.sin(lat * D2R) * sd) / (Math.cos(lat * D2R) * cd);
        if (cw > 1 || cw < -1) return null;
        var w = Math.acos(cw) / D2R, ms = function (j) { return new Date((j - 2440587.5) * 86400000); };
        return { rise: ms(Jt - w / 360), set: ms(Jt + w / 360), noon: ms(Jt) };
    }
    function sunInfo(p, now) {
        now = now || new Date();
        var day = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
        var s = sunTimes(day, p.lat, p.lng); if (!s) return null;
        var left = s.set - now, txt;
        if (now < s.rise) txt = 'الشروق ' + hhmm(s.rise) + ' · بعد ' + fmtT(s.rise - now);
        else if (left > 0) txt = 'الغروب ' + hhmm(s.set) + ' · ضوء متبقٍ ' + fmtT(left);
        else { var t2 = sunTimes(new Date(day.getTime() + 86400000), p.lat, p.lng); txt = 'غربت ' + hhmm(s.set) + ' · الشروق ' + (t2 ? hhmm(t2.rise) : '—'); }
        return { s: s, txt: txt, warn: left > 0 && left < 3600000 };
    }
    var KAABA = { lat: 21.422487, lng: 39.826206 };
    function qibla(p) { return G(p, KAABA).brg; }

    /* ======================= خط السير ======================= */
    var R = LS('gbs.route', null);
    if (!R || !Array.isArray(R.pts)) R = { pts: [], on: false, idx: 0, s: null, rad: 100, minD: null };
    var FOL = LS('gbs.follow', null); /* {id, name} رحلة سابقة للمتابعة */
    var OFF = LS('gbs.offr', { on: true, thr: 300 });
    function saveR() { SV('gbs.route', R); }
    function routeTarget(silent) {
        var A = api(), p = R.pts[R.idx]; if (!A || !p) return;
        A.upsertDest({ id: 'gbs-route', name: 'خط السير ' + (R.idx + 1) + '/' + R.pts.length + ': ' + p.name, emoji: '🧭', lat: p.lat, lng: p.lng });
        R.minD = null; saveR();
        if (A.select) A.select('gbs-route'); else { A.db().sel = 'gbs-route'; A.persist(); }
        if (!silent) toast('التالي: ' + p.name + ' (' + (R.idx + 1) + '/' + R.pts.length + ')');
    }
    function routeStart() {
        if (!R.pts.length) { toast('أضف نقطة واحدة على الأقل'); return; }
        var m = me(); R.on = true; R.idx = 0; R.s = m ? { lat: m.lat, lng: m.lng } : null; saveR(); offReset(); routeTarget(true);
        toast('بدأ خط السير — النقطة 1/' + R.pts.length + ': ' + R.pts[0].name); refresh();
    }
    function routeStop(msg) {
        R.on = false; saveR(); offReset();
        var A = api(); if (A) { var D = A.db(); if (D.sel === 'gbs-route') { D.sel = null; A.persist(); } D.dests = D.dests.filter(function (d) { return d.id !== 'gbs-route'; }); A.persist(); if (A.tab() === 'home') A.repaint(); }
        if (msg) toast(msg); refresh();
    }
    function routeStep(dir) {
        if (!R.on) return;
        var ni = R.idx + dir;
        if (ni < 0) return;
        if (ni >= R.pts.length) { vib([300, 120, 300, 120, 600]); routeStop('🏁 وصلت إلى نهاية خط السير'); return; }
        var prev = R.pts[R.idx]; R.idx = ni; R.s = prev ? { lat: prev.lat, lng: prev.lng } : R.s; routeTarget(); refresh();
    }
    function routeLeft(m) {
        if (!R.on || !R.pts[R.idx]) return null;
        var d = m ? G(m, R.pts[R.idx]).m : 0;
        for (var i = R.idx + 1; i < R.pts.length; i++) d += G(R.pts[i - 1], R.pts[i]).m;
        return d;
    }
    function routeTotal() { var d = 0; for (var i = 1; i < R.pts.length; i++) d += G(R.pts[i - 1], R.pts[i]).m; return d; }
    /* الانتقال التلقائي: داخل نصف قطر الوصول، أو تجاوزت النقطة (اقتربت حتى ضعف النصف ثم بدأت تبتعد) */
    function routeOnPos(m) {
        if (!R.on || !m) return;
        var p = R.pts[R.idx]; if (!p) return;
        var d = G(m, p).m, rad = R.rad || 100;
        if (R.minD == null || d < R.minD) { R.minD = d; }
        var passed = R.minD < rad * 2 && d > R.minD + Math.max(40, rad * 0.5);
        if (d <= rad || passed) { vib([200, 100, 200]); toast((passed && d > rad ? 'تجاوزت ' : 'وصلت ') + p.name); routeStep(1); }
    }

    /* ======================= إنذار الانحراف عن المسار ======================= */
    var off = { n: 0, on: false, at: 0, d: 0, q: null }, folPts = null, folFor = null;
    function offReset() { off = { n: 0, on: false, at: 0, d: 0, q: null }; }
    function folLine() {
        if (!FOL) return null;
        if (folFor === FOL.id && folPts) return folPts;
        var t = T() && (T().list() || []).filter(function (x) { return x.id === FOL.id; })[0];
        if (!t) return null;
        var pts = t.pts, step = Math.max(1, Math.ceil(pts.length / 3000)), out = [];
        for (var i = 0; i < pts.length; i += step) out.push({ lat: pts[i][0], lng: pts[i][1] });
        if (pts.length) out.push({ lat: pts[pts.length - 1][0], lng: pts[pts.length - 1][1] });
        folPts = out; folFor = FOL.id; return out;
    }
    function refLine() {
        if (R.on && R.pts.length) {
            var a = [], from = R.idx > 0 ? R.pts[R.idx - 1] : R.s;
            if (from) a.push(from);
            for (var i = R.idx; i < R.pts.length; i++) a.push(R.pts[i]);
            return a.length >= 2 ? a : null;
        }
        var f = folLine(); return f && f.length >= 2 ? f : null;
    }
    /* أقرب نقطة على الخط المرجعي (إسقاط محلي مستوٍ؛ دقيق لمسافات الانحراف) */
    function nearest(p, line) {
        var best = null, cl = Math.cos(p.lat * D2R), K = 111320;
        for (var i = 1; i < line.length; i++) {
            var a = line[i - 1], b = line[i];
            var ax = (a.lng - p.lng) * K * cl, ay = (a.lat - p.lat) * K, bx = (b.lng - p.lng) * K * cl, by = (b.lat - p.lat) * K;
            var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
            var x = ax + t * dx, y = ay + t * dy, d = Math.sqrt(x * x + y * y);
            if (!best || d < best.d) best = { d: d, q: { lat: p.lat + y / K, lng: p.lng + x / (K * cl) } };
        }
        return best;
    }
    var actx = null;
    function unlockAudio() { try { if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); } if (actx && actx.state === 'suspended') actx.resume(); } catch (e) { } }
    ['pointerdown', 'keydown'].forEach(function (ev) { window.addEventListener(ev, unlockAudio, { passive: true }); });
    function beep() {
        try {
            unlockAudio(); if (!actx) return;
            [0, 0.35, 0.7].forEach(function (t0, i) {
                var o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + t0;
                o.type = 'square'; o.frequency.value = i === 1 ? 660 : 880;
                g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
                o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + 0.3);
            });
        } catch (e) { }
    }
    function offOnPos(m) {
        if (!OFF.on || !m) { if (off.on) { offReset(); refresh(); } return; }
        var line = refLine(); if (!line) { if (off.on) { offReset(); refresh(); } return; }
        var thr = OFF.thr || 300;
        if (m.acc > thr / 2) return; /* دقة ضعيفة: لا نحكم */
        var nb = nearest(m, line); if (!nb) return;
        off.d = nb.d; off.q = nb.q;
        if (nb.d > thr) {
            off.n++;
            if (off.n >= 3 && (!off.on || Date.now() - off.at > 60000)) {
                off.on = true; off.at = Date.now();
                vib([500, 200, 500, 200, 500]); beep();
                toast('⚠ خرجت عن المسار ' + fmtD(nb.d));
            }
        } else if (nb.d < thr * 0.7) {
            if (off.on) { toast('✓ عدت إلى المسار'); vib(120); }
            off.n = 0; off.on = false;
        }
    }

    /* ======================= البطارية ======================= */
    var bat = { ok: false, level: null, charging: null, samples: [], warned: 0 };
    try {
        if (navigator.getBattery) navigator.getBattery().then(function (b) {
            bat.ok = true;
            function upd() {
                var now = Date.now();
                bat.level = b.level; bat.charging = b.charging;
                if (b.charging) { bat.samples = []; bat.warned = 0; }
                else { bat.samples.push([now, b.level]); bat.samples = bat.samples.filter(function (s) { return now - s[0] < 3 * 3600000; }); }
                var pc = Math.round(b.level * 100);
                if (!b.charging && pc <= 20 && bat.warned < 1) { bat.warned = 1; vib([200, 100, 200]); toast('🔋 البطارية ' + pc + '% — فعّل وضع الصحراء (التوفير) لإطالة عمرها'); }
                if (!b.charging && pc <= 10 && bat.warned < 2) { bat.warned = 2; vib([400, 150, 400]); toast('🔋 البطارية ' + pc + '% فقط — احفظ موقعك وأرسل إحداثياتك الآن'); }
                refresh();
            }
            b.addEventListener('levelchange', upd); b.addEventListener('chargingchange', upd); upd();
        }).catch(function () { });
    } catch (e) { }
    function batTxt() {
        if (!bat.ok || bat.level == null) return '';
        var pc = Math.round(bat.level * 100);
        if (bat.charging) return '🔋 ' + pc + '% · يشحن';
        var s = bat.samples, est = '';
        if (s.length >= 2) {
            var a = s[0], b = s[s.length - 1], dt = b[0] - a[0], dl = a[1] - b[1];
            if (dt >= 10 * 60000 && dl > 0) est = ' · يكفي تقريبًا ' + fmtT(bat.level / (dl / dt));
        }
        return '🔋 ' + pc + '%' + (est || ' · يُحسب المتبقي بعد 10 دقائق');
    }

    /* ======================= واجهة الرئيسية ======================= */
    var el = null;
    function homeHTML() {
        return '<div class="px-off" id="pxOff" hidden><b id="pxOffT"></b><span id="pxOffS"></span></div>'
            + '<div class="px-route" id="pxRoute" hidden><div class="px-rt"><b id="pxRtT"></b><span id="pxRtS"></span></div>'
            + '<div class="px-rb"><button type="button" data-px="prev">السابقة</button><button type="button" data-px="next">التالية</button><button type="button" data-px="route">إدارة</button></div></div>'
            + '<div class="px-trip" id="pxTrip" hidden><div><small>المسافة</small><b id="pxTd">—</b></div><div><small>زمن الحركة</small><b id="pxTm">—</b></div><div><small>المتوسط</small><b id="pxTa">—</b></div><div><small>الأقصى</small><b id="pxTx">—</b></div></div>'
            + '<div class="px-info"><span id="pxSun"></span><span id="pxQib"></span><span id="pxBat"></span></div>';
    }
    function home(body) {
        el = document.createElement('div');
        el.className = 'px-home';
        el.innerHTML = homeHTML();
        var x = body.querySelector('.lx-x');
        if (x) x.parentNode.insertBefore(el, x.nextSibling); else body.appendChild(el);
        /* أزرار إضافية بجانب «تسجيل رحلة» و«العودة للبداية» */
        var row = x && x.querySelector('.lx-xbtns');
        if (row && !row.querySelector('[data-px]')) {
            row.insertAdjacentHTML('beforeend', '<button type="button" data-px="route" id="pxRouteBtn">🧭 خط السير</button><button type="button" data-px="sos" class="px-sosb">🆘 طوارئ SOS</button>');
            row.addEventListener('click', onClick);
        }
        el.addEventListener('click', onClick);
        update();
    }
    function onClick(e) {
        var b = e.target.closest('[data-px]'); if (!b) return;
        var k = b.getAttribute('data-px');
        if (k === 'route') routeSheet();
        else if (k === 'sos') openSos();
        else if (k === 'next') routeStep(1);
        else if (k === 'prev') routeStep(-1);
    }
    function update() {
        if (!el || !el.isConnected) return;
        var m = me(), A = api(), L = A && A.live();
        var o = $('pxOff');
        if (o) {
            o.hidden = !off.on;
            if (off.on && m && off.q) { var g = G(m, off.q); set2($('pxOffT'), '⚠ خارج المسار بمسافة ' + fmtD(off.d)); set2($('pxOffS'), 'ارجع باتجاه ' + Math.round(g.brg) + '° ' + dirL(g.brg) + ' — أقرب نقطة على المسار تبعد ' + fmtD(g.m)); }
        }
        var r = $('pxRoute');
        if (r) {
            r.hidden = !R.on;
            if (R.on && R.pts[R.idx]) {
                var p = R.pts[R.idx], left = routeLeft(m);
                set2($('pxRtT'), '🧭 النقطة ' + (R.idx + 1) + '/' + R.pts.length + ': ' + p.name);
                set2($('pxRtS'), (m ? 'إليها ' + fmtD(G(m, p).m) + ' · ' : '') + 'المتبقي من خط السير ' + (left != null ? fmtD(left) : '—'));
                var pv = r.querySelector('[data-px="prev"]'); if (pv) pv.disabled = R.idx === 0;
                var nx = r.querySelector('[data-px="next"]'); if (nx) set2(nx, R.idx === R.pts.length - 1 ? 'إنهاء' : 'التالية');
            }
        }
        var rb = $('pxRouteBtn'); if (rb) { rb.classList.toggle('on', !!R.on); set2(rb, R.on ? '🧭 خط السير ' + (R.idx + 1) + '/' + R.pts.length : '🧭 خط السير'); }
        var cur = T() && T().current(), tp = $('pxTrip');
        if (tp) {
            tp.hidden = !cur;
            if (cur) {
                var mv = cur.moving || 0, avg = mv > 60000 ? cur.dist / (mv / 1000) * 3.6 : null;
                set2($('pxTd'), fmtD(cur.dist || 0)); set2($('pxTm'), fmtT(mv));
                set2($('pxTa'), avg != null ? Math.round(avg) + ' كم/س' : '—'); set2($('pxTx'), cur.maxSpd ? Math.round(cur.maxSpd * 3.6) + ' كم/س' : '—');
            }
        }
        var ref = m || (L && L.fix) || (T() && T().lastGood && T().lastGood());
        var sEl = $('pxSun'), qEl = $('pxQib');
        if (ref && fin(ref.lat)) {
            var si = sunInfo(ref);
            set2(sEl, si ? '🌅 ' + si.txt : ''); if (sEl) sEl.classList.toggle('warn', !!(si && si.warn));
            var qb = qibla(ref), rel = '';
            if (L && L.phone != null) { var dd = ((qb - L.phone + 540) % 360) - 180; rel = Math.abs(dd) < 8 ? ' · أمامك' : ' · ' + (dd > 0 ? 'يمينك ' : 'يسارك ') + Math.round(Math.abs(dd)) + '°'; }
            set2(qEl, '🕋 القبلة ' + Math.round(qb) + '° ' + dirL(qb) + rel);
        } else { set2(sEl, ''); set2(qEl, ''); }
        set2($('pxBat'), batTxt());
        sosUpd();
    }
    function refresh() { update(); var M = window.GBS_MAP; if (M && M.update && api() && api().tab() === 'map') M.update(); }

    /* ======================= ورقة خط السير ======================= */
    function sheet(title, html) {
        var t = $('sheetTitle'), b = $('sheetBody'); if (!t || !b) return null;
        t.textContent = title; b.innerHTML = html; b.onclick = null;
        $('sheetBackdrop').classList.add('active');
        return b;
    }
    function routeSheet() {
        var A = api(); if (!A) return;
        var D = A.db(), dests = D.dests.filter(function (d) { return d.id !== 'gbs-route' && d.id !== 'gbs-trackback'; });
        var trips = (T() && T().list() || []).filter(function (t) { return t.pts && t.pts.length > 1; });
        var tot = routeTotal();
        var html = '<p class="hint">رتّب نقاط رحلتك. عند الوصول إلى كل نقطة (أو تجاوزها) ينتقل السهم تلقائيًا إلى التالية. ' + (R.pts.length > 1 ? 'طول خط السير: <b>' + fmtD(tot) + '</b> (خطوط مستقيمة).' : '') + '</p>'
            + '<ol class="px-list">' + (R.pts.length ? R.pts.map(function (p, i) {
                return '<li class="' + (R.on && i === R.idx ? 'cur' : '') + '"><span class="px-n">' + (i + 1) + '</span><b>' + esc(p.emoji || '📍') + ' ' + esc(p.name) + '</b>'
                    + '<span class="px-li-b"><button type="button" data-r="up" data-i="' + i + '" aria-label="أعلى"' + (i ? '' : ' disabled') + '>▲</button><button type="button" data-r="dn" data-i="' + i + '" aria-label="أسفل"' + (i < R.pts.length - 1 ? '' : ' disabled') + '>▼</button><button type="button" data-r="rm" data-i="' + i + '" aria-label="حذف">✕</button></span></li>';
            }).join('') : '<li class="px-empty">لا توجد نقاط بعد</li>') + '</ol>'
            + '<div class="px-add"><select id="pxAdd"><option value="">➕ إضافة وجهة محفوظة…</option>' + dests.map(function (d) { return '<option value="' + esc(d.id) + '">' + esc(d.emoji + ' ' + d.name) + '</option>'; }).join('') + '</select>'
            + '<button type="button" class="btn btn-ghost" data-r="here">📍 موقعي الحالي</button></div>'
            + '<p class="hint">يمكنك أيضًا الضغط مطوّلًا على أي مكان في الخريطة ثم «إضافة لخط السير».</p>'
            + '<div class="px-row2">' + (R.on ? '<button type="button" class="btn btn-ghost" data-r="stop">⏹ إيقاف خط السير</button>' : '<button type="button" class="btn btn-primary" data-r="start"' + (R.pts.length ? '' : ' disabled') + '>▶ ابدأ خط السير</button>')
            + '<button type="button" class="btn btn-ghost" data-r="clear"' + (R.pts.length ? '' : ' disabled') + '>🗑 مسح الكل</button></div>'
            + '<div class="lx-sec px-set"><b>نصف قطر الوصول</b><div class="px-seg" data-g="rad">' + [50, 100, 200, 500].map(function (v) { return '<button type="button" data-v="' + v + '" class="' + ((R.rad || 100) === v ? 'on' : '') + '">' + v + ' م</button>'; }).join('') + '</div></div>'
            + '<div class="lx-sec px-set"><b>إنذار الانحراف عن المسار</b><label class="px-tg"><input type="checkbox" id="pxOffOn"' + (OFF.on ? ' checked' : '') + '> اهتزاز وصوت إذا ابتعدت عن خط السير أو عن الرحلة المتّبعة</label>'
            + '<div class="px-seg" data-g="thr">' + [100, 300, 500, 1000].map(function (v) { return '<button type="button" data-v="' + v + '" class="' + ((OFF.thr || 300) === v ? 'on' : '') + '">' + (v >= 1000 ? '1 كم' : v + ' م') + '</button>'; }).join('') + '</div>'
            + '<p class="hint">الصوت يعمل بعد أول لمسة للشاشة (قيود أندرويد)، والإنذار يعمل والتطبيق مفتوح (وضع الصحراء يُبقي الشاشة تعمل).</p></div>'
            + '<div class="lx-sec px-set"><b>اتّباع مسار رحلة سابقة</b><select id="pxFol"><option value="">— بدون —</option>' + trips.map(function (t) { return '<option value="' + esc(t.id) + '"' + (FOL && FOL.id === t.id ? ' selected' : '') + '>' + esc(t.name) + ' · ' + esc(fmtD(t.dist || 0)) + '</option>'; }).join('') + '</select>'
            + '<p class="hint">يُرسم على الخريطة بلون أزرق، ويُستعمل لإنذار الانحراف حين لا يكون خط السير مفعّلًا. مفيد للعودة بنفس طريق سبق أن سلكته.</p></div>';
        var b = sheet('🧭 خط السير', html); if (!b) return;
        b.onclick = function (e) {
            var k = e.target.closest('[data-r]'), sg = e.target.closest('.px-seg [data-v]');
            if (sg) {
                var g = sg.parentNode.getAttribute('data-g'), v = +sg.getAttribute('data-v');
                if (g === 'rad') { R.rad = v; saveR(); } else { OFF.thr = v; SV('gbs.offr', OFF); offReset(); }
                routeSheet(); return;
            }
            if (!k) return;
            var a = k.getAttribute('data-r'), i = +k.getAttribute('data-i');
            if (a === 'up' && i > 0) { R.pts.splice(i - 1, 0, R.pts.splice(i, 1)[0]); fixIdx(); }
            else if (a === 'dn' && i < R.pts.length - 1) { R.pts.splice(i + 1, 0, R.pts.splice(i, 1)[0]); fixIdx(); }
            else if (a === 'rm') { R.pts.splice(i, 1); if (!R.pts.length && R.on) { routeStop(); } else fixIdx(); }
            else if (a === 'here') { var m = me(); if (!m) { toast('موقعك غير متاح الآن'); return; } addPt({ lat: m.lat, lng: m.lng, name: 'نقطة ' + (R.pts.length + 1), emoji: '📍' }); return; }
            else if (a === 'start') { routeStart(); closeSheet(); return; }
            else if (a === 'stop') { routeStop('أُوقف خط السير'); }
            else if (a === 'clear') { showConfirm('مسح خط السير', 'حذف كل نقاط خط السير؟ (الوجهات المحفوظة لا تتأثر)', function () { if (R.on) routeStop(); R.pts = []; R.idx = 0; saveR(); routeSheet(); refresh(); }); return; }
            saveR(); routeSheet(); refresh();
        };
        b.querySelector('#pxAdd').onchange = function () { var d = D.dests.filter(function (x) { return x.id === this.value; }, this)[0]; if (d) addPt({ lat: d.lat, lng: d.lng, name: d.name, emoji: d.emoji, did: d.id }); };
        b.querySelector('#pxOffOn').onchange = function () { OFF.on = this.checked; SV('gbs.offr', OFF); offReset(); refresh(); };
        b.querySelector('#pxFol').onchange = function () {
            var t = trips.filter(function (x) { return x.id === this.value; }, this)[0];
            FOL = t ? { id: t.id, name: t.name } : null; SV('gbs.follow', FOL); folPts = null; offReset(); refresh();
            toast(t ? 'يُتّبع الآن: ' + t.name : 'أُلغي الاتّباع');
        };
    }
    function fixIdx() {
        if (R.idx >= R.pts.length) R.idx = Math.max(0, R.pts.length - 1);
        if (R.on) routeTarget(true);
    }
    function addPt(p) {
        if (R.pts.length >= 50) { toast('الحد الأقصى 50 نقطة'); return; }
        R.pts.push({ lat: +(+p.lat).toFixed(6), lng: +(+p.lng).toFixed(6), name: String(p.name || 'نقطة').slice(0, 40), emoji: p.emoji || '📍', did: p.did });
        saveR(); toast('أُضيفت إلى خط السير (' + R.pts.length + ')');
        if ($('sheetBackdrop') && $('sheetBackdrop').classList.contains('active') && $('sheetTitle').textContent.indexOf('خط السير') >= 0) routeSheet();
        refresh();
    }
    function closeSheet() { var s = $('sheetBackdrop'); if (s) s.classList.remove('active'); }

    /* ======================= شاشة الطوارئ SOS ======================= */
    var sosEl = null;
    function sosPos() {
        var A = api(), L = A && A.live();
        if (L && L.fix) return { p: L.fix, age: L.age, stale: L.stale, alt: L.fix.alt };
        var g = T() && T().lastGood && T().lastGood();
        if (g && fin(g.lat)) return { p: { lat: g.lat, lng: g.lng, acc: g.acc }, age: g.t ? Date.now() - g.t : null, stale: true, last: true };
        return null;
    }
    function sosText(s) {
        var p = s.p, la = p.lat.toFixed(6), lo = p.lng.toFixed(6);
        return 'طوارئ — أحتاج مساعدة. موقعي: ' + la + ',' + lo + (fin(p.acc) ? ' (±' + Math.round(p.acc) + 'م)' : '')
            + ' | MGRS ' + toMGRS(p.lat, p.lng) + ' | ' + hhmm(new Date(Date.now() - (s.age || 0))) + (s.last ? ' (آخر موقع معروف)' : '')
            + ' https://maps.google.com/?q=' + la + ',' + lo;
    }
    function openSos() {
        if (sosEl) return;
        sosEl = document.createElement('div');
        sosEl.id = 'lxSos'; sosEl.className = 'px-sos'; sosEl.setAttribute('role', 'dialog');
        sosEl.innerHTML = '<div class="px-sos-in"><div class="px-sos-h"><b>🆘 طوارئ — موقعي</b><button type="button" data-s="close" aria-label="إغلاق">✕</button></div>'
            + '<div class="px-sos-c"><div class="px-big" dir="ltr" id="sosLat">—</div><div class="px-big" dir="ltr" id="sosLng">—</div>'
            + '<div class="px-sos-l" dir="ltr" id="sosDms"></div><div class="px-sos-l" dir="ltr" id="sosMgrs"></div><div class="px-sos-l" dir="ltr" id="sosUtm"></div>'
            + '<div class="px-sos-m" id="sosMeta"></div></div>'
            + '<label class="px-sos-num">رقم من ترسل له (يُحفظ على الهاتف)<input id="sosNum" type="tel" dir="ltr" inputmode="tel" autocomplete="tel" placeholder="+249…" value="' + esc(LS('gbs.sos.num', '')) + '"></label>'
            + '<div class="px-sos-b"><button type="button" data-s="sms" class="px-sos-main">📩 رسالة SMS بموقعي</button>'
            + '<button type="button" data-s="copy">📋 نسخ</button><button type="button" data-s="share">📤 مشاركة</button></div>'
            + '<p class="px-sos-n">رسالة SMS تعمل بشبكة الاتصال فقط بدون إنترنت. تُفتح جاهزة في تطبيق الرسائل وتضغط إرسال بنفسك.</p></div>';
        document.body.appendChild(sosEl);
        sosEl.addEventListener('click', function (e) {
            var b = e.target.closest('[data-s]'); if (!b) return;
            var k = b.getAttribute('data-s'), s = sosPos();
            if (k === 'close') { closeSos(); return; }
            if (!s) { toast('لا يوجد موقع بعد — انتظر إشارة GPS'); return; }
            var txt = sosText(s);
            if (k === 'sms') {
                var num = ($('sosNum').value || '').replace(/[^\d+]/g, '');
                SV('gbs.sos.num', num);
                location.href = 'sms:' + num + '?body=' + encodeURIComponent(txt);
            } else if (k === 'copy') {
                try { navigator.clipboard.writeText(txt).then(function () { toast('نُسخت رسالة الطوارئ'); }, function () { prompt('انسخ الرسالة:', txt); }); } catch (er) { prompt('انسخ الرسالة:', txt); }
            } else if (k === 'share') {
                var C = window.Capacitor, Sh = C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.Share;
                if (Sh) Sh.share({ title: 'موقعي — طوارئ', text: txt }).catch(function () { });
                else if (navigator.share) navigator.share({ title: 'موقعي — طوارئ', text: txt }).catch(function () { });
                else { try { navigator.clipboard.writeText(txt); toast('نُسخت رسالة الطوارئ'); } catch (er) { prompt('انسخ الرسالة:', txt); } }
            }
        });
        sosEl.querySelector('#sosNum').addEventListener('change', function () { SV('gbs.sos.num', this.value.replace(/[^\d+]/g, '')); });
        sosUpd();
    }
    function closeSos() { if (sosEl) { sosEl.remove(); sosEl = null; } }
    function sosUpd() {
        if (!sosEl) return;
        var s = sosPos(), A = api();
        if (!s) { set2($('sosLat'), 'بانتظار GPS…'); set2($('sosLng'), ''); return; }
        var p = s.p;
        set2($('sosLat'), p.lat.toFixed(6)); set2($('sosLng'), p.lng.toFixed(6));
        set2($('sosDms'), A && A.fmtCoord ? dms(p.lat, true) + '  ' + dms(p.lng, false) : '');
        set2($('sosMgrs'), 'MGRS  ' + toMGRS(p.lat, p.lng));
        set2($('sosUtm'), 'UTM  ' + fmtUTM(toUTM(p.lat, p.lng)));
        set2($('sosMeta'), (s.last ? '⚠ آخر موقع معروف' : s.stale ? '⚠ الموقع قديم' : '✓ موقع حي') + (fin(p.acc) ? ' · الدقة ±' + Math.round(p.acc) + ' م' : '') + (fin(s.alt) ? ' · الارتفاع ' + Math.round(s.alt) + ' م' : '') + (s.age != null ? ' · منذ ' + Math.round(s.age / 1000) + ' ث' : ''));
        sosEl.classList.toggle('stale', !!(s.stale || s.last));
    }
    function dms(v, isLat) {
        var h = isLat ? (v >= 0 ? 'N' : 'S') : (v >= 0 ? 'E' : 'W'), a = Math.abs(v), d = Math.floor(a), mf = (a - d) * 60, m = Math.floor(mf), s = (mf - m) * 60;
        if (s >= 59.95) { s = 0; m++; } if (m >= 60) { m = 0; d++; }
        return d + '°' + ('0' + m).slice(-2) + '\'' + (s < 10 ? '0' : '') + s.toFixed(1) + '"' + h;
    }

    /* ======================= الربط ======================= */
    window.addEventListener('gbs:pos', function () {
        var m = me();
        routeOnPos(m); offOnPos(m);
        if (sosEl) sosUpd();
    });
    window.GBS_PLUS = {
        home: home, update: update,
        route: function () { return R; }, addPt: addPt, routeSheet: routeSheet, routeStart: routeStart, routeStop: routeStop, routeStep: routeStep, routeLeft: routeLeft,
        follow: function () { return FOL ? folLine() : null; }, off: function () { return off; }, offCfg: function () { return OFF; },
        openSos: openSos, closeSos: closeSos, sosOpen: function () { return !!sosEl; }, sosText: function () { var s = sosPos(); return s ? sosText(s) : ''; },
        toUTM: toUTM, fmtUTM: fmtUTM, toMGRS: toMGRS, sunTimes: sunTimes, sunInfo: sunInfo, qibla: qibla, nearest: nearest, dms: dms, bat: function () { return bat; }
    };
})();
