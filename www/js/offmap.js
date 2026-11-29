/* =====================================================
   GBS — خرائط بدون إنترنت من ملفات MBTiles  (window.GBS_OFFMAP)
   - يختار المستخدم ملف خريطة لمنطقته مرة واحدة (MBTiles: قاعدة SQLite فيها بلاطات png/jpg/webp)،
     فيُحفظ داخل التطبيق (IndexedDB) ويبقى بعد إغلاقه، وتُعرض منه الخريطة دون أي اتصال.
   - قارئ SQLite مكتوب هنا للقراءة فقط، دون مكتبات خارجية ودون إنترنت: يقرأ من الملف الصفحات التي يحتاجها فقط
     (لا يُحمَّل الملف كله في الذاكرة مهما كان حجمه).
   - الملف لا يُرسل لأي خادم.
   ===================================================== */
(function () {
    'use strict';
    var DBN = 'gbs-offmaps', ST = 'files';
    var TD = new TextDecoder('utf-8');
    function E(code) { var e = new Error(code); e.code = code; return e; }
    var MSG = {
        notsqlite: 'الملف ليس ملف خريطة MBTiles (قاعدة SQLite).',
        notmbtiles: 'الملف لا يحتوي جدول بلاطات (tiles) — ليس MBTiles.',
        vector: 'هذا ملف خريطة متجهي (vector/pbf). التطبيق يحتاج ملفًا بصور (png أو jpg أو webp).',
        empty: 'لا توجد بلاطات داخل الملف.',
        quota: 'لا توجد مساحة كافية على الهاتف لحفظ الملف.',
        nodb: 'هذا الجهاز لا يدعم حفظ ملفات الخرائط.',
        badpage: 'الملف تالف أو بصيغة غير مدعومة.',
        worowid: 'صيغة جدول غير مدعومة في هذا الملف.'
    };
    function msg(e) { return (e && MSG[e.code]) || 'تعذّر فتح الملف: ' + ((e && e.message) || e); }

    /* ---------------- IndexedDB ---------------- */
    function idb() {
        return new Promise(function (res, rej) {
            if (!window.indexedDB) return rej(E('nodb'));
            var r = indexedDB.open(DBN, 1);
            r.onupgradeneeded = function () { r.result.createObjectStore(ST, { keyPath: 'id' }); };
            r.onsuccess = function () { res(r.result); };
            r.onerror = function () { rej(r.error || E('nodb')); };
        });
    }
    function tx(mode, fn) {
        return idb().then(function (db) {
            return new Promise(function (res, rej) {
                var t = db.transaction(ST, mode), out, r = fn(t.objectStore(ST));
                if (r) r.onsuccess = function () { out = r.result; };
                t.oncomplete = function () { db.close(); res(out); };
                t.onerror = t.onabort = function () { db.close(); rej(t.error || E('nodb')); };
            });
        });
    }

    /* ---------------- قارئ SQLite (قراءة فقط) ---------------- */
    function u32(a, o) { return a[o] * 16777216 + (a[o + 1] << 16) + (a[o + 2] << 8) + a[o + 3]; }
    function vint(a, o) {
        var v = 0;
        for (var i = 0; i < 8; i++) { var c = a[o + i]; v = v * 128 + (c & 127); if (c < 128) return [v, o + i + 1]; }
        return [v * 256 + a[o + 8], o + 9];
    }
    function sint(p, d, n) { var v = (p[d] << 24) >> 24; for (var i = 1; i < n; i++) v = v * 256 + p[d + i]; return v; }
    function hdr(a, n) {
        var o = n === 1 ? 100 : 0, t = a[o], nc = (a[o + 3] << 8) | a[o + 4], leaf = t === 10 || t === 13, hs = leaf ? 8 : 12, cells = [];
        if (t !== 2 && t !== 5 && t !== 10 && t !== 13) throw E('badpage');
        for (var i = 0; i < nc; i++) cells.push((a[o + hs + 2 * i] << 8) | a[o + hs + 2 * i + 1]);
        return { t: t, rp: leaf ? 0 : u32(a, o + 8), cells: cells };
    }
    function cls(v) { return v == null ? 0 : typeof v === 'number' ? 1 : typeof v === 'string' ? 2 : 3; }
    function cmp(a, b) {
        var ta = cls(a), tb = cls(b);
        if (ta !== tb) return ta - tb;
        if (ta === 1) return a - b;
        if (ta === 2) return a < b ? -1 : a > b ? 1 : 0;
        if (ta === 3) { for (var i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; }
        return 0;
    }
    function cmpKey(key, vals) { for (var i = 0; i < key.length; i++) { var c = cmp(key[i], vals[i]); if (c) return c; } return 0; }

    function Db(blob) { this.b = blob; this.pc = new Map(); }
    Db.prototype.rd = function (off, len) { return this.b.slice(off, off + len).arrayBuffer().then(function (x) { return new Uint8Array(x); }); };
    Db.prototype.init = function () {
        var me = this;
        if (!me.b || me.b.size < 512) return Promise.reject(E('notsqlite'));
        return me.rd(0, 100).then(function (h) {
            if (TD.decode(h.subarray(0, 15)) !== 'SQLite format 3' || h[15] !== 0) throw E('notsqlite');
            var ps = (h[16] << 8) | h[17]; if (ps === 1) ps = 65536;
            if (ps < 512 || (ps & (ps - 1))) throw E('notsqlite');
            me.ps = ps; me.U = ps - h[20];
            var enc = u32(h, 56);
            me.tdec = enc === 2 ? new TextDecoder('utf-16le') : enc === 3 ? new TextDecoder('utf-16be') : TD;
            return me.scan(1);
        }).then(function (rows) {
            me.schema = rows.map(function (r) { return { type: r.v[0], name: String(r.v[1] || '').toLowerCase(), tbl: String(r.v[2] || '').toLowerCase(), root: r.v[3], sql: r.v[4] || '' }; });
        });
    };
    Db.prototype.page = function (n) {
        var me = this, c = me.pc.get(n);
        if (c) { me.pc.delete(n); me.pc.set(n, c); return c; }
        c = me.rd((n - 1) * me.ps, me.ps);
        me.pc.set(n, c);
        if (me.pc.size > 256) me.pc.delete(me.pc.keys().next().value);
        c.catch(function () { me.pc.delete(n); });
        return c;
    };
    /* الحمولة كاملة مع صفحات الفائض (overflow)؛ local=true: الجزء الموجود في الصفحة فقط (للأعمدة الأولى الصغيرة) */
    Db.prototype.payload = function (a, o, P, isIdx, local) {
        var U = this.U, X = isIdx ? Math.floor((U - 12) * 64 / 255) - 23 : U - 35;
        if (P <= X) return Promise.resolve(a.subarray(o, o + P));
        var M = Math.floor((U - 12) * 32 / 255) - 23, K = M + ((P - M) % (U - 4)), L = K <= X ? K : M;
        if (local) return Promise.resolve(a.subarray(o, o + L));
        var out = new Uint8Array(P), pos = L, nxt = u32(a, o + L), me = this, guard = 0;
        out.set(a.subarray(o, o + L));
        function step() {
            if (pos >= P || !nxt) return out;
            if (++guard > 200000) throw E('badpage');
            return me.rd((nxt - 1) * me.ps, me.ps).then(function (pg) {
                var take = Math.min(P - pos, U - 4);
                out.set(pg.subarray(4, 4 + take), pos); pos += take; nxt = u32(pg, 0);
                return step();
            });
        }
        return Promise.resolve().then(step);
    };
    Db.prototype.rec = function (p) {
        var r = vint(p, 0), hs = r[0], o = r[1], ts = [], vals = [], d = hs;
        while (o < hs) { r = vint(p, o); ts.push(r[0]); o = r[1]; }
        for (var i = 0; i < ts.length; i++) {
            var t = ts[i], v = null, n = 0;
            if (t >= 1 && t <= 6) { n = [0, 1, 2, 3, 4, 6, 8][t]; v = d + n <= p.length ? sint(p, d, n) : undefined; }
            else if (t === 7) { n = 8; v = d + 8 <= p.length ? new DataView(p.buffer, p.byteOffset + d, 8).getFloat64(0) : undefined; }
            else if (t === 8) v = 0;
            else if (t === 9) v = 1;
            else if (t >= 12 && t % 2 === 0) { n = (t - 12) / 2; v = p.subarray(d, d + n); }
            else if (t >= 13) { n = (t - 13) / 2; v = this.tdec.decode(p.subarray(d, d + n)); }
            vals.push(v); d += n;
        }
        return vals;
    };
    /* المرور على كل صفوف جدول */
    Db.prototype.scan = function (root, each, local) {
        var me = this, out = [];
        function walk(n) {
            return me.page(n).then(function (a) {
                var h = hdr(a, n);
                if (h.t === 13) return h.cells.reduce(function (pr, c) {
                    return pr.then(function () {
                        var r = vint(a, c), r2 = vint(a, r[1]);
                        return me.payload(a, r2[1], r[0], false, local).then(function (p) { var row = { id: r2[0], v: me.rec(p) }; if (each) each(row); else out.push(row); });
                    });
                }, Promise.resolve());
                if (h.t === 5) { var kids = h.cells.map(function (c) { return u32(a, c); }); kids.push(h.rp); return kids.reduce(function (pr, k) { return pr.then(function () { return walk(k); }); }, Promise.resolve()); }
                throw E('badpage');
            });
        }
        return walk(root).then(function () { return out; });
    };
    Db.prototype.byRowid = function (root, id) {
        var me = this;
        function go(n, depth) {
            if (depth > 40) throw E('badpage');
            return me.page(n).then(function (a) {
                var h = hdr(a, n), lo, hi, mid;
                if (h.t === 5) {
                    lo = 0; hi = h.cells.length;
                    while (lo < hi) { mid = (lo + hi) >> 1; if (vint(a, h.cells[mid] + 4)[0] < id) lo = mid + 1; else hi = mid; }
                    return go(lo < h.cells.length ? u32(a, h.cells[lo]) : h.rp, depth + 1);
                }
                if (h.t !== 13) throw E('badpage');
                lo = 0; hi = h.cells.length - 1;
                while (lo <= hi) {
                    mid = (lo + hi) >> 1;
                    var r = vint(a, h.cells[mid]), r2 = vint(a, r[1]);
                    if (r2[0] === id) return me.payload(a, r2[1], r[0], false).then(function (p) { return me.rec(p); });
                    if (r2[0] < id) lo = mid + 1; else hi = mid - 1;
                }
                return null;
            });
        }
        return go(root, 0);
    };
    Db.prototype.icell = function (a, h, i) {
        var c = h.cells[i], o = c, ch = 0, me = this;
        if (h.t === 2) { ch = u32(a, c); o = c + 4; }
        var r = vint(a, o);
        return me.payload(a, r[1], r[0], true).then(function (p) { return { ch: ch, v: me.rec(p) }; });
    };
    /* بحث في فهرس: أول مدخل تساوي أعمدته الأولى المفتاح */
    Db.prototype.idxFind = function (root, key) {
        var me = this;
        function go(n, depth) {
            if (depth > 40) throw E('badpage');
            return me.page(n).then(function (a) {
                var h = hdr(a, n);
                if (h.t !== 2 && h.t !== 10) throw E('badpage');
                var lo = 0, hi = h.cells.length;
                function bs() {
                    if (lo >= hi) return fin();
                    var mid = (lo + hi) >> 1;
                    return me.icell(a, h, mid).then(function (cv) { var c = cmpKey(key, cv.v); if (c === 0) return cv.v; if (c > 0) lo = mid + 1; else hi = mid; return bs(); });
                }
                function fin() {
                    if (h.t === 10) return null;
                    return lo < h.cells.length ? me.icell(a, h, lo).then(function (cv) { return go(cv.ch, depth + 1); }) : go(h.rp, depth + 1);
                }
                return bs();
            });
        }
        return go(root, 0);
    };
    /* أصغر/أكبر مدخل في فهرس */
    Db.prototype.idxEdge = function (root, last) {
        var me = this;
        function go(n, depth) {
            if (depth > 40) throw E('badpage');
            return me.page(n).then(function (a) {
                var h = hdr(a, n);
                if (h.t === 2) return go(last ? h.rp : u32(a, h.cells[0]), depth + 1);
                if (h.t !== 10) throw E('badpage');
                if (!h.cells.length) return null;
                return me.icell(a, h, last ? h.cells.length - 1 : 0).then(function (cv) { return cv.v; });
            });
        }
        return go(root, 0);
    };

    /* ---------------- مخطط MBTiles ---------------- */
    function splitTop(s) { var out = [], d = 0, cur = ''; for (var i = 0; i < s.length; i++) { var ch = s[i]; if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; }
    function bare(s) { return s.trim().replace(/^["`\[']|["`\]']$/g, '').toLowerCase(); }
    function firstTok(s) { var m = s.trim().match(/^("[^"]+"|`[^`]+`|\[[^\]]+\]|'[^']+'|\S+)/); return m ? bare(m[1]) : ''; }
    function tableCols(sql) {
        var i = sql.indexOf('('), j = sql.lastIndexOf(')'); if (i < 0 || j < i) return [];
        return splitTop(sql.slice(i + 1, j)).map(function (s) { return s.trim(); })
            .filter(function (s) { return s && !/^(primary|unique|check|foreign|constraint)\b/i.test(s); })
            .map(function (s) { return { n: firstTok(s), ipk: /^\S+\s+integer\s+primary\s+key/i.test(s) }; });
    }
    function listCols(s) { return splitTop(s).map(firstTok); }
    function autoIdx(sql) {
        var out = [], i = sql.indexOf('('), j = sql.lastIndexOf(')'); if (i < 0) return out;
        splitTop(sql.slice(i + 1, j)).forEach(function (s) {
            s = s.trim();
            var m = s.match(/^(?:constraint\s+\S+\s+)?(?:primary\s+key|unique)\s*\(([^)]*)\)/i);
            if (m) { out.push(listCols(m[1])); return; }
            if (/\b(primary\s+key|unique)\b/i.test(s) && !/integer\s+primary\s+key/i.test(s)) out.push([firstTok(s)]);
        });
        return out;
    }
    function setupTable(db, name, key) {
        var e = db.schema.filter(function (x) { return x.name === name && x.type === 'table'; })[0];
        if (!e) throw E('notmbtiles');
        if (/without\s+rowid/i.test(e.sql)) throw E('worowid');
        var c = tableCols(e.sql), ix = null, autos = autoIdx(e.sql);
        db.schema.forEach(function (x) {
            if (ix || x.type !== 'index' || x.tbl !== name || !x.root) return;
            var ic;
            if (x.sql) { var i = x.sql.lastIndexOf('('), j = x.sql.lastIndexOf(')'); ic = i >= 0 ? listCols(x.sql.slice(i + 1, j)) : []; }
            else { var m = x.name.match(/^sqlite_autoindex_.+_(\d+)$/); ic = m ? autos[+m[1] - 1] || [] : []; }
            if (key.every(function (k, q) { return ic[q] === k; })) ix = { root: x.root };
        });
        var ci = function (n) { for (var q = 0; q < c.length; q++) if (c[q].n === n) return q; return -1; };
        return { root: e.root, cols: c, ci: ci, ix: ix, key: key, mem: null };
    }
    Db.prototype.memIdx = function (t) {
        if (t.mem) return t.mem;
        var me = this, m = new Map(), ks = t.key.map(function (k) { return t.ci(k); });
        t.mem = me.scan(t.root, function (row) { m.set(ks.map(function (i) { return t.cols[i] && t.cols[i].ipk ? row.id : row.v[i]; }).join('/'), row.id); }, true).then(function () { return m; });
        return t.mem;
    };
    Db.prototype.get = function (t, key) {
        var me = this;
        var idP = t.ix ? me.idxFind(t.ix.root, key).then(function (v) { return v ? v[v.length - 1] : null; })
            : me.memIdx(t).then(function (m) { var r = m.get(key.join('/')); return r == null ? null : r; });
        return idP.then(function (id) {
            if (id == null) return null;
            return me.byRowid(t.root, id).then(function (vals) { if (!vals) return null; t.cols.forEach(function (c, i) { if (c.ipk) vals[i] = id; }); return vals; });
        });
    };
    function setup(db) {
        var S = db.schema, tiles = S.filter(function (x) { return x.name === 'tiles'; })[0];
        if (tiles && tiles.type === 'table') return { kind: 't', tab: setupTable(db, 'tiles', ['zoom_level', 'tile_column', 'tile_row']) };
        var hasMap = S.some(function (x) { return x.name === 'map' && x.type === 'table'; }), hasImg = S.some(function (x) { return x.name === 'images' && x.type === 'table'; });
        if (!hasMap || !hasImg) throw E('notmbtiles');
        return { kind: 'v', map: setupTable(db, 'map', ['zoom_level', 'tile_column', 'tile_row']), img: setupTable(db, 'images', ['tile_id']) };
    }
    function rawTile(f, z, x, ty) {
        var db = f.db, T = f.T;
        if (T.kind === 't') return db.get(T.tab, [z, x, ty]).then(function (v) { return v ? v[T.tab.ci('tile_data')] : null; });
        return db.get(T.map, [z, x, ty]).then(function (v) {
            if (!v) return null;
            return db.get(T.img, [v[T.map.ci('tile_id')]]).then(function (r) { return r ? r[T.img.ci('tile_data')] : null; });
        });
    }
    function sniff(u) {
        if (!u || !u.length) return '';
        if (u[0] === 0x89 && u[1] === 0x50) return 'image/png';
        if (u[0] === 0xFF && u[1] === 0xD8) return 'image/jpeg';
        if (u[0] === 0x52 && u[1] === 0x49 && u[8] === 0x57 && u[9] === 0x45) return 'image/webp';
        if (u[0] === 0x47 && u[1] === 0x49) return 'image/gif';
        if (u[0] === 0x1f && u[1] === 0x8b) return 'gzip';
        return '';
    }
    /* metadata + حدود + مستويات التكبير */
    function readMeta(f) {
        var db = f.db, meta = {};
        var me = db.schema.filter(function (x) { return x.name === 'metadata' && x.type === 'table'; })[0];
        var p = me ? db.scan(me.root).then(function (rows) {
            var c = tableCols(me.sql), ni = 0, vi = 1;
            c.forEach(function (x, i) { if (x.n === 'name') ni = i; if (x.n === 'value') vi = i; });
            rows.forEach(function (r) { var k = r.v[ni], v = r.v[vi]; if (typeof k === 'string' && v != null && typeof v !== 'object') meta[k.toLowerCase()] = String(v); });
        }).catch(function () { }) : Promise.resolve();
        return p.then(function () {
            if (/pbf|mvt/i.test(meta.format || '')) throw E('vector');
            var T = f.T, t = T.kind === 't' ? T.tab : T.map;
            var z0 = parseInt(meta.minzoom, 10), z1 = parseInt(meta.maxzoom, 10);
            var edge;
            if (t.ix) edge = Promise.all([db.idxEdge(t.ix.root, false), db.idxEdge(t.ix.root, true)]).then(function (e) { return e[0] && e[1] ? { a: e[0], b: e[1] } : null; });
            else edge = db.memIdx(t).then(function (m) {
                var lo = null, hi = null;
                m.forEach(function (id, k) { var q = k.split('/').map(Number); if (!lo || cmpKey(q, lo) < 0) lo = q; if (!hi || cmpKey(q, hi) > 0) hi = q; });
                return lo ? { a: lo, b: hi } : null;
            });
            return edge.then(function (e) {
                if (!e) throw E('empty');
                if (!(z0 >= 0)) z0 = e.a[0];
                if (!(z1 >= 0)) z1 = e.b[0];
                /* فحص أول بلاطة: صورة أم متجهي؟ */
                return rawTile(f, e.b[0], e.b[1], e.b[2]).then(function (u) {
                    var ty = sniff(u);
                    if (ty === 'gzip' || (!ty && u && u.length && !/png|jpe?g|webp/i.test(meta.format || ''))) throw E('vector');
                    var b = (meta.bounds || '').split(',').map(Number);
                    var bounds = b.length === 4 && b.every(isFinite) && b[2] > b[0] && b[3] > b[1] ? b : null;
                    f.meta = { title: meta.name || '', format: meta.format || (ty || '').replace('image/', ''), minz: z0, maxz: Math.max(z0, z1), bounds: bounds, type: ty && ty !== 'gzip' ? ty : '' };
                    return f;
                });
            });
        });
    }
    function openBlob(rec) {
        var f = { id: rec.id, name: rec.name, size: rec.size, added: rec.added, db: new Db(rec.blob) };
        return f.db.init().then(function () { f.T = setup(f.db); return readMeta(f); });
    }

    /* ---------------- الواجهة البرمجية ---------------- */
    var files = [], ready = null, ver = 0;
    function load() {
        ready = tx('readonly', function (s) { return s.getAll(); }).then(function (recs) {
            return Promise.all((recs || []).map(function (r) { return openBlob(r).catch(function () { return { id: r.id, name: r.name, size: r.size, added: r.added, bad: true }; }); }));
        }).then(function (fs) { files = fs.sort(function (a, b) { return (b.meta ? b.meta.maxz : 0) - (a.meta ? a.meta.maxz : 0); }); ver++; return files; })
            .catch(function () { files = []; return files; });
        return ready;
    }
    function tb(z, x, y) { var n = Math.pow(2, z); var lng = function (X) { return X / n * 360 - 180; }; var lat = function (Y) { var k = Math.PI - 2 * Math.PI * Y / n; return 180 / Math.PI * Math.atan(0.5 * (Math.exp(k) - Math.exp(-k))); }; return [lng(x), lat(y + 1), lng(x + 1), lat(y)]; }
    function covers(f, z, x, y) {
        if (!f.meta || z < f.meta.minz) return false;
        var b = f.meta.bounds; if (!b) return true;
        var t = tb(z, x, y); return !(t[2] < b[0] || t[0] > b[2] || t[3] < b[1] || t[1] > b[3]);
    }
    /* بيانات بلاطة: من مستوى z نفسه، أو من مستوى أدنى (تكبير البلاطة الأم) إن كان z أعلى من أقصى تكبير بالملف أو ناقصًا */
    function tileData(z, x, y, exact) {
        /* الملفات التي تغطي المنطقة بحسب حدودها المسجّلة أولًا، ثم البقية (بعض البرامج تكتب حدودًا أضيق من البلاطات الفعلية) */
        var ok = files.filter(function (f) { return !f.bad && f.meta && z >= f.meta.minz; });
        var c = ok.filter(function (f) { return covers(f, z, x, y); }).concat(ok.filter(function (f) { return !covers(f, z, x, y); }));
        var i = 0;
        function nextFile() {
            if (i >= c.length) return Promise.resolve(null);
            var f = c[i++], zz = Math.min(z, f.meta.maxz), stop = exact ? zz : Math.max(f.meta.minz, zz - 3);
            function lvl(q) {
                if (q < stop) return nextFile();
                var dz = z - q, px = x >> dz, py = y >> dz;
                if (dz > 0 && exact && z <= f.meta.maxz) return nextFile();
                return rawTile(f, q, px, Math.pow(2, q) - 1 - py).then(function (u) {
                    if (u && u.length) return { u: u, type: f.meta.type || sniff(u) || 'image/png', dz: dz, sx: x - (px << dz), sy: y - (py << dz) };
                    return lvl(q - 1);
                }, function () { return lvl(q - 1); });
            }
            return lvl(zz);
        }
        return nextFile();
    }
    function toImg(blob) {
        if (window.createImageBitmap) return createImageBitmap(blob);
        return new Promise(function (res, rej) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = rej; i.src = URL.createObjectURL(blob); });
    }
    function tileImage(z, x, y) {
        if (!files.length) return Promise.resolve(null);
        return tileData(z, x, y, false).then(function (d) {
            if (!d) return null;
            return toImg(new Blob([d.u], { type: d.type })).then(function (im) {
                if (!d.dz) return im;
                var k = Math.pow(2, d.dz), w = im.width / k, h = im.height / k, sx = d.sx * w, sy = d.sy * h;
                if (window.createImageBitmap) return createImageBitmap(im, sx, sy, w, h, { resizeWidth: im.width, resizeHeight: im.height, resizeQuality: 'high' });
                var cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
                cv.getContext('2d').drawImage(im, sx, sy, w, h, 0, 0, im.width, im.height); return cv;
            });
        }).catch(function () { return null; });
    }
    function has(z, x, y) { return tileData(z, x, y, true).then(function (d) { return !!d; }, function () { return false; }); }
    function maxZoom() { var m = 0; files.forEach(function (f) { if (f.meta) m = Math.max(m, f.meta.maxz); }); return m; }
    function info(f) { return { id: f.id, name: f.name, size: f.size, bad: !!f.bad, title: f.meta && f.meta.title, minz: f.meta && f.meta.minz, maxz: f.meta && f.meta.maxz, bounds: f.meta && f.meta.bounds, format: f.meta && f.meta.format }; }
    function add(file) {
        if (!file) return Promise.reject(E('notsqlite'));
        var id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        var rec = { id: id, name: String(file.name || 'map.mbtiles').slice(0, 120), size: file.size, added: Date.now() };
        /* 1) التحقق من الملف قبل الحفظ */
        return openBlob(Object.assign({ blob: file }, rec)).then(function () {
            /* 2) المساحة */
            var est = navigator.storage && navigator.storage.estimate ? navigator.storage.estimate().catch(function () { return null; }) : Promise.resolve(null);
            return est.then(function (q) { if (q && q.quota && q.quota - (q.usage || 0) < file.size * 1.05) throw E('quota'); });
        }).then(function () {
            try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
            /* 3) الحفظ داخل التطبيق */
            return tx('readwrite', function (s) { return s.put(Object.assign({ blob: file }, rec)); }).catch(function (e) { if (e && /quota/i.test(e.name || e.message || '')) throw E('quota'); throw e; });
        }).then(function () {
            /* 4) الفتح من النسخة المحفوظة (لا من الملف الأصلي) */
            return tx('readonly', function (s) { return s.get(id); });
        }).then(function (r) { return openBlob(r); }).then(function (f) {
            files.push(f); files.sort(function (a, b) { return (b.meta ? b.meta.maxz : 0) - (a.meta ? a.meta.maxz : 0); }); ver++;
            return info(f);
        });
    }
    function remove(id) {
        return tx('readwrite', function (s) { return s.delete(id); }).then(function () { files = files.filter(function (f) { return f.id !== id; }); ver++; });
    }
    function mb(n) { return n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' جيجا' : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' ميجا'; }

    /* ---------------- قسم «خرائط بدون إنترنت» داخل نافذة الطبقة ---------------- */
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function listHTML() {
        if (!files.length) return '<p class="hint">لا توجد ملفات خرائط بعد.</p>';
        return files.map(function (f) {
            var i = info(f);
            return '<div class="om-row' + (i.bad ? ' bad' : '') + '"><div class="om-t"><b>🗺 ' + esc(i.title || i.name) + '</b><span>' + mb(i.size)
                + (i.bad ? ' · ⚠ تعذّرت قراءته' : ' · تكبير ' + i.minz + '–' + i.maxz + (i.format ? ' · ' + esc(i.format) : '')) + '</span></div>'
                + '<div class="om-b">' + (i.bounds ? '<button type="button" class="btn btn-ghost" data-om="fit" data-id="' + i.id + '">📍 عرض</button>' : '')
                + '<button type="button" class="btn btn-ghost" data-om="del" data-id="' + i.id + '">🗑 حذف</button></div></div>';
        }).join('');
    }
    function section() {
        return '<div class="lx-sec om-box" id="omBox" style="margin-top:10px"><b>🗂 خرائط بدون إنترنت (ملفات)</b>'
            + '<p class="hint">حمّل ملف خريطة لمنطقتك مرة واحدة (MBTiles بصور png/jpg)، فيُحفظ على الهاتف وتعمل الخريطة كلها بدون إنترنت — حتى لو كانت الطبقة المختارة MapTiler: أي مكان غير محفوظ منها يُعرض من الملف.</p>'
            + '<div id="omList">' + listHTML() + '</div>'
            + '<input type="file" id="omFile" hidden>'
            + '<div class="row"><button type="button" class="btn btn-primary" id="omAdd">➕ تحميل ملف خريطة</button></div>'
            + '<p class="hint" id="omSt" role="status"></p>'
            + '<details class="om-how"><summary>من أين أحصل على الملف؟</summary><p class="hint">على الكمبيوتر: برنامج QGIS (أداة «Generate XYZ tiles (MBTiles)») أو Mobile Atlas Creator (صيغة «MBTiles SQLite»)، أو اشترِ ملفًا من مزوّد يسمح بالاستخدام دون اتصال. انقل الملف للهاتف ثم اضغط «تحميل ملف خريطة». احترم شروط مصدر الصور الذي تستخدمه.</p></details>'
            + '</div>';
    }
    function bind(b, hooks) {
        var box = b.querySelector('#omBox'); if (!box) return;
        var inp = box.querySelector('#omFile'), st = box.querySelector('#omSt'), busy = false;
        function paint() { var l = box.querySelector('#omList'); if (l) l.innerHTML = listHTML(); }
        box.querySelector('#omAdd').addEventListener('click', function () { if (!busy) { inp.value = ''; inp.click(); } });
        inp.addEventListener('change', function () {
            var f = inp.files && inp.files[0]; if (!f) return;
            busy = true; st.textContent = '⏳ جارٍ فحص الملف وحفظه على الهاتف (' + mb(f.size) + ')… لا تغلق التطبيق.';
            add(f).then(function (i) {
                busy = false; paint();
                st.textContent = '✓ حُفظت الخريطة «' + (i.title || i.name) + '» — تكبير ' + i.minz + '–' + i.maxz + '. تعمل الآن بدون إنترنت.';
                if (hooks && hooks.added) hooks.added(i);
            }, function (e) { busy = false; st.textContent = '⚠ ' + msg(e); });
        });
        box.addEventListener('click', function (e) {
            var k = e.target.closest('[data-om]'); if (!k) return;
            var id = k.getAttribute('data-id'), f = files.filter(function (x) { return x.id === id; })[0]; if (!f) return;
            if (k.getAttribute('data-om') === 'fit') { if (hooks && hooks.fit && f.meta && f.meta.bounds) hooks.fit(f.meta.bounds); return; }
            var go = function () { remove(id).then(function () { paint(); st.textContent = 'حُذف الملف من الهاتف.'; if (hooks && hooks.changed) hooks.changed(); }); };
            if (window.showConfirm) window.showConfirm('حذف ملف الخريطة', 'حذف «' + (info(f).title || f.name) + '» من الهاتف؟ لن تعمل هذه المنطقة بدون إنترنت بعدها.', go); else if (confirm('حذف ملف الخريطة؟')) go();
        });
    }

    load();
    window.GBS_OFFMAP = {
        ready: function () { return ready; }, reload: load, list: function () { return files.map(info); }, count: function () { return files.filter(function (f) { return !f.bad; }).length; },
        tileImage: tileImage, has: has, maxZoom: maxZoom, add: add, remove: remove, section: section, bind: bind, ver: function () { return ver; }, msg: msg
    };
})();
