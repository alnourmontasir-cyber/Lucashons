/* GBS المنتصر — «نبذة عني» + نافذة التواصل اليومية.
   لا يُرسل شيء إلى أي خادم: الرسائل تُفتح جاهزة في واتساب أو فيسبوك ويضغط المستخدم «إرسال» بنفسه.
   الموقع لا يُرفق إلا إذا اختار المستخدم ذلك صراحةً. */
(function () {
    'use strict';
    /* ====== بيانات التواصل — ضع الرقم هنا بالصيغة الدولية (مثال: '+249912345678'). إن بقي فارغًا يُخفى سطر الهاتف وتذهب الرسائل إلى فيسبوك ====== */
    var OWNER = {
        phone: '+249 917 246 479',
        fb: 'https://www.facebook.com/montasiralnuor'
    };
    var DAY = 24 * 3600 * 1000, KEY = 'gbs.hello.at';
    function $(id) { return document.getElementById(id); }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
    function digits() { return OWNER.phone.replace(/[^\d]/g, ''); }
    function hasPhone() { return digits().length >= 8; }
    function toast2(m) { if (window.toast) window.toast(m); }

    function contactHTML() {
        return '<div class="ab-links">'
            + (hasPhone() ? '<a class="ab-link" href="tel:' + esc(OWNER.phone.replace(/\s+/g, '')) + '"><i>📞</i><span>اتصال</span><b dir="ltr">' + esc(OWNER.phone) + '</b></a>'
                + '<a class="ab-link ab-wa" href="https://wa.me/' + digits() + '" target="_blank" rel="noopener"><i>💬</i><span>واتساب</span><b dir="ltr">' + esc(OWNER.phone) + '</b></a>' : '')
            + '<a class="ab-link ab-fb" href="' + esc(OWNER.fb) + '" target="_blank" rel="noopener"><i>f</i><span>فيسبوك</span><b dir="ltr">montasiralnuor</b></a>'
            + '</div>';
    }

    /* ====================== صفحة «نبذة عني» ====================== */
    var ab = null;
    function openAbout() {
        if (ab) return;
        ab = document.createElement('div');
        ab.id = 'lxAbout'; ab.className = 'ab-page'; ab.setAttribute('role', 'dialog'); ab.setAttribute('aria-label', 'نبذة عني');
        ab.innerHTML = '<div class="ab-in">'
            + '<div class="ab-top"><button type="button" class="ab-x" data-ab="close" aria-label="رجوع">→</button><span class="ab-grip"></span><span class="ab-hint">اسحب للرجوع</span></div>'
            + '<div class="ab-hero"><div class="ab-mono">م</div><h2>منتصر النور حسين</h2><p class="ab-en" dir="ltr">MONTAZER ALNOOR HUSSEIN</p>'
            + '<p class="ab-role">مبتكر تطبيقات · مطوّر أنظمة رقمية</p><p class="ab-loc">📍 أم القرى – ولاية الجزيرة – السودان</p></div>'
            + '<div class="ab-card"><p>لا أتبع الأفكار الجاهزة ولا أكتفي بما هو موجود؛ <b>أفكّر، أخطّط، وأصنع ما لم يكن موجودًا.</b></p>'
            + '<p>التكنولوجيا عندي ليست أدوات نستخدمها، بل عوالم نصنعها. أبني منظومة تطبيقات تحمل بصمتي، وأبرزها <b class="ab-g">GBS المنتصر</b>: ملاحة صحراوية احترافية تعمل دون إنترنت.</p></div>'
            + '<div class="ab-card"><h3>التعليم</h3><ul class="ab-edu"><li>🎓 كلية هندسة الطيران – الخرطوم</li><li>مدرسة أم القرى الثانوية بنين</li><li>مدرسة عمر بن الخطاب النموذجية</li></ul></div>'
            + '<blockquote class="ab-q">«أعمل في صمت، أبتكر في الخفاء، وأترك النتائج تتحدث.»</blockquote>'
            + contactHTML()
            + '<button type="button" class="ab-msg" data-ab="msg">✉️ راسلني: طلب مساعدة أو اقتراح</button>'
            + '</div>';
        document.body.appendChild(ab);
        document.documentElement.classList.add('ab-lock');
        requestAnimationFrame(function () { if (ab) ab.classList.add('in'); });
        ab.addEventListener('click', function (e) {
            var b = e.target.closest('[data-ab]'); if (!b) return;
            var k = b.getAttribute('data-ab');
            if (k === 'close') closeAbout();
            else if (k === 'msg') { closeAbout(true); openHello(true); }
        });
        swipe(ab, closeAbout);
    }
    function closeAbout(now) {
        if (!ab) return;
        var el = ab; ab = null;
        document.documentElement.classList.remove('ab-lock');
        if (now === true) { el.remove(); return; }
        el.classList.remove('in'); el.classList.add('out');
        setTimeout(function () { el.remove(); }, 220);
    }
    /* السحب للرجوع: يمينًا أو يسارًا من أي مكان، أو للأسفل حين تكون الصفحة في أعلاها */
    function swipe(el, done) {
        var s = null;
        el.addEventListener('touchstart', function (e) {
            if (e.touches.length !== 1 || e.target.closest('a,button,textarea,input')) { s = null; return; }
            s = { x: e.touches[0].clientX, y: e.touches[0].clientY, top: el.scrollTop <= 0, ax: null };
        }, { passive: true });
        el.addEventListener('touchmove', function (e) {
            if (!s) return;
            var dx = e.touches[0].clientX - s.x, dy = e.touches[0].clientY - s.y;
            if (s.ax == null && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) s.ax = Math.abs(dx) > Math.abs(dy) ? 'x' : (dy > 0 && s.top ? 'y' : 'no');
            if (s.ax === 'x') { el.style.transform = 'translateX(' + dx + 'px)'; el.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / 500)); }
            else if (s.ax === 'y') { el.style.transform = 'translateY(' + Math.max(0, dy) + 'px)'; el.style.opacity = String(Math.max(0.35, 1 - dy / 600)); }
            s.dx = dx; s.dy = dy;
        }, { passive: true });
        el.addEventListener('touchend', function () {
            if (!s) return;
            var go = (s.ax === 'x' && Math.abs(s.dx) > 80) || (s.ax === 'y' && s.dy > 110);
            el.style.transition = 'transform .2s, opacity .2s';
            if (go) { el.style.transform = s.ax === 'x' ? 'translateX(' + (s.dx > 0 ? 110 : -110) + '%)' : 'translateY(100%)'; el.style.opacity = '0'; setTimeout(function () { done(true); }, 200); }
            else { el.style.transform = ''; el.style.opacity = ''; setTimeout(function () { el.style.transition = ''; }, 220); }
            s = null;
        });
    }

    /* ====================== نافذة التواصل (مرة كل 24 ساعة) ====================== */
    var hl = null, KINDS = ['طلب مساعدة', 'اقتراح ميزة', 'مشكلة في التطبيق', 'شكر وتعليق'];
    function openHello(manual) {
        if (hl) return;
        hl = document.createElement('div');
        hl.id = 'lxHello'; hl.className = 'ab-hello'; hl.setAttribute('role', 'dialog'); hl.setAttribute('aria-label', 'تواصل معنا');
        hl.innerHTML = '<div class="ab-hbox">'
            + '<button type="button" class="ab-hx" data-h="close" aria-label="إغلاق">✕</button>'
            + '<div class="ab-hh"><b>GBS <span>المنتصر</span></b><small>من تطوير منتصر النور حسين</small></div>'
            + '<p class="ab-hp">هل تحتاج مساعدة، أو عندك فكرة تجعل التطبيق أقوى؟ اكتب لي مباشرة.</p>'
            + contactHTML()
            + '<div class="ab-kinds">' + KINDS.map(function (k, i) { return '<button type="button" data-k="' + i + '"' + (i ? '' : ' class="on"') + '>' + k + '</button>'; }).join('') + '</div>'
            + '<textarea id="abMsg" maxlength="600" rows="3" placeholder="اكتب رسالتك هنا…"></textarea>'
            + '<label class="ab-loc2"><input type="checkbox" id="abLoc"> إرفاق موقعي الحالي (مفيد عند طلب المساعدة)</label>'
            + '<button type="button" class="ab-send" data-h="send">' + (hasPhone() ? '💬 إرسال عبر واتساب' : '✉️ إرسال عبر فيسبوك') + '</button>'
            + '<p class="ab-note">' + (hasPhone() ? 'تُفتح الرسالة جاهزة في واتساب وتضغط «إرسال» بنفسك.' : 'تُنسخ رسالتك ويُفتح الحساب في فيسبوك لتلصقها وترسلها.') + ' لا يُرسل التطبيق أي بيانات بنفسه.</p>'
            + '<div class="ab-hf"><button type="button" data-h="about">نبذة عني</button><button type="button" data-h="close">لاحقًا</button></div>'
            + '</div>';
        document.body.appendChild(hl);
        requestAnimationFrame(function () { if (hl) hl.classList.add('in'); });
        var kind = 0;
        hl.addEventListener('click', function (e) {
            if (e.target === hl) { closeHello(); return; }
            var kb = e.target.closest('[data-k]');
            if (kb) { kind = +kb.getAttribute('data-k'); [].forEach.call(hl.querySelectorAll('[data-k]'), function (x) { x.classList.toggle('on', x === kb); }); return; }
            var b = e.target.closest('[data-h]'); if (!b) return;
            var k = b.getAttribute('data-h');
            if (k === 'close') closeHello();
            else if (k === 'about') { closeHello(); openAbout(); }
            else if (k === 'send') send(kind);
        });
        if (!manual) mark();
    }
    function send(kind) {
        var msg = ($('abMsg').value || '').trim();
        if (!msg) { toast2('اكتب رسالتك أولًا'); $('abMsg').focus(); return; }
        var txt = '[' + KINDS[kind] + ' — GBS المنتصر]\n' + msg;
        if ($('abLoc').checked) {
            var A = window.GBS_API, L = A && A.live(), f = L && L.fix;
            if (f) txt += '\nموقعي: ' + f.lat.toFixed(6) + ',' + f.lng.toFixed(6) + ' (±' + Math.round(f.acc) + 'م) https://maps.google.com/?q=' + f.lat.toFixed(6) + ',' + f.lng.toFixed(6);
            else txt += '\n(الموقع غير متاح الآن)';
        }
        if (hasPhone()) { openExt('https://wa.me/' + digits() + '?text=' + encodeURIComponent(txt)); closeHello(); return; }
        var go = function () { openExt(OWNER.fb); closeHello(); };
        try { navigator.clipboard.writeText(txt).then(function () { toast2('نُسخت رسالتك — الصقها في فيسبوك'); go(); }, go); } catch (e) { go(); }
    }
    function openExt(url) {
        /* في تطبيق أندرويد يفتح النظام الرابط في تطبيقه (واتساب/فيسبوك) مباشرة */
        var a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
    }
    function closeHello() {
        if (!hl) return;
        var el = hl; hl = null; el.classList.remove('in');
        setTimeout(function () { el.remove(); }, 200);
    }
    function mark() { try { localStorage.setItem(KEY, String(Date.now())); } catch (e) { } }
    function due() { var t = 0; try { t = +localStorage.getItem(KEY) || 0; } catch (e) { } return !t || Date.now() - t >= DAY || t > Date.now() + DAY; }
    /* أول دخول في كل 24 ساعة: بعد اكتمال التشغيل، ودون مزاحمة نافذة أخرى أو وضع الصحراء أو شاشة الطوارئ */
    function tryShow(n) {
        if (!due()) return;
        var busy = !$('gpsBody') || $('boot') || $('lxDesert') || $('lxSos') || ab
            || ($('sheetBackdrop') && $('sheetBackdrop').classList.contains('active')) || ($('confirmBackdrop') && $('confirmBackdrop').classList.contains('active'));
        if (busy) { if (n < 40) setTimeout(function () { tryShow(n + 1); }, 1500); return; }
        openHello(false);
    }
    window.addEventListener('load', function () { setTimeout(function () { tryShow(0); }, 1800); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') setTimeout(function () { tryShow(0); }, 800); });

    /* زر «نبذة عني» في الشريط العلوي بجانب «GBS المنتصر» */
    function addTab() {
        var h = $('funToolTitle'); if (!h || $('btnAbout')) return;
        var b = document.createElement('button');
        b.type = 'button'; b.id = 'btnAbout'; b.className = 'ab-tab'; b.textContent = 'نبذة عني';
        b.addEventListener('click', openAbout);
        h.parentNode.insertBefore(b, h.nextSibling);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addTab); else addTab();

    window.GBS_ABOUT = { openAbout: openAbout, closeAbout: closeAbout, openHello: openHello, closeHello: closeHello, aboutOpen: function () { return !!ab; }, helloOpen: function () { return !!hl; }, owner: OWNER };
})();
