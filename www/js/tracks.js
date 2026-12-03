/* GBS_TRACKS — الطرق الترابية (highway=track من OpenStreetMap) تظهر تلقائيًا على الخريطة.
   تُجلب مرة واحدة لكل مربّع (z11 ≈ 19 كم) عند وجود إنترنت، وتُخزَّن في الجهاز فتعمل بعدها بلا إنترنت.
   يُرسَل إلى خادم Overpass حدّ المربّع المعروض فقط (لا موقعك ولا أي بيانات شخصية). */
(function () {
    'use strict';
    var Z = 11, TTL = 60 * 864e5, EP = 'https://overpass-api.de/api/interpreter?data=', mem = {}, q = [], busy = false, last = 0, db = null, onNew = null, fails = 0;
    function key(x, y) { return x + '/' + y; }
    function idb() {
        if (db) return db;
        db = new Promise(function (ok) {
            try {
                var r = indexedDB.open('gbs-tracks', 1);
                r.onupgradeneeded = function () { r.result.createObjectStore('t'); };
                r.onsuccess = function () { ok(r.result); }; r.onerror = function () { ok(null); };
            } catch (e) { ok(null); }
        });
        return db;
    }
    function put(k, v) { idb().then(function (d) { if (d) try { d.transaction('t', 'readwrite').objectStore('t').put(v, k); } catch (e) { } }); }
    function load(k) {
        return idb().then(function (d) {
            return new Promise(function (ok) {
                if (!d) return ok(null);
                try { var r = d.transaction('t').objectStore('t').get(k); r.onsuccess = function () { ok(r.result || null); }; r.onerror = function () { ok(null); }; } catch (e) { ok(null); }
            });
        });
    }
    function bbox(x, y) {
        var n = Math.pow(2, Z), w = x / n * 360 - 180, e = (x + 1) / n * 360 - 180;
        function la(t) { var m = Math.PI - 2 * Math.PI * t / n; return 180 / Math.PI * Math.atan(0.5 * (Math.exp(m) - Math.exp(-m))); }
        return { s: la(y + 1), n: la(y), w: w, e: e };
    }
    function get(url) {
        var C = window.Capacitor, H = C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.CapacitorHttp;
        if (H) return H.request({ url: url, method: 'GET', connectTimeout: 20000, readTimeout: 40000 }).then(function (r) { if (r.status >= 400) throw new Error('HTTP ' + r.status); return typeof r.data === 'string' ? JSON.parse(r.data) : r.data; });
        return fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
    }
    function fetchTile(x, y) {
        var b = bbox(x, y), ql = '[out:json][timeout:30];way["highway"="track"](' + [b.s, b.w, b.n, b.e].map(function (v) { return v.toFixed(5); }).join(',') + ');out geom qt;';
        return get(EP + encodeURIComponent(ql)).then(function (d) {
            var ways = (d.elements || []).filter(function (e) { return e.geometry && e.geometry.length > 1; }).map(function (e) {
                return e.geometry.map(function (g) { return [+g.lat.toFixed(5), +g.lon.toFixed(5)]; });
            });
            return ways;
        });
    }
    function pump() {
        if (busy || !q.length) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        var wait = Math.max(0, last + 1500 - Date.now());
        busy = true;
        setTimeout(function () {
            var k = q.shift(), p = k.split('/'), x = +p[0], y = +p[1];
            fetchTile(x, y).then(function (w) {
                mem[k] = { t: Date.now(), w: w }; put(k, mem[k]); fails = 0; if (onNew) onNew();
            }).catch(function () { fails++; mem[k] = mem[k] || null; delete mem[k]; if (fails < 3) setTimeout(function () { want(k); }, 20000); })
              .then(function () { last = Date.now(); busy = false; pump(); });
        }, wait);
    }
    function want(k) { if (q.indexOf(k) < 0) q.push(k); pump(); }
    /* يُرجع قائمة الخطوط الجاهزة للمربّعات التي تغطي الحدّ، ويطلب الناقص */
    function view(s, w, n, e) {
        var N = Math.pow(2, Z);
        function tx(lng) { return Math.max(0, Math.min(N - 1, Math.floor((lng + 180) / 360 * N))); }
        function ty(lat) { var sn = Math.sin(lat * Math.PI / 180); return Math.max(0, Math.min(N - 1, Math.floor((0.5 - Math.log((1 + sn) / (1 - sn)) / (4 * Math.PI)) * N))); }
        var x0 = tx(w), x1 = tx(e), y0 = ty(n), y1 = ty(s), out = [], cnt = 0;
        if ((x1 - x0 + 1) * (y1 - y0 + 1) > 12) return out;
        for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) {
            var k = key(x, y), m = mem[k];
            if (m && m.w) { out.push(m.w); if (Date.now() - m.t > TTL) want(k); continue; }
            if (m === undefined) {
                mem[k] = 0;
                (function (k) { load(k).then(function (v) { if (v && v.w) { mem[k] = v; if (onNew) onNew(); if (Date.now() - v.t > TTL) want(k); } else { delete mem[k]; want(k); } }); })(k);
            }
            cnt++;
        }
        return out;
    }
    window.GBS_TRACKS = { view: view, onNew: function (f) { onNew = f; }, _mem: mem, Z: Z };
})();
