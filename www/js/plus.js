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
    var OFF = LS('gbs.offr', { on: true, thr: 150 });
    function saveR() { SV('gbs.route', R); }
    function routeTarget(silent) {
        var A = api(), p = R.pts[R.idx]; if (!A || !p) return;
        /* وجهة محفوظة: نختارها هي نفسها (نفس الاسم في الرئيسية والخريطة) بدل وجهة وسيطة */
        if (p.did && A.db().dests.some(function (d) { return d.id === p.did; })) {
            A.db().dests = A.db().dests.filter(function (d) { return d.id !== 'gbs-route'; });
            R.minD = null; saveR();
            if (A.select) A.select(p.did); else { A.db().sel = p.did; A.persist(); }
            if (!silent) toast('التالي: ' + p.name + ' (' + (R.idx + 1) + '/' + R.pts.length + ')');
            return;
        }
        A.upsertDest({ id: 'gbs-route', name: (R.quick || p.did) ? p.name : 'خط السير ' + (R.idx + 1) + '/' + R.pts.length + ': ' + p.name, emoji: p.did ? (p.emoji || '📍') : '🧭', lat: p.lat, lng: p.lng });
        R.minD = null; saveR();
        if (A.select) A.select('gbs-route'); else { A.db().sel = 'gbs-route'; A.persist(); }
        if (!silent) toast('التالي: ' + p.name + ' (' + (R.idx + 1) + '/' + R.pts.length + ')');
    }
    function routeStart() {
        if (!R.pts.length) { toast('أضف نقطة واحدة على الأقل'); return; }
        var m = me(); R.on = true; R.idx = 0; R.s = m ? { lat: m.lat, lng: m.lng } : null; R.geo = null; saveR(); offReset(); routeTarget(true);
        toast(R.quick ? '🎯 التوجه إلى ' + R.pts[0].name + ' — يُحسب الطريق على الشوارع' : 'بدأ خط السير — النقطة 1/' + R.pts.length + ': ' + R.pts[0].name);
        var M = window.GBS_MAP; if (M && M.navFollow) M.navFollow();
        roadGen++; roadBusy = false;
        refresh(); roadCalc(0);
    }
    /* «توجّه» إلى نقطة: خط سير سريع بنقطة واحدة؛ يُحفظ خط السير المخطط ويعود بعد الانتهاء */
    function goTo(p) {
        if (!me() && !R.s) toast('بانتظار إشارة GPS لحساب الطريق…');
        if (!R.quick) R.plan = R.pts.length ? { pts: R.pts.slice(), rad: R.rad } : null;
        R.pts = [{ lat: +(+p.lat).toFixed(6), lng: +(+p.lng).toFixed(6), name: String(p.name || 'نقطة').slice(0, 40), emoji: p.emoji || '🎯', did: p.did || undefined }];
        R.quick = true; R.on = false; saveR();
        routeStart();
    }
    function routeStop(msg) {
        R.on = false; roadGen++; roadBusy = false; roadMsg = ''; pvw = null;
        var qd = R.quick && R.pts[0] && R.pts[0].did;
        if (R.quick) { R.pts = R.plan ? R.plan.pts : []; R.quick = false; R.plan = null; R.geo = null; R.idx = 0; }
        saveR(); offReset();
        var A = api(); if (A) { var D = A.db(); if (D.sel === 'gbs-route' || (qd && D.sel === qd)) { D.sel = null; A.persist(); } D.dests = D.dests.filter(function (d) { return d.id !== 'gbs-route'; }); A.persist(); if (A.tab() === 'home') A.repaint(); }
        if (msg) toast(msg); refresh();
    }
    /* حذف خط السير كله (بعد تأكيد): يوقف التوجّه ويمسح النقاط والطريق المحسوب؛ الوجهات المحفوظة لا تتأثر */
    function routeClear(ask) {
        if (!R.pts.length && !R.on) { toast('لا يوجد خط سير'); return; }
        var go = function () {
            if (R.on) routeStop();
            R.pts = []; R.idx = 0; R.plan = null; R.quick = false; R.geo = null; R.s = null;
            saveR(); offReset(); refresh();
            toast('🗑 حُذف خط السير');
        };
        if (ask && window.showConfirm) showConfirm('حذف خط السير', 'حذف خط السير من الخريطة؟ (الوجهات المحفوظة لا تتأثر)', go); else go();
    }
    function routeStep(dir) {
        if (!R.on) return;
        var ni = R.idx + dir;
        if (ni < 0) return;
        if (ni >= R.pts.length) { vib([300, 120, 300, 120, 600]); routeStop('🏁 وصلت إلى نهاية خط السير'); return; }
        var prev = R.pts[R.idx]; R.idx = ni; R.s = prev ? { lat: prev.lat, lng: prev.lng } : R.s; offReset(); routeTarget(); refresh();
    }
    /* المتبقي: على الطريق إن كان محسوبًا (من موضعك المُسقط على الطريق)، وإلا خطوط مستقيمة */
    function routeLeft(m) {
        if (!R.on || !R.pts[R.idx]) return null;
        var lg = legOf(R.idx), d;
        if (lg && m) { var nb = nearest(m, lg.p); d = nb ? lg.len - lg.cum[nb.i - 1] - nb.t * (lg.cum[nb.i] - lg.cum[nb.i - 1]) : G(m, R.pts[R.idx]).m; }
        else d = m ? G(m, R.pts[R.idx]).m : 0;
        for (var i = R.idx + 1; i < R.pts.length; i++) { var l2 = legOf(i); d += l2 ? l2.len : G(R.pts[i - 1], R.pts[i]).m; }
        return d;
    }
    /* ======================= الطريق على الشوارع (مسفلتة وترابية) =======================
       يُحسب مرة واحدة عبر الإنترنت من خادم التوجيه المجاني لـ OpenStreetMap (FOSSGIS):
       Valhalla بملف السيارة مع تفضيل الطرق الترابية واختيار الأقصر، ثم OSRM احتياطًا.
       النتيجة تُحفظ على الهاتف وتعمل بعدها دون إنترنت. حين لا يوجد طريق قريب يوصل خط مستقيم (يُرسم متقطعًا). */
    var roadBusy = false, roadMsg = '', roadGen = 0;
    function legOf(i) { var g = R.geo, l = g && g.legs && g.legs[i]; if (!l || !l.p || l.p.length < 2) return null; if (!l.cum) prep(l); return l; }
    function prep(l) { var c = [0]; for (var i = 1; i < l.p.length; i++) c.push(c[i - 1] + G(l.p[i - 1], l.p[i]).m); l.cum = c; l.len = c[c.length - 1]; }
    function dec6(str) {
        var i = 0, lat = 0, lng = 0, out = [];
        while (i < str.length) {
            for (var k = 0; k < 2; k++) {
                var sh = 0, rs = 0, b;
                do { b = str.charCodeAt(i++) - 63; rs |= (b & 31) << sh; sh += 5; } while (b >= 32 && i <= str.length);
                var v = rs & 1 ? ~(rs >> 1) : rs >> 1;
                if (k === 0) lat += v; else lng += v;
            }
            out.push({ lat: lat / 1e6, lng: lng / 1e6 });
        }
        return out;
    }
    function fetchJ(url) {
        var ctl = window.AbortController ? new AbortController() : null, tm = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
        return fetch(url, { signal: ctl ? ctl.signal : undefined }).then(function (r) { return r.json().then(function (d) { clearTimeout(tm); if (!r.ok) { var e = new Error('HTTP ' + r.status); e.body = d; throw e; } return d; }); }, function (e) { clearTimeout(tm); throw e; });
    }
    /* في تطبيق أندرويد نستعمل HTTP الأصلي (لا قيود CORS)، وإن تعذّر نرجع إلى fetch */
    function httpGet(url) {
        var C = window.Capacitor, H = C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.CapacitorHttp;
        if (!H) return fetchJ(url);
        return H.request({ url: url, method: 'GET', headers: { Accept: 'application/json' }, connectTimeout: 15000, readTimeout: 20000 }).then(function (r) {
            var d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; if (r.status >= 400) { var e = new Error('HTTP ' + r.status); e.http = 1; throw e; } return d;
        }).catch(function (e) { if (e && e.http) throw e; return fetchJ(url); });
    }
    var VAL = 'https://valhalla1.openstreetmap.de/route?json=', OSRM = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/';
    function vq(a, b, opt, alts) {
        var q = { locations: [{ lat: +a.lat.toFixed(6), lon: +a.lng.toFixed(6), type: 'break' }, { lat: +b.lat.toFixed(6), lon: +b.lng.toFixed(6), type: 'break' }],
            costing: 'auto', costing_options: { auto: opt }, directions_type: 'none', units: 'kilometers' };
        if (alts) q.alternates = alts;
        return httpGet(VAL + encodeURIComponent(JSON.stringify(q))).then(function (d) {
            var lg = d && d.trip && d.trip.legs && d.trip.legs[0]; if (!lg || !lg.shape) throw new Error('no route');
            var out = [dec6(lg.shape)];
            (d.alternates || []).forEach(function (x) { var l2 = x && x.trip && x.trip.legs && x.trip.legs[0]; if (l2 && l2.shape) out.push(dec6(l2.shape)); });
            return out;
        });
    }
    /* الرئيسي: أقصر طريق مع السماح الكامل بالطرق الترابية + بدائل يقترحها الخادم */
    function valhalla(a, b) { return vq(a, b, { use_tracks: 1, shortest: true, exclude_unpaved: false, use_ferry: 0 }, 3); }
    /* اقتراح إضافي يفضّل الطرق الترابية والصغيرة ويتجنب الطرق السريعة */
    function valhallaDirt(a, b) { return vq(a, b, { use_tracks: 1, use_highways: 0, use_primary: 0, use_living_streets: 1, service_penalty: 0, exclude_unpaved: false, use_ferry: 0 }, 0); }
    /* اقتراح «آمن»: يفضّل الطرق الرئيسية المعروفة ويقلّل المسارات الترابية الضعيفة */
    function valhallaSafe(a, b) { return vq(a, b, { use_tracks: 0.2, use_highways: 1, use_living_streets: 0.3, use_ferry: 0 }, 0); }
    var ALT_MAX = 4;
    function osrm(a, b) {
        return httpGet(OSRM + a.lng.toFixed(6) + ',' + a.lat.toFixed(6) + ';' + b.lng.toFixed(6) + ',' + b.lat.toFixed(6) + '?overview=full&geometries=polyline6&steps=false&alternatives=2').then(function (d) {
            var rs = d && d.code === 'Ok' && d.routes; if (!rs || !rs[0] || !rs[0].geometry) throw new Error('no route');
            return rs.filter(function (r) { return r.geometry; }).map(function (r) { return dec6(r.geometry); });
        });
    }
    /* شكل طريق جاهز: وصلات مستقيمة من النقطة الحقيقية إلى الطريق ومن الطريق إلى الهدف إن ابتعدت عنه */
    function shape(a, b, p0) {
        var p = p0.slice(), cs = 0, ce = 0;
        if (G(a, p[0]).m > 25) { p.unshift({ lat: a.lat, lng: a.lng }); cs = 1; }
        if (G(b, p[p.length - 1]).m > 25) { p.push({ lat: b.lat, lng: b.lng }); ce = 1; }
        var l = { p: simp(p), cs: cs, ce: ce }; prep(l); return l;
    }
    /* بديل مكرر = معظم نقاطه على بعد أقل من 40 م من طريق موجود */
    function same(x, y) {
        if (Math.abs(x.len - y.len) > Math.max(x.len, y.len) * 0.15) return false;
        var n = 12, hit = 0;
        for (var k = 1; k < n; k++) { var q = x.p[Math.floor(x.p.length * k / n)], nb = nearest(q, y.p); if (nb && nb.d < 40) hit++; }
        return hit >= (n - 1) * 0.8;
    }
    function leg(a, b) {
        var tryV = function () { return valhalla(a, b).then(function (ps) { return { ps: ps, src: 'v' }; }); };
        var tryO = function () { return osrm(a, b).then(function (ps) { return { ps: ps, src: 'o' }; }); };
        return tryV().catch(function () { return tryO(); }).then(function (r) {
            var l = shape(a, b, r.ps[0]), dir = G(a, b).m;
            l.src = r.src;
            /* طريق أطول من 4 أضعاف الخط المباشر (ولأكثر من 3 كم) = التفاف كبير؛ نحتفظ به لكن ننبّه */
            l.detour = l.len > dir * 4 && l.len - dir > 3000;
            l.alts = [];
            /* البدائل الآمنة فقط: طرق مسجّلة في الخريطة، دون عبّارات، وليست التفافًا كبيرًا (أطول من 1.6× وبأكثر من 2 كم)،
               والوصلة المستقيمة (خارج الطرق) في أولها وآخرها لا تزيد عن وصلة الرئيسي بأكثر من 500 م (أو 1.5 كم) */
            var offR = function (x) { var o = 0; if (x.cs) o += G(x.p[0], x.p[1]).m; if (x.ce) o += G(x.p[x.p.length - 2], x.p[x.p.length - 1]).m; return o; };
            var mainOff = offR(l);
            var safe = function (x) {
                if (x.len > l.len * 1.6 && x.len - l.len > 2000) return false;
                return offR(x) <= Math.max(1500, mainOff + 500);
            };
            var add = function (pp) { if (!pp || pp.length < 2) return; var x = shape(a, b, pp); if (!safe(x) || same(x, l) || l.alts.some(function (y) { return same(x, y); })) return; if (l.alts.length < ALT_MAX) l.alts.push({ p: x.p, cs: x.cs, ce: x.ce, len: x.len }); };
            r.ps.slice(1).forEach(add);
            if (r.src !== 'v') return l;
            /* اقتراحان إضافيان (ترابي ثم رئيسي آمن)، كل طلب بعد ثانية احترامًا لحد الخادم */
            var wait = function () { return new Promise(function (res) { setTimeout(res, 1100); }); };
            return wait().then(function () { return valhallaDirt(a, b); }).then(function (ps) { add(ps[0]); }, function () { })
                .then(wait).then(function () { return valhallaSafe(a, b); }).then(function (ps) { add(ps[0]); }, function () { })
                .then(function () { return l; });
        }, function () { return null; });
    }
    /* تبسيط بسيط للنقاط المتقاربة جدًا (أقل من 4 م) لتخفيف الحفظ والرسم */
    function simp(p) { var o = [p[0]]; for (var i = 1; i < p.length - 1; i++) if (G(o[o.length - 1], p[i]).m >= 4) o.push(p[i]); o.push(p[p.length - 1]); return o; }
    function roadCalc(from, fromMe) {
        if (!R.on || roadBusy) return;
        if (!navigator.onLine) { roadMsg = 'دون إنترنت — خطوط مستقيمة. اضغط «احسب الطريق» عند توفر الإنترنت'; refresh(); return; }
        var start = fromMe ? me() : (from === 0 ? R.s : R.pts[from - 1]);
        if (!R.geo || !Array.isArray(R.geo.legs)) R.geo = { legs: [] };
        roadBusy = true; roadMsg = '⏳ يُحسب الطريق على الشوارع…'; refresh();
        var i = from, a = start, okN = 0, failN = 0, det = 0, gen = roadGen;
        function next() {
            if (gen !== roadGen) return; /* بدأ خط سير جديد: أُلغي هذا الحساب */
            if (!R.on || i >= R.pts.length) return finish();
            var b = R.pts[i];
            if (!a) { R.geo.legs[i] = null; a = b; i++; return next(); }
            leg(a, b).then(function (l) {
                if (gen !== roadGen) return;
                if (l) { okN++; if (l.detour) det++; } else failN++;
                R.geo.legs[i] = l; a = b; i++;
                saveR(); refresh();
                setTimeout(next, 1100); /* حد الخادم: طلب واحد في الثانية */
            });
        }
        function finish() {
            roadBusy = false; if (!R.on || !R.geo) { refresh(); return; } R.geo.at = Date.now(); saveR(); folPts = null; offReset();
            roadMsg = okN && !failN ? '' : okN ? 'بعض المقاطع بلا طريق معروف — رُسمت مستقيمة (متقطعة)' : 'تعذّر حساب الطريق — خطوط مستقيمة';
            toast(okN ? '🛣 حُسب خط السير على الطرق' + (det ? ' (يوجد التفاف كبير في ' + det + ' مقطع)' : '') : '⚠ تعذّر الوصول لخادم الطرق — يُستعمل الخط المستقيم');
            refresh();
        }
        next();
    }
    /* اتجاه الطريق أمامك: نقطة على الطريق تبعد ~120 م بعد موضعك المُسقط عليه */
    function roadAhead(m) {
        var lg = R.on && legOf(R.idx); if (!lg || !m) return null;
        var nb = nearest(m, lg.p); if (!nb) return null;
        var want = lg.cum[nb.i - 1] + nb.t * (lg.cum[nb.i] - lg.cum[nb.i - 1]) + 120, j = nb.i;
        while (j < lg.p.length - 1 && lg.cum[j] < want) j++;
        var q = lg.p[j], g = G(m, q);
        return { brg: g.brg, d: nb.d, q: q };
    }
    function routeLegLeft(m) { var lg = legOf(R.idx), nb = lg && m && nearest(m, lg.p); return nb ? lg.len - lg.cum[nb.i - 1] - nb.t * (lg.cum[nb.i] - lg.cum[nb.i - 1]) : null; }
    /* سطر الملاحة لأعلى الخريطة */
    function navInfo() {
        if (!R.on || !R.pts[R.idx]) return null;
        var m = me(), p = R.pts[R.idx], lg = legOf(R.idx), d = m ? (lg ? routeLegLeft(m) : G(m, p).m) : null, left = routeLeft(m);
        return { off: !!off.on, busy: roadBusy, road: !!lg,
            t: (off.on ? '⚠ خارج الطريق ' + fmtD(off.d) + ' · ' : '🧭 ') + (R.idx + 1) + '/' + R.pts.length + ' ' + p.name + (d != null ? ' · ' + fmtD(d) + (lg ? ' على الطريق' : ' (مستقيم)') : '') + (left != null && R.pts.length > 1 ? ' · المتبقي ' + fmtD(left) : '') + (roadBusy ? ' · ⏳ حساب الطريق' : '') };
    }
    /* ======================= الطرق البديلة (اقتراحات ترابية/أقصر) ======================= */
    var pvw = null; /* {leg, i} البديل قيد المعاينة */
    function alts() { var lg = R.on && legOf(R.idx); return lg && lg.alts && lg.alts.length ? lg.alts : []; }
    function altLabel(a, lg) { var df = a.len - lg.len; return fmtD(a.len) + (Math.abs(df) < 50 ? ' (نفس الطول تقريبًا)' : df < 0 ? ' · أقصر بـ ' + fmtD(-df) : ' · أطول بـ ' + fmtD(df)); }
    function altSheet() {
        var lg = R.on && legOf(R.idx), A = alts(); if (!lg) return;
        var html = '<p class="hint">الطريق الرئيسي (اللون الذهبي) هو أقصر طريق مسجّل. هذه طرق قريبة آمنة (مسجّلة في الخريطة، دون التفاف كبير) — منها ترابية — مرسومة بخط رفيع أزرق. إن سلكت أحدها بنفسك يصبح هو خط السير تلقائيًا.</p>'
            + '<div class="px-alt main"><b>🟡 الطريق الحالي</b><span>' + fmtD(lg.len) + '</span></div>'
            + (A.length ? A.map(function (a, i) {
                return '<div class="px-alt"><b>🔵 بديل ' + (i + 1) + '</b><span>' + esc(altLabel(a, lg)) + '</span>'
                    + '<div class="px-alt-b"><button type="button" class="btn btn-ghost" data-a="pv" data-i="' + i + '">👁 معاينة</button><button type="button" class="btn btn-primary" data-a="use" data-i="' + i + '">✓ استعمله</button></div></div>';
            }).join('') : '<p class="hint">لا توجد طرق بديلة مسجّلة قريبة لهذا المقطع.</p>');
        var b = sheet('🛤 طرق بديلة', html); if (!b) return;
        b.onclick = function (e) {
            var k = e.target.closest('[data-a]'); if (!k) return;
            var i = +k.getAttribute('data-i');
            if (k.getAttribute('data-a') === 'pv') { closeSheet(); preview(i); } else { closeSheet(); useAlt(i); }
        };
    }
    function preview(i) {
        var lg = legOf(R.idx), a = alts()[i]; if (!lg || !a) return;
        pvw = { leg: R.idx, i: i };
        var M = window.GBS_MAP; if (M && M.fitPts) M.fitPts(a.p.concat(lg.p));
        refresh();
    }
    function endPreview() { pvw = null; refresh(); }
    function useAlt(i, auto) {
        var lg = legOf(R.idx), a = lg && lg.alts && lg.alts[i]; if (!a) return;
        var old = { p: lg.p, cs: lg.cs, ce: lg.ce, len: lg.len };
        lg.p = a.p; lg.cs = a.cs; lg.ce = a.ce; lg.cum = null; prep(lg); lg.detour = false;
        lg.alts[i] = old; pvw = null; folPts = null; offReset(); saveR();
        toast(auto ? '🛤 سلكت طريقًا بديلًا — صار هو خط السير (' + fmtD(lg.len) + ')' : '✓ صار البديل هو خط السير (' + fmtD(lg.len) + ')');
        if (auto) vib(150);
        var M = window.GBS_MAP; if (M && M.navFollow && !auto) M.navFollow();
        refresh();
    }
    function previewInfo() {
        if (!pvw || !R.on || pvw.leg !== R.idx) return null;
        var lg = legOf(R.idx), a = alts()[pvw.i]; if (!lg || !a) { pvw = null; return null; }
        return { i: pvw.i, t: '👁 بديل ' + (pvw.i + 1) + ': ' + altLabel(a, lg) };
    }
    function routeTotal() { var d = 0; for (var i = 1; i < R.pts.length; i++) d += G(R.pts[i - 1], R.pts[i]).m; return d; }
    /* الانتقال التلقائي: داخل نصف قطر الوصول، أو تجاوزت النقطة (اقتربت حتى ضعف النصف ثم بدأت تبتعد) */
    function routeOnPos(m) {
        if (!R.on || !m) return;
        /* بدأ خط السير قبل وجود إشارة GPS: أول موقع يصبح نقطة البداية ويُحسب طريقه */
        if (!R.s && R.idx === 0) { R.s = { lat: m.lat, lng: m.lng }; saveR(); if (!legOf(0)) roadCalc(0); }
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
            var a = [];
            for (var i = R.idx; i < R.pts.length; i++) {
                var lg = legOf(i), st = i === R.idx ? (R.idx > 0 ? R.pts[R.idx - 1] : R.s) : R.pts[i - 1];
                a = a.concat(lg ? lg.p : st ? [st, R.pts[i]] : [R.pts[i]]);
            }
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
            if (!best || d < best.d) best = { d: d, i: i, t: t, q: { lat: p.lat + y / K, lng: p.lng + x / (K * cl) } };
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
    /* سلكت طريقًا بديلًا بنفسك؟ بعد قراءتين متتاليتين عليه (≤ 45 م) وأنت بعيد عن الرئيسي (> 70 م)
       يصبح هو خط السير تلقائيًا دون إنذار انحراف */
    var altHit = { i: -1, n: 0 };
    function altAuto(m, dMain) {
        if (!R.on || dMain <= 70) { altHit.n = 0; return false; }
        var A = alts(), bi = -1, bd = 45;
        for (var i = 0; i < A.length; i++) { var q = nearest(m, A[i].p); if (q && q.d < bd) { bd = q.d; bi = i; } }
        if (bi < 0) { altHit.n = 0; return false; }
        altHit.n = altHit.i === bi ? altHit.n + 1 : 1; altHit.i = bi;
        if (altHit.n < 2) return false;
        altHit.n = 0; useAlt(bi, true); return true;
    }
    function offOnPos(m) {
        if (m && R.on && !(m.acc > 60)) { var l0 = refLine(), n0 = l0 && nearest(m, l0); if (n0) altAuto(m, n0.d); }
        if (!OFF.on || !m) { if (off.on) { offReset(); refresh(); } return; }
        var line = refLine(); if (!line) { if (off.on) { offReset(); refresh(); } return; }
        var thr = OFF.thr || 150;
        if (m.acc > thr / 2) return; /* دقة ضعيفة: لا نحكم */
        var nb = nearest(m, line); if (!nb) return;
        off.d = nb.d; off.q = nb.q;
        if (nb.d > thr) {
            off.n++;
            if (off.n >= 3 && (!off.on || Date.now() - off.at > 20000)) {
                off.on = true; off.at = Date.now();
                vib([900, 150, 900, 150, 900, 150, 900]); beep();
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
        return '<div class="px-nav"><div class="px-off" id="pxOff" hidden><b id="pxOffT"></b><span id="pxOffS"></span></div>'
            + '<div class="px-route" id="pxRoute" hidden><div class="px-rt"><b id="pxRtT"></b><span id="pxRtS"></span></div>'
            + '<div class="px-road" id="pxRoad" hidden><i id="pxRoadA">⬆</i><span id="pxRoadT"></span></div><div class="px-rmsg" id="pxRtM" hidden></div><button type="button" class="px-altb" id="pxAlts" data-px="alts" hidden></button>'
            + '<div class="px-rb"><button type="button" data-px="prev">السابقة</button><button type="button" data-px="next">التالية</button><button type="button" data-px="road">🛣 احسب الطريق</button><button type="button" data-px="route">إدارة</button></div></div></div>'
            + '<div class="px-trip" id="pxTrip" hidden><div><small>المسافة</small><b id="pxTd">—</b></div><div><small>زمن الحركة</small><b id="pxTm">—</b></div><div><small>المتوسط</small><b id="pxTa">—</b></div><div><small>الأقصى</small><b id="pxTx">—</b></div></div>'
            + '<div class="px-info"><span id="pxSun"></span><span id="pxQib"></span><span id="pxBat"></span></div>';
    }
    function home(body) {
        el = document.createElement('div');
        el.className = 'px-home';
        el.innerHTML = homeHTML();
        var x = body.querySelector('.lx-x');
        if (x) x.parentNode.insertBefore(el, x.nextSibling); else body.appendChild(el);
        /* شريط الملاحة (خط السير/الانحراف) قبل الأزرار مباشرة، قريبًا من البوصلة */
        var nv = el.querySelector('.px-nav'); if (x && nv) x.parentNode.insertBefore(nv, x); nv && nv.addEventListener('click', onClick);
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
        else if (k === 'alts') altSheet();
        else if (k === 'road') { if (roadBusy) return; var m = me(); roadCalc(R.idx, !!m); }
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
                set2($('pxRtS'), (m ? 'إليها ' + fmtD(legOf(R.idx) ? routeLegLeft(m) : G(m, p).m) + (legOf(R.idx) ? ' على الطريق' : '') + ' · ' : '') + 'المتبقي من خط السير ' + (left != null ? fmtD(left) : '—'));
                var ra = roadAhead(m), rd = $('pxRoad');
                if (rd) {
                    rd.hidden = !ra;
                    if (ra) {
                        var rel2 = L && L.heading ? ((ra.brg - L.heading.h + 540) % 360) - 180 : null;
                        set2($('pxRoadT'), off.on ? 'الطريق يبعد ' + fmtD(ra.d) + ' — ارجع إليه' : '🛣 اتبع الطريق: ' + Math.round(ra.brg) + '° ' + dirL(ra.brg) + (rel2 == null ? '' : Math.abs(rel2) < 12 ? ' · إلى الأمام' : ' · ' + (rel2 > 0 ? 'يمينك ' : 'يسارك ') + Math.round(Math.abs(rel2)) + '°'));
                        var ae = $('pxRoadA'); if (ae) ae.style.transform = 'rotate(' + Math.round(rel2 == null ? ra.brg : rel2) + 'deg)';
                        rd.classList.toggle('bad', !!off.on);
                    }
                }
                var lg0 = legOf(R.idx), mt = roadMsg || (lg0 && lg0.detour ? '⚠ الطريق لهذه النقطة فيه التفاف كبير مقارنة بالخط المباشر' : '') || (R.on && !lg0 && !roadBusy ? 'خط مستقيم — اضغط «احسب الطريق» لرسمه على الشوارع' : '');
                var me2 = $('pxRtM'); if (me2) { me2.hidden = !mt; set2(me2, mt); }
                var nA = alts().length, ab = $('pxAlts'); if (ab) { ab.hidden = !nA; set2(ab, '🛤 ' + nA + (nA === 1 ? ' طريق بديل قريب' : ' طرق بديلة قريبة') + ' على الخريطة — اضغط للمعاينة'); }
                var rbb = r.querySelector('[data-px="road"]'); if (rbb) { rbb.disabled = roadBusy; set2(rbb, roadBusy ? '⏳ جارٍ…' : '🛣 احسب الطريق'); }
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
            + '<p class="hint">🛣 عند البدء يُحسب الطريق على الشوارع المسفلتة والترابية (أقصر طريق) — يحتاج إنترنت مرة واحدة، وتُرسل نقاط خط السير فقط إلى خادم الطرق المجاني لـ OpenStreetMap. بعدها يُحفظ ويعمل دون إنترنت. حيث لا توجد طرق مسجّلة يُرسم خط مستقيم متقطع.</p>'
            + '<div class="px-row2">' + (R.on ? '<button type="button" class="btn btn-ghost" data-r="stop">⏹ إيقاف خط السير</button>' : '<button type="button" class="btn btn-primary" data-r="start"' + (R.pts.length ? '' : ' disabled') + '>▶ ابدأ خط السير</button>')
            + '<button type="button" class="btn btn-ghost" data-r="clear"' + (R.pts.length ? '' : ' disabled') + '>🗑 مسح الكل</button></div>'
            + '<div class="lx-sec px-set"><b>نصف قطر الوصول</b><div class="px-seg" data-g="rad">' + [50, 100, 200, 500].map(function (v) { return '<button type="button" data-v="' + v + '" class="' + ((R.rad || 100) === v ? 'on' : '') + '">' + v + ' م</button>'; }).join('') + '</div></div>'
            + '<div class="lx-sec px-set"><b>إنذار الانحراف عن المسار</b><label class="px-tg"><input type="checkbox" id="pxOffOn"' + (OFF.on ? ' checked' : '') + '> اهتزاز وصوت إذا ابتعدت عن خط السير أو عن الرحلة المتّبعة</label>'
            + '<div class="px-seg" data-g="thr">' + [100, 150, 300, 1000].map(function (v) { return '<button type="button" data-v="' + v + '" class="' + ((OFF.thr || 150) === v ? 'on' : '') + '">' + (v >= 1000 ? '1 كم' : v + ' م') + '</button>'; }).join('') + '</div>'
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
        route: function () { return R; }, goTo: goTo, alts: alts, altSheet: altSheet, preview: preview, endPreview: endPreview, useAlt: useAlt, previewInfo: previewInfo, previewing: function () { return !!previewInfo(); }, legOf: legOf, navInfo: navInfo, roadAhead: roadAhead, roadCalc: roadCalc, dec6: dec6, roadBusy: function () { return roadBusy; }, addPt: addPt, routeSheet: routeSheet, routeStart: routeStart, routeStop: routeStop, routeClear: routeClear, routeStep: routeStep, routeLeft: routeLeft,
        follow: function () { return FOL ? folLine() : null; }, off: function () { return off; }, offCfg: function () { return OFF; },
        openSos: openSos, closeSos: closeSos, sosOpen: function () { return !!sosEl; }, sosText: function () { var s = sosPos(); return s ? sosText(s) : ''; },
        toUTM: toUTM, fmtUTM: fmtUTM, toMGRS: toMGRS, sunTimes: sunTimes, sunInfo: sunInfo, qibla: qibla, nearest: nearest, dms: dms, bat: function () { return bat; }
    };
})();
