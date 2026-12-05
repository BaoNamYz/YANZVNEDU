// ==UserScript==
// @name         YANZVNEDU VIP v1.0.8 - vnEdu LMS Auto-Solver & Video Skip
// @namespace    https://yanzbnshop.onrender.com/
// @version      1.0.8
// @description  Hỗ trợ học tập & giải bài toàn diện trên *.lms.vnedu.vn (SCORM Storyline Tier 0 100%, COC Exam 9 dạng, Bỏ qua Video/Audio/Slide/PDF, Multi-AI Vision 2-Pass, Bản quyền Ed25519 + HWID)
// @author       YanzBn Shop (BaoNamYz)
// @match        *://*.lms.vnedu.vn/*
// @match        *://*.vnedu.vn/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @connect      yanzbnshop.onrender.com
// @connect      lms.vnedu.vn
// @connect      edu-lms.lms.vnedu.vn
// @connect      generativelanguage.googleapis.com
// @connect      api.groq.com
// @connect      openrouter.ai
// @connect      api.deepseek.com
// @connect      api.cerebras.ai
// @connect      integrate.api.nvidia.com
// @connect      *
// @noframes     false
// ==/UserScript==

/* YANZVNEDU VIP v1.0.8 - VNPT vnEdu LMS Auto-Solver & Video Skip (YanzBn Shop Ed25519 + HWID) */
(function() {
    const _w = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const _sym = Symbol.for('yanz.vnedu.core');
    if (_w[_sym]) {
        try {
            const lic = document.getElementById('yanzvnedu-license-modal');
            if (lic) { lic.style.display = ''; return; }
            const m = document.getElementById('yanzvnedu-menu');
            if (m) m.classList.add('open');
        } catch (e) {}
        return;
    }
    _w[_sym] = 1;
    const __yanz_vnedu_scope = (typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || ''))
        ? (typeof window !== 'undefined' ? window : globalThis) : {};
/* --- utils/utils.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    /* Authorized host enforcement on live web origins (allows file:// local E2E harness) */
    const isLiveOrigin = (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || ''));
    if (isLiveOrigin && !/(^|\.)(vnedu\.vn|lms\.vnedu\.vn)$/i.test(location.hostname || '')) {
        return;
    }

    const isTopFrame = (function () {
        try { return win.self === win.top; } catch (e) { return false; }
    })();
    const isScormHost = (typeof location !== 'undefined') && (
        /(^|\.)edu-lms\.lms\.vnedu\.vn$/i.test(location.hostname || '') ||
        /\/(scorm-player|objectstorage.*\/scorm|lessonScormPlayer)\//i.test(location.pathname || '')
    );

    const nativeFetch = typeof win.fetch === 'function' ? win.fetch.bind(win) : null;
    const nativeSetInterval = win.setInterval.bind(win);
    const nativeClearInterval = win.clearInterval.bind(win);
    const nativeSetTimeout = win.setTimeout.bind(win);
    const nativeClearTimeout = win.clearTimeout.bind(win);

    class EventEmitter {
        constructor() { this._events = {}; }
        on(e, fn) { (this._events[e] = this._events[e] || []).push(fn); return () => this.off(e, fn); }
        off(e, fn) { if (!this._events[e]) return; this._events[e] = this._events[e].filter(f => f !== fn); }
        emit(e, ...args) { (this._events[e] || []).forEach(fn => { try { fn(...args); } catch (err) {} }); }
    }

    const events = new EventEmitter();

    function onBodyReady(fn) {
        if (document.body) { fn(); return; }
        const obs = new MutationObserver(() => {
            if (document.body) { obs.disconnect(); fn(); }
        });
        obs.observe(document.documentElement || document, { childList: true, subtree: true });
    }

    let lastToastMsg = '';
    let lastToastTime = 0;

    function toast(msg, duration = 2400) {
        if (!isTopFrame) {
            try { win.top.postMessage({ type: 'VNEDU_TOAST', msg: String(msg || ''), duration }, '*'); } catch (e) {}
            return;
        }
        const now = Date.now();
        if (msg === lastToastMsg && (now - lastToastTime) < 1800) return;
        lastToastMsg = msg;
        lastToastTime = now;

        onBodyReady(() => {
            let box = document.getElementById('yanzvnedu-toast-box');
            if (!box) {
                box = document.createElement('div');
                box.id = 'yanzvnedu-toast-box';
                box.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:2147483647;display:flex;flex-direction:column;gap:8px;pointer-events:none;max-width:360px;';
                document.body.appendChild(box);
            }
            const el = document.createElement('div');
            el.style.cssText = 'background:rgba(15,23,42,0.95);backdrop-filter:blur(10px);border:1px solid #38bdf8;color:#f8fafc;padding:9px 14px;border-radius:10px;font-size:12.5px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-weight:600;box-shadow:0 6px 20px rgba(0,0,0,0.45);transition:opacity 0.25s ease;line-height:1.35;';
            el.innerText = String(msg || '');
            box.appendChild(el);
            nativeSetTimeout(() => {
                el.style.opacity = '0';
                nativeSetTimeout(() => el.remove(), 260);
            }, duration);
        });
    }

    function delay(ms) {
        return new Promise(r => nativeSetTimeout(r, ms));
    }

    function escHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function bytesToBase64(bytes) {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 8192) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        }
        return btoa(bin);
    }

    function buildWhisperFormData(multipartAudioBase64, whisperModel, language = 'en') {
        const binStr = atob(multipartAudioBase64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        const fd = new FormData();
        fd.append('file', new Blob([bytes], { type: 'audio/mpeg' }), 'question.mp3');
        fd.append('model', whisperModel || 'whisper-large-v3');
        if (language) fd.append('language', language);
        return fd;
    }

    /* ================= CSP-FREE EXTERNAL NETWORK PROXY (MV3 Bridge -> GM_xhr -> fetch) ================= */
    let bridgeSeq = 0;
    const bridgePending = new Map();

    if (typeof win.addEventListener === 'function') {
        win.addEventListener('message', (ev) => {
            if (ev.source !== win || !ev.data) return;
            if (ev.data.type === 'VNEDU_BRIDGE_FETCH_RES') {
                const entry = bridgePending.get(ev.data.id);
                if (entry) {
                    bridgePending.delete(ev.data.id);
                    nativeClearTimeout(entry.timer);
                    entry.resolve(ev.data.payload);
                }
            } else if (ev.data.type === 'VNEDU_BRIDGE_STORAGE_RES') {
                const entry = bridgePending.get(ev.data.id);
                if (entry) {
                    bridgePending.delete(ev.data.id);
                    nativeClearTimeout(entry.timer);
                    entry.resolve(ev.data.value);
                }
            }
        });
    }

    function hasExtensionBridge() {
        try { return document.documentElement?.dataset?.vneduBridge === '1'; } catch (e) { return false; }
    }

    async function requestExternal(url, opts = {}) {
        const method = opts.method || 'GET';
        const headers = opts.headers || {};
        const body = opts.body;
        const responseType = opts.responseType || 'text';
        const timeoutMs = opts.timeoutMs || 26000;
        const multipartAudioBase64 = opts.multipartAudioBase64 || '';
        const whisperModel = opts.whisperModel || 'whisper-large-v3';
        const whisperLang = opts.whisperLang || 'en';

        // 1. Chrome MV3 ISOLATED bridge (zero CSP/CORS blocks)
        if (hasExtensionBridge()) {
            const id = `vnedu_req_${++bridgeSeq}_${Date.now()}`;
            const res = await new Promise((resolve) => {
                const timer = nativeSetTimeout(() => {
                    bridgePending.delete(id);
                    resolve({ ok: false, status: 0, error: 'Bridge timeout' });
                }, timeoutMs + 2000);
                bridgePending.set(id, { resolve, timer });
                win.postMessage({
                    type: 'VNEDU_BRIDGE_FETCH_REQ',
                    id,
                    payload: { url, method, headers, body, responseType, multipartAudioBase64, whisperModel, whisperLang }
                }, '*');
            });
            if (res && (res.ok || res.status > 0)) return res;
        }

        // 2. Tampermonkey / Violentmonkey GM_xmlhttpRequest
        const gmXhr = typeof GM_xmlhttpRequest === 'function'
            ? GM_xmlhttpRequest
            : (typeof win.GM_xmlhttpRequest === 'function' ? win.GM_xmlhttpRequest : null);
        if (gmXhr) {
            return await new Promise((resolve) => {
                try {
                    const gmHeaders = { ...headers };
                    let gmData = body;
                    if (multipartAudioBase64) {
                        gmData = buildWhisperFormData(multipartAudioBase64, whisperModel, whisperLang);
                        delete gmHeaders['Content-Type'];
                    }
                    gmXhr({
                        method: multipartAudioBase64 ? 'POST' : method,
                        url,
                        headers: gmHeaders,
                        data: gmData,
                        responseType: responseType === 'base64' ? 'arraybuffer' : 'text',
                        timeout: timeoutMs,
                        onload: (r) => {
                            const status = Number(r.status || 0);
                            const ok = status >= 200 && status < 300;
                            const ctMatch = /content-type:\s*([^\r\n]+)/i.exec(r.responseHeaders || '');
                            const contentType = ctMatch ? ctMatch[1].trim() : '';
                            if (responseType === 'base64' && r.response instanceof ArrayBuffer) {
                                resolve({ ok, status, text: '', base64: bytesToBase64(new Uint8Array(r.response)), contentType });
                            } else {
                                resolve({ ok, status, text: r.responseText || '', base64: '', contentType });
                            }
                        },
                        onerror: (e) => resolve({ ok: false, status: 0, error: e?.error || 'GM_xhr network error' }),
                        ontimeout: () => resolve({ ok: false, status: 0, error: 'GM_xhr timeout' })
                    });
                } catch (e) {
                    resolve({ ok: false, status: 0, error: e?.message || String(e) });
                }
            });
        }

        // 3. Direct fetch fallback (same-origin / file:// harness / CORS-open APIs)
        try {
            const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = ctrl ? nativeSetTimeout(() => ctrl.abort(), timeoutMs) : null;
            const fetchHeaders = { ...headers };
            const init = {
                method: multipartAudioBase64 ? 'POST' : method,
                headers: fetchHeaders,
                credentials: opts.credentials || 'omit'
            };
            if (ctrl) init.signal = ctrl.signal;
            if (multipartAudioBase64) {
                init.body = buildWhisperFormData(multipartAudioBase64, whisperModel, whisperLang);
                delete fetchHeaders['Content-Type'];
            } else if (body !== undefined && method.toUpperCase() !== 'GET' && method.toUpperCase() !== 'HEAD') {
                init.body = body;
            }
            const fetchFn = (!isLiveOrigin && typeof win.fetch === 'function')
                ? win.fetch.bind(win)
                : (nativeFetch || win.fetch.bind(win));
            const resp = await fetchFn(url, init);
            if (timer) nativeClearTimeout(timer);
            const contentType = resp.headers?.get?.('content-type') || '';
            if (responseType === 'base64') {
                const buf = await resp.arrayBuffer();
                return { ok: resp.ok, status: resp.status, text: '', base64: bytesToBase64(new Uint8Array(buf)), contentType };
            }
            const text = await resp.text();
            return { ok: resp.ok, status: resp.status, text, base64: '', contentType };
        } catch (err) {
            return { ok: false, status: 0, error: err?.message || String(err) };
        }
    }

    /* ================= CROSS-ORIGIN STORAGE SYNC (LMS <-> SCORM IFRAME) ================= */
    const CONFIG_STORAGE_KEY = 'YANZVNEDU_CONFIG_V1';

    async function storageGet(key) {
        if (hasExtensionBridge()) {
            const id = `vnedu_sg_${++bridgeSeq}_${Date.now()}`;
            const val = await new Promise((resolve) => {
                const timer = nativeSetTimeout(() => { bridgePending.delete(id); resolve(''); }, 1200);
                bridgePending.set(id, { resolve, timer });
                win.postMessage({ type: 'VNEDU_BRIDGE_STORAGE_GET', id, key }, '*');
            });
            if (val !== undefined && val !== '') return val;
        }
        try {
            if (typeof GM_getValue === 'function') {
                const g = GM_getValue(key, '');
                if (g) return g;
            }
        } catch (e) {}
        try { return localStorage.getItem(key) || ''; } catch (e) { return ''; }
    }

    function storageSet(key, value) {
        const str = value === undefined || value === null ? '' : String(value);
        try {
            if (str) localStorage.setItem(key, str);
            else localStorage.removeItem(key);
        } catch (e) {}
        try {
            if (typeof GM_setValue === 'function') GM_setValue(key, str);
        } catch (e) {}
        if (hasExtensionBridge()) {
            try { win.postMessage({ type: 'VNEDU_BRIDGE_STORAGE_SET', key, value: str }, '*'); } catch (e) {}
        }
    }

    /* ================= SAME-ORIGIN AUTHENTICATED VNEDU API HELPER (PHP multipart/form-data + raw JWT) ================= */
    function readVneduAuth() {
        let jwt = '';
        let userId = vneduState.state.userId || '';
        try {
            for (const store of [localStorage, sessionStorage]) {
                const rawAuthen = store.getItem('authen');
                if (rawAuthen && rawAuthen.startsWith('{')) {
                    try {
                        const j = JSON.parse(rawAuthen);
                        if (!jwt && j?.jwtToken) jwt = String(j.jwtToken);
                        if (!userId && (j?.user?.id || j?.userId || j?.id)) {
                            userId = String(j.user?.id || j.userId || j.id);
                        }
                    } catch (e) {}
                }
                if (jwt && userId) break;
                for (let i = 0; i < store.length; i++) {
                    const k = store.key(i);
                    const v = store.getItem(k) || '';
                    if (!jwt && v.startsWith('{') && v.includes('jwtToken')) {
                        try {
                            const j = JSON.parse(v);
                            if (j?.jwtToken) jwt = String(j.jwtToken);
                            if (!userId && (j?.user?.id || j?.userId)) userId = String(j.user?.id || j.userId);
                        } catch (e) {}
                    }
                    if (!jwt && /^(token|jwt|access_token|auth)$/i.test(k) && v.length > 20) {
                        jwt = v.replace(/^"|"$/g, '');
                    }
                }
            }
        } catch (e) {}
        if (!jwt && vneduState.state.jwtToken) jwt = vneduState.state.jwtToken;
        // Fallback: grab _t token from SCORM player iframe query string
        if (!jwt) {
            try {
                const fr = document.querySelector('iframe[src*="_t="]');
                if (fr?.src) {
                    const t = new URL(fr.src, location.href).searchParams.get('_t');
                    if (t) jwt = t;
                }
            } catch (e) {}
        }
        // Decode JWT payload (handles vnEdu "<64-hex>;<header>.<payload>.<sig>" format) to recover userId if still missing
        if (jwt && !userId) {
            try {
                const seg = jwt.includes(';') ? jwt.split(';').pop() : jwt;
                const parts = seg.split('.');
                if (parts.length >= 2) {
                    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
                    const p = JSON.parse(atob(b64));
                    const uid = p?.user_id || p?.userId || p?.id || p?.sub || p?.data?.id;
                    if (uid) userId = String(uid);
                }
            } catch (e) {}
        }
        if (jwt && !vneduState.state.jwtToken) vneduState.state.jwtToken = jwt;
        if (userId && !vneduState.state.userId) vneduState.state.userId = userId;
        return { jwt: jwt.replace(/^Bearer\s+/i, '').trim(), userId };
    }

    function readVneduJwt() {
        return readVneduAuth().jwt;
    }

    function readVneduUserId() {
        return readVneduAuth().userId;
    }

    function appendToFormData(fd, prefix, val) {
        if (val === undefined || val === null) return;
        if (Array.isArray(val)) {
            val.forEach((item, idx) => appendToFormData(fd, `${prefix}[${idx}]`, item));
        } else if (typeof val === 'object' && !(val instanceof Blob) && !(val instanceof File)) {
            for (const [k, v] of Object.entries(val)) {
                appendToFormData(fd, prefix ? `${prefix}[${k}]` : k, v);
            }
        } else {
            fd.append(prefix, String(val));
        }
    }

    function objectToFormData(obj) {
        const fd = new FormData();
        if (obj && typeof obj === 'object') {
            for (const [k, v] of Object.entries(obj)) {
                appendToFormData(fd, k, v);
            }
        }
        return fd;
    }

    async function callVneduApi(path, data = {}, method = 'POST', _retried = false) {
        const url = /^https?:\/\//i.test(path) ? path : `${location.origin}${path.startsWith('/') ? path : '/' + path}`;
        const upperMethod = String(method || 'POST').toUpperCase();
        const headers = { 'X-Requested-With': 'XMLHttpRequest' };
        // vnEdu LMS Axios sends raw jwtToken in Authorization (NO "Bearer " prefix!) + multipart/form-data FormData body
        const jwt = readVneduJwt();
        if (jwt) headers['Authorization'] = jwt;
        try {
            const fetchFn = (!isLiveOrigin && typeof win.fetch === 'function')
                ? win.fetch.bind(win)
                : (nativeFetch || win.fetch.bind(win));
            const body = (upperMethod === 'GET' || upperMethod === 'HEAD')
                ? undefined
                : (data instanceof FormData ? data : objectToFormData(data));
            const resp = await fetchFn(url, {
                method: upperMethod,
                headers,
                credentials: 'include',
                body
            });
            const txt = await resp.text();
            let parsed = null;
            try { parsed = JSON.parse(txt); } catch (e) {}
            // Auto-refresh expired JWT token once (mirrors vnEdu Axios response interceptor)
            if (!_retried && parsed && parsed.success === false && parsed.type === 'require_login' && jwt && !url.includes('refreshToken')) {
                const ref = await callVneduApi('/service/security/refreshToken', {}, 'POST', true);
                const newTok = ref?.data?.data?.jwtToken || ref?.data?.jwtToken;
                if (newTok) {
                    vneduState.state.jwtToken = String(newTok);
                    return await callVneduApi(path, data, method, true);
                }
            }
            return { ok: resp.ok, status: resp.status, data: parsed, raw: txt };
        } catch (err) {
            return { ok: false, status: 0, data: null, error: err?.message || String(err) };
        }
    }

    /* ================= LOGGING & STATE ================= */
    const logs = [];
    function appendLog(msg) {
        const ts = new Date().toLocaleTimeString('vi-VN', { hour12: false });
        const line = `[${ts}] ${String(msg || '')}`;
        logs.push(line);
        if (logs.length > 160) logs.shift();
        events.emit('logAdded', line);
        if (!isTopFrame) {
            try { win.top.postMessage({ type: 'VNEDU_LOG', line }, '*'); } catch (e) {}
        }
    }

    function loadSavedConfig() {
        try {
            const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
            if (raw) return JSON.parse(raw);
        } catch (e) {}
        return null;
    }

    const savedCfg = loadSavedConfig() || {};

    const vneduState = {
        version: '1.0.8',
        isLiveOrigin,
        isTopFrame,
        isScormHost,
        events,
        toast,
        delay,
        escHtml,
        onBodyReady,
        appendLog,
        getLogs: () => logs.slice(),
        clearLogs: () => { logs.length = 0; events.emit('logsCleared'); },
        timers: {
            setInterval: nativeSetInterval,
            clearInterval: nativeClearInterval,
            setTimeout: nativeSetTimeout,
            clearTimeout: nativeClearTimeout
        },
        net: {
            hasExtensionBridge,
            requestExternal,
            nativeFetch,
            callVneduApi,
            objectToFormData,
            readVneduAuth,
            readVneduJwt,
            readVneduUserId,
            storageGet,
            storageSet
        },
        state: {
            licensed: !isLiveOrigin,
            isSolving: false,
            lastEngine: isScormHost ? 'SCORM Storyline' : 'Đang quét...',
            jwtToken: '',
            userId: '',
            courseId: '',
            courseModuleId: '',
            itemId: '',
            moduleId: '',
            activeUnitTitle: '',
            activeCourseName: '',
            activeSubject: '',
            activeVideoMeta: null,
            activeScormMeta: null,
            activeAudioMeta: null,
            activePresentationMeta: null,
            activeFreeMeta: null,
            courseUnits: [],
            examQuestions: new Map(),   // questionId -> raw deThiContent question object
            groundTruth: new Map(),     // questionId or normalized stem -> exact answer
            solvedMeta: new Map(),      // questionId -> { answer, tier, reason, type }
            wrongAnswers: new Map(),    // questionId -> Set(wrong answers)
            scormStatus: {
                active: false,
                slideId: '',
                slideTitle: '',
                totalSlides: 0,
                detectedType: '',
                tier0Count: 0
            },
            _enableVerifyForTest: false
        },
        features: Object.assign({
            autoSolve: false,
            autoFill: true,
            autoSubmit: false,
            autoNextQuestion: true,
            autoSkipVideo: false,
            autoNextLesson: false,
            doubleCheck: true,
            antiFocusGuard: true,
            showHud: true,
            streamMode: false
        }, savedCfg.features || {}),
        featureConfigs: Object.assign({
            apiKey: (function () {
                try {
                    return localStorage.getItem('VNEDU_API_KEY') ||
                        localStorage.getItem('IOE_API_KEY') ||
                        localStorage.getItem('YANZIOE_API_KEY') || '';
                } catch (e) { return ''; }
            })(),
            aiProvider: 'auto',
            subjectHint: 'auto',   // 'auto' | 'toan' | 'ly' | 'hoa' | 'anh' | 'sinh' | 'su_dia'
            solveDelayMs: 650,
            questionMode: 'accurate', // 'accurate' (2-pass) | 'turbo' (1-pass)
            videoSpeed: 16
        }, savedCfg.featureConfigs || {}),
        saveConfig() {
            const payload = {
                savedAt: Date.now(),
                features: vneduState.features,
                featureConfigs: vneduState.featureConfigs
            };
            storageSet(CONFIG_STORAGE_KEY, JSON.stringify(payload));
            storageSet('VNEDU_API_KEY', vneduState.featureConfigs.apiKey || '');
            events.emit('configSaved', payload);
        },
        async hydrateSharedConfig() {
            try {
                const raw = await storageGet(CONFIG_STORAGE_KEY);
                if (raw) {
                    const j = JSON.parse(raw);
                    if (j?.features) Object.assign(vneduState.features, j.features);
                    if (j?.featureConfigs) Object.assign(vneduState.featureConfigs, j.featureConfigs);
                }
                const sharedKey = await storageGet('VNEDU_API_KEY');
                if (sharedKey && !vneduState.featureConfigs.apiKey) {
                    vneduState.featureConfigs.apiKey = sharedKey;
                }
                events.emit('configHydrated');
            } catch (e) {}
        }
    };

    try { document.documentElement.dataset.vneduMainLoaded = '1'; } catch (e) {}

    // Hydrate cross-origin settings right after load (ensures SCORM iframe gets API key & toggles)
    nativeSetTimeout(() => vneduState.hydrateSharedConfig(), 120);

    global.VNEDU = vneduState;
    if (!isLiveOrigin) {
        win.VNEDU = vneduState;
    }
})(__yanz_vnedu_scope);


/* --- functions/licenseGate.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const VNEDU = global.VNEDU || win.VNEDU;
    if (!VNEDU) return;

    const VERIFY_API = 'https://yanzbnshop.onrender.com/api/v1/keys/verify';
    const SHOP_URL = 'https://yanzbnshop.onrender.com/#shop-keys';
    const RESET_URL = 'https://yanzbnshop.onrender.com/#reset-hwid';
    const PK_HEX = '231c8e6a0dd5641a14153b363208e261b95367178f8154cdadeed73bd2a3ec2b';
    const KEY_STORAGE_KEY = 'YANZVNEDU_VIP_LICENSE_KEY';
    const SESSION_CACHE_KEY = 'YANZVNEDU_VIP_LICENSE_CACHE';
    const HWID_STORAGE_KEY = 'YANZVNEDU_VIP_HWID_FP';
    const EXPECTED_ANCHOR = '93e7d590b85d867a';

    /* ================= 1. COMPACT SHA-512 + ED25519 (RFC 8032) ================= */
    const K512 = [
        0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
        0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
        0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
        0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
        0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
        0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
        0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
        0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
        0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
        0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
        0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
        0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
        0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
        0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
        0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
        0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
        0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
        0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
        0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
        0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n
    ];
    const M64 = 0xffffffffffffffffn;
    const rotr64 = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M64;

    function sha512Bytes(inputBytes) {
        const len = inputBytes.length;
        const bitLen = BigInt(len) * 8n;
        const rem = (len + 1 + 16) % 128;
        const padZero = rem === 0 ? 0 : 128 - rem;
        const buf = new Uint8Array(len + 1 + padZero + 16);
        buf.set(inputBytes, 0);
        buf[len] = 0x80;
        let b = bitLen;
        for (let i = 0; i < 8; i++) {
            buf[buf.length - 1 - i] = Number(b & 0xffn);
            b >>= 8n;
        }
        let h0 = 0x6a09e667f3bcc908n, h1 = 0xbb67ae8584caa73bn, h2 = 0x3c6ef372fe94f82bn, h3 = 0xa54ff53a5f1d36f1n;
        let h4 = 0x510e527fade682d1n, h5 = 0x9b05688c2b3e6c1fn, h6 = 0x1f83d9abfb41bd6bn, h7 = 0x5be0cd19137e2179n;
        const W = new Array(80);
        for (let off = 0; off < buf.length; off += 128) {
            for (let i = 0; i < 16; i++) {
                let v = 0n;
                for (let j = 0; j < 8; j++) v = (v << 8n) | BigInt(buf[off + i * 8 + j]);
                W[i] = v;
            }
            for (let i = 16; i < 80; i++) {
                const s0 = rotr64(W[i - 15], 1) ^ rotr64(W[i - 15], 8) ^ (W[i - 15] >> 7n);
                const s1 = rotr64(W[i - 2], 19) ^ rotr64(W[i - 2], 61) ^ (W[i - 2] >> 6n);
                W[i] = (W[i - 16] + s0 + W[i - 7] + s1) & M64;
            }
            let a = h0, b0 = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
            for (let i = 0; i < 80; i++) {
                const S1 = rotr64(e, 14) ^ rotr64(e, 18) ^ rotr64(e, 41);
                const ch = (e & f) ^ ((~e & M64) & g);
                const t1 = (h + S1 + ch + K512[i] + W[i]) & M64;
                const S0 = rotr64(a, 28) ^ rotr64(a, 34) ^ rotr64(a, 39);
                const maj = (a & b0) ^ (a & c) ^ (b0 & c);
                const t2 = (S0 + maj) & M64;
                h = g; g = f; f = e; e = (d + t1) & M64;
                d = c; c = b0; b0 = a; a = (t1 + t2) & M64;
            }
            h0 = (h0 + a) & M64; h1 = (h1 + b0) & M64; h2 = (h2 + c) & M64; h3 = (h3 + d) & M64;
            h4 = (h4 + e) & M64; h5 = (h5 + f) & M64; h6 = (h6 + g) & M64; h7 = (h7 + h) & M64;
        }
        const out = new Uint8Array(64);
        const hs = [h0, h1, h2, h3, h4, h5, h6, h7];
        for (let i = 0; i < 8; i++) {
            let v = hs[i];
            for (let j = 7; j >= 0; j--) { out[i * 8 + j] = Number(v & 0xffn); v >>= 8n; }
        }
        return out;
    }

    const ED_Q = (1n << 255n) - 19n;
    const ED_L = (1n << 252n) + 27742317777372353535851937790883648493n;
    function modQ(a) { const r = a % ED_Q; return r >= 0n ? r : r + ED_Q; }
    function powMod(b, e, m) {
        let r = 1n;
        b = b % m;
        if (b < 0n) b += m;
        while (e > 0n) {
            if (e & 1n) r = (r * b) % m;
            b = (b * b) % m;
            e >>= 1n;
        }
        return r;
    }
    const ED_D = modQ(-121665n * powMod(121666n, ED_Q - 2n, ED_Q));
    const ED_I = powMod(2n, (ED_Q - 1n) >> 2n, ED_Q);
    function edRecoverX(y) {
        const y2 = modQ(y * y);
        const xx = modQ((y2 - 1n) * powMod(modQ(ED_D * y2 + 1n), ED_Q - 2n, ED_Q));
        let x = powMod(xx, (ED_Q + 3n) >> 3n, ED_Q);
        if (modQ(x * x - xx) !== 0n) x = modQ(x * ED_I);
        return (x & 1n) ? (ED_Q - x) : x;
    }
    const ED_By = modQ(4n * powMod(5n, ED_Q - 2n, ED_Q));
    const ED_G = [edRecoverX(ED_By), ED_By];

    function edAdd(P, Q) {
        const [x1, y1] = P, [x2, y2] = Q;
        const d = modQ(ED_D * x1 * x2 * y1 * y2);
        return [
            modQ((x1 * y2 + x2 * y1) * powMod(modQ(1n + d), ED_Q - 2n, ED_Q)),
            modQ((y1 * y2 + x1 * x2) * powMod(modQ(1n - d), ED_Q - 2n, ED_Q))
        ];
    }
    function edMul(P, e) {
        let R = [0n, 1n], T = P, k = e;
        while (k > 0n) {
            if (k & 1n) R = edAdd(R, T);
            T = edAdd(T, T);
            k >>= 1n;
        }
        return R;
    }
    function leBytesToBigInt(arr) {
        let r = 0n;
        for (let i = arr.length - 1; i >= 0; i--) r = (r << 8n) | BigInt(arr[i]);
        return r;
    }
    function decodeEdPoint(b32) {
        const xSign = (b32[31] >> 7) & 1;
        const cp = new Uint8Array(b32);
        cp[31] &= 0x7f;
        const y = leBytesToBigInt(cp);
        if (y >= ED_Q) return null;
        const y2 = modQ(y * y);
        const u = modQ(y2 - 1n);
        const v = modQ(ED_D * y2 + 1n);
        const xx = modQ(u * powMod(v, ED_Q - 2n, ED_Q));
        let x = powMod(xx, (ED_Q + 3n) >> 3n, ED_Q);
        if (modQ(x * x - xx) !== 0n) x = modQ(x * ED_I);
        if (modQ(x * x - xx) !== 0n) return null;
        if (x === 0n && xSign === 1) return null;
        if (Number(x & 1n) !== xSign) x = ED_Q - x;
        return [x, y];
    }
    function hexToBytes(hex) {
        if (!hex || typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
        const u = new Uint8Array(hex.length / 2);
        for (let i = 0; i < u.length; i++) u[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        return u;
    }

    function randomHex(byteLen = 16) {
        const u = new Uint8Array(byteLen);
        if (global.crypto?.getRandomValues) global.crypto.getRandomValues(u);
        else for (let i = 0; i < byteLen; i++) u[i] = Math.floor(Math.random() * 256);
        return Array.from(u, b => b.toString(16).padStart(2, '0')).join('');
    }

    const GATE_NONCE = randomHex(32);
    let sealedTicket = null;
    let lastRawTicket = null;

    function sha512Hex(str) {
        const u = sha512Bytes(new TextEncoder().encode(String(str)));
        let out = '';
        for (let i = 0; i < u.length; i++) out += u[i].toString(16).padStart(2, '0');
        return out;
    }

    function parseExpiresMs(str) {
        const s = String(str || '').trim();
        if (!s || /vĩnh viễn|lifetime|forever|unlimited/i.test(s)) return Infinity;
        const iso = s.includes(' ') && !s.includes('T') ? s.replace(' ', 'T') : s;
        let t = Date.parse(iso);
        if (!Number.isFinite(t)) {
            const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
            if (m) t = Date.parse(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T23:59:59`);
        }
        return Number.isFinite(t) ? t : (Date.now() + 86400000);
    }

    function checkMatch(a, b) {
        if (!a || !b || a.length !== b.length) return false;
        let diff = 0;
        for (let i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ b.charCodeAt(i));
        return diff === 0;
    }

    function sealLicenseTicket(data) {
        const expMs = parseExpiresMs(data.expiresAt);
        if (expMs <= Date.now()) return false;
        const anchor = sha512Hex(PK_HEX + '|' + VERIFY_API).slice(0, 16);
        const proof = sha512Hex(`${GATE_NONCE}|${anchor}|${data.key}|${data.hwid}|${data.edSig}|${data.edTs}|${data.expiresAt}`);
        sealedTicket = { key: data.key, hwid: data.hwid, edSig: data.edSig, edTs: data.edTs, expiresAt: data.expiresAt, expMs, anchor, proof };
        return true;
    }

    function verifySeal(expectedAnchor = EXPECTED_ANCHOR, strictLive = false) {
        try {
            const liveAnchor = sha512Hex(PK_HEX + '|' + VERIFY_API).slice(0, 16);
            if (expectedAnchor && liveAnchor !== expectedAnchor) return false;
            if (sealedTicket && licenseState.licensed) {
                const expectProof = sha512Hex(`${GATE_NONCE}|${liveAnchor}|${sealedTicket.key}|${sealedTicket.hwid}|${sealedTicket.edSig}|${sealedTicket.edTs}|${sealedTicket.expiresAt}`);
                const hwidMatch = VNEDU.isTopFrame ? (sealedTicket.hwid === cachedHwid) : !!sealedTicket.hwid;
                return checkMatch(expectProof, sealedTicket.proof) && hwidMatch && sealedTicket.expMs > Date.now();
            }
            if (strictLive || (typeof location !== 'undefined' && /^https?:$/i.test(location.protocol || ''))) return false;
            return !!VNEDU.state?.licensed;
        } catch (e) {
            return false;
        }
    }

    function verifyEd25519(sigHex, msgStr, pkHex = PK_HEX) {
        try {
            const sig = hexToBytes(sigHex);
            const pk = hexToBytes(pkHex);
            if (!sig || sig.length !== 64 || !pk || pk.length !== 32) return false;
            const R = decodeEdPoint(sig.subarray(0, 32));
            const A = decodeEdPoint(pk);
            const S = leBytesToBigInt(sig.subarray(32, 64));
            if (!R || !A || S >= ED_L) return false;
            const msgBytes = new TextEncoder().encode(String(msgStr));
            const inp = new Uint8Array(32 + 32 + msgBytes.length);
            inp.set(sig.subarray(0, 32), 0);
            inp.set(pk, 32);
            inp.set(msgBytes, 64);
            const h = leBytesToBigInt(sha512Bytes(inp)) % ED_L;
            const left = edMul(ED_G, S);
            const right = edAdd(R, edMul(A, h));
            return left[0] === right[0] && left[1] === right[1];
        } catch (e) {
            return false;
        }
    }

    /* ================= 2. CROSS-ORIGIN STORAGE & HARDWARE HWID ================= */
    function idbRead(key) {
        return new Promise((resolve) => {
            try {
                if (typeof indexedDB === 'undefined' || typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || '')) {
                    return resolve('');
                }
                let done = false;
                const finish = (val) => { if (!done) { done = true; resolve(val); } };
                VNEDU.timers.setTimeout(() => finish(''), 350);
                const req = indexedDB.open('yanzvnedu_kv_v1', 1);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
                };
                req.onsuccess = () => {
                    try {
                        const db = req.result;
                        const tx = db.transaction('kv', 'readonly');
                        const g = tx.objectStore('kv').get(key);
                        g.onsuccess = () => { db.close(); finish(typeof g.result === 'string' ? g.result : ''); };
                        g.onerror = () => { db.close(); finish(''); };
                    } catch (e) { finish(''); }
                };
                req.onerror = () => finish('');
            } catch (e) { resolve(''); }
        });
    }

    function idbWrite(key, val) {
        try {
            if (typeof indexedDB === 'undefined' || typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || '')) return;
            const req = indexedDB.open('yanzvnedu_kv_v1', 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
            };
            req.onsuccess = () => {
                try {
                    const db = req.result;
                    const tx = db.transaction('kv', 'readwrite');
                    if (val) tx.objectStore('kv').put(val, key);
                    else tx.objectStore('kv').delete(key);
                    tx.oncomplete = () => db.close();
                    tx.onerror = () => db.close();
                } catch (e) {}
            };
        } catch (e) {}
    }

    async function kvGet(key) {
        try {
            if (VNEDU.net?.storageGet) {
                const v = await VNEDU.net.storageGet(key);
                if (v) return String(v);
            }
        } catch (e) {}
        try { const ls = localStorage.getItem(key); if (ls) return ls; } catch (e) {}
        try { const ss = sessionStorage.getItem(key); if (ss) return ss; } catch (e) {}
        try {
            const wn = JSON.parse(win.name || '{}');
            if (wn && wn[key]) return wn[key];
        } catch (e) {}
        try {
            const m = new RegExp('(?:^|;\\s*)' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]+)').exec(document.cookie || '');
            if (m) return decodeURIComponent(m[1]);
        } catch (e) {}
        try {
            const idbVal = await idbRead(key);
            if (idbVal) return idbVal;
        } catch (e) {}
        return '';
    }

    async function kvSet(key, val) {
        const v = String(val || '');
        try { if (VNEDU.net?.storageSet) VNEDU.net.storageSet(key, v); } catch (e) {}
        try {
            if (v) localStorage.setItem(key, v);
            else localStorage.removeItem(key);
        } catch (e) {}
        try {
            if (v) sessionStorage.setItem(key, v);
            else sessionStorage.removeItem(key);
        } catch (e) {}
        try {
            let wn = {};
            try { wn = JSON.parse(win.name || '{}'); } catch (e) {}
            if (v) wn[key] = v; else delete wn[key];
            win.name = JSON.stringify(wn);
        } catch (e) {}
        try {
            const hostParts = (location.hostname || '').split('.');
            const rootDom = hostParts.length >= 2 ? `; domain=.${hostParts.slice(-2).join('.')}` : '';
            if (v) document.cookie = `${key}=${encodeURIComponent(v)}; path=/${rootDom}; max-age=315360000; SameSite=Lax`;
            else document.cookie = `${key}=; path=/${rootDom}; max-age=0; SameSite=Lax`;
        } catch (e) {}
        try { idbWrite(key, v); } catch (e) {}
    }

    let cachedHwid = '';
    async function getHardwareHwid() {
        if (cachedHwid) return cachedHwid;
        const stored = await kvGet(HWID_STORAGE_KEY);
        if (stored && /^VNEDU-[0-9A-F]{20,32}$/.test(stored)) {
            cachedHwid = stored;
            return cachedHwid;
        }
        const parts = [
            navigator.platform || '',
            String(navigator.hardwareConcurrency || 0),
            String(navigator.deviceMemory || 0),
            `${screen?.width || 0}x${screen?.height || 0}x${screen?.colorDepth || 0}`,
            (Intl.DateTimeFormat().resolvedOptions().timeZone || '')
        ];
        try {
            const glC = document.createElement('canvas');
            const gl = glC.getContext('webgl') || glC.getContext('experimental-webgl');
            if (gl) {
                const dbg = gl.getExtension('WEBGL_debug_renderer_info');
                if (dbg) {
                    parts.push(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '');
                    parts.push(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
                }
            }
        } catch (e) {}
        try {
            const c = document.createElement('canvas');
            c.width = 180; c.height = 30;
            const ctx = c.getContext('2d');
            if (ctx) {
                ctx.font = '14px sans-serif';
                ctx.fillText('YanzVnEdu_HW_v1.0', 4, 20);
                parts.push(c.toDataURL().slice(-48));
            }
        } catch (e) {}
        const digest = sha512Bytes(new TextEncoder().encode('VNEDUHW1|' + parts.join('|')));
        let hx = '';
        for (let i = 0; i < 14; i++) hx += digest[i].toString(16).padStart(2, '0').toUpperCase();
        cachedHwid = 'VNEDU-' + hx;
        await kvSet(HWID_STORAGE_KEY, cachedHwid);
        return cachedHwid;
    }

    /* ================= 3. LICENSE STATE, CROSS-FRAME SYNC & REMOTE VERIFICATION ================= */
    const licenseState = {
        licensed: false,
        key: '',
        hwid: '',
        expiresAt: '',
        duration: '',
        daysLeft: 0,
        lastError: ''
    };

    function broadcastLicenseTicket(ticket) {
        if (!ticket) return;
        try {
            document.querySelectorAll('iframe').forEach(fr => {
                try { fr.contentWindow?.postMessage({ type: 'VNEDU_SYNC_LICENSE', ticket }, '*'); } catch (e) {}
            });
        } catch (e) {}
    }

    function applyVerifiedTicket(ticket, requireLocalHwid = true) {
        if (!ticket || !ticket.key || !ticket.hwid || !ticket.nonce || !ticket.ed_ts || !ticket.ed_sig) return false;
        if (requireLocalHwid && cachedHwid && ticket.hwid !== cachedHwid) return false;
        const respKey = String(ticket.key).trim().toUpperCase();
        const respHwid = String(ticket.hwid);
        const respExp = String(ticket.expires_at || 'Vĩnh Viễn (Lifetime)');
        const edTs = String(ticket.ed_ts);
        const edSig = String(ticket.ed_sig);
        const canonMsg = `YVNEDU1|${respKey}|${respHwid}|${ticket.nonce}|${edTs}|${respExp}`;
        if (!verifyEd25519(edSig, canonMsg)) return false;
        if (!sealLicenseTicket({ key: respKey, hwid: respHwid, edSig, edTs, expiresAt: respExp })) return false;

        licenseState.licensed = true;
        licenseState.key = respKey;
        licenseState.hwid = respHwid;
        licenseState.expiresAt = respExp;
        licenseState.duration = String(ticket.duration || '');
        licenseState.daysLeft = Number(ticket.days_left ?? 0);
        licenseState.lastError = '';
        VNEDU.state.licensed = true;
        lastRawTicket = {
            key: respKey,
            hwid: respHwid,
            nonce: ticket.nonce,
            ed_ts: edTs,
            ed_sig: edSig,
            expires_at: respExp,
            duration: licenseState.duration,
            days_left: licenseState.daysLeft
        };
        broadcastLicenseTicket(lastRawTicket);
        VNEDU.events.emit('licenseVerified', { ...licenseState });
        return true;
    }

    // Cross-frame license sync (Top LMS frame <-> nested SCORM Storyline iframes)
    if (typeof win.addEventListener === 'function') {
        win.addEventListener('message', (ev) => {
            const d = ev.data;
            if (!d || typeof d !== 'object') return;
            if (d.type === 'VNEDU_REQUEST_LICENSE' && lastRawTicket && licenseState.licensed) {
                try { ev.source?.postMessage({ type: 'VNEDU_SYNC_LICENSE', ticket: lastRawTicket }, '*'); } catch (e) {}
                broadcastLicenseTicket(lastRawTicket);
            } else if (d.type === 'VNEDU_SYNC_LICENSE' && d.ticket && !VNEDU.isTopFrame) {
                applyVerifiedTicket(d.ticket, false);
            }
        });
    }

    async function verifyKeyRemote(rawKey) {
        const keyCode = String(rawKey || '').trim().toUpperCase();
        if (!keyCode) {
            licenseState.lastError = 'Vui lòng nhập mã Key YANZ-VNEDU-...';
            return { ok: false, error: licenseState.lastError };
        }
        const hwid = await getHardwareHwid();
        const nonce = randomHex(16);
        const body = JSON.stringify({ key: keyCode, hwid, game: 'yanz-vnedu-vip', nonce, client_ver: VNEDU.version || '1.0.8' });
        try {
            let res;
            if (VNEDU.net?.requestExternal) {
                res = await VNEDU.net.requestExternal(VERIFY_API, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body,
                    timeoutMs: 18000
                });
            } else {
                const fr = await fetch(VERIFY_API, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body
                });
                res = { ok: fr.ok, status: fr.status, text: await fr.text() };
            }
            if (!res || !res.text) {
                licenseState.lastError = 'Không kết nối được server bản quyền. Vui lòng thử lại!';
                return { ok: false, error: licenseState.lastError };
            }
            let j;
            try { j = JSON.parse(res.text); } catch (e) {
                licenseState.lastError = 'Server đang khởi động (Cold Start), vui lòng bấm Kích Hoạt lại sau vài giây!';
                return { ok: false, error: licenseState.lastError };
            }
            if (!j || !j.valid) {
                sealedTicket = null;
                lastRawTicket = null;
                licenseState.licensed = false;
                VNEDU.state.licensed = false;
                licenseState.lastError = j?.error || j?.message || 'Key không hợp lệ hoặc sai HWID!';
                if (j?.expired || j?.banned || res.status === 404 || res.status === 403) {
                    await kvSet(SESSION_CACHE_KEY, '');
                }
                return { ok: false, error: licenseState.lastError, hwidLocked: !!j?.hwid_locked };
            }

            const ticket = {
                key: String(j.key || keyCode).trim().toUpperCase(),
                hwid: String(j.hwid || hwid),
                nonce,
                ed_ts: String(j.ed_ts || ''),
                ed_sig: String(j.ed_sig || ''),
                expires_at: String(j.expires_at || 'Vĩnh Viễn (Lifetime)'),
                duration: String(j.duration || ''),
                days_left: Number(j.days_left ?? 0),
                cachedAt: Date.now()
            };
            if (!applyVerifiedTicket(ticket, true)) {
                sealedTicket = null;
                lastRawTicket = null;
                licenseState.licensed = false;
                VNEDU.state.licensed = false;
                licenseState.lastError = 'Chữ ký bảo mật Ed25519 từ server không khớp! Từ chối kích hoạt.';
                return { ok: false, error: licenseState.lastError };
            }

            await kvSet(KEY_STORAGE_KEY, ticket.key);
            await kvSet(SESSION_CACHE_KEY, JSON.stringify(ticket));
            return { ok: true, state: { ...licenseState } };
        } catch (err) {
            licenseState.lastError = 'Lỗi kết nối: ' + (err?.message || String(err));
            return { ok: false, error: licenseState.lastError };
        }
    }

    async function clearKey() {
        sealedTicket = null;
        lastRawTicket = null;
        licenseState.licensed = false;
        licenseState.key = '';
        licenseState.expiresAt = '';
        VNEDU.state.licensed = false;
        await kvSet(KEY_STORAGE_KEY, '');
        await kvSet(SESSION_CACHE_KEY, '');
        VNEDU.events.emit('licenseRevoked', 'Đã xóa Key cũ');
        if (VNEDU.isLiveOrigin) showLicenseModal('Đã xóa Key cũ. Vui lòng nhập Key YANZ-VNEDU mới!');
    }

    /* ================= 4. ACTIVATION GLASSMORPHISM MODAL (PC & MOBILE RESPONSIVE) ================= */
    const MODAL_ID = 'yanzvnedu-license-modal';

    function removeLicenseModal() {
        document.getElementById(MODAL_ID)?.remove();
    }

    async function showLicenseModal(statusText = '') {
        if (licenseState.licensed || !VNEDU.isTopFrame) return;
        const hwid = await getHardwareHwid();
        VNEDU.onBodyReady(() => {
            if (licenseState.licensed) return;
            let wrap = document.getElementById(MODAL_ID);
            if (!wrap) {
                wrap = document.createElement('div');
                wrap.id = MODAL_ID;
                wrap.style.cssText = 'position:fixed;top:16px;right:12px;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;width:min(345px,calc(100vw - 24px));max-width:94vw;';
                wrap.innerHTML = `
                    <div style="background:rgba(11,17,32,0.97);backdrop-filter:blur(18px);border:1.5px solid rgba(56,189,248,0.6);border-radius:14px;box-shadow:0 18px 48px rgba(0,0,0,0.75);color:#f8fafc;overflow:hidden;">
                        <div style="padding:11px 14px;background:linear-gradient(135deg,rgba(2,132,199,0.32),rgba(99,102,241,0.24));border-bottom:1px solid rgba(56,189,248,0.28);display:flex;align-items:center;justify-content:space-between;">
                            <div style="display:flex;align-items:center;gap:7px;">
                                <span style="font-size:16px;">🔐</span>
                                <strong style="font-size:13px;color:#38bdf8;letter-spacing:0.4px;">YANZVNEDU VIP • BẢN QUYỀN</strong>
                            </div>
                            <span style="background:#0284c7;color:#fff;font-size:10px;padding:2px 6px;border-radius:5px;font-weight:800;">v${VNEDU.escHtml ? VNEDU.escHtml(VNEDU.version || '1.0.8') : (VNEDU.version || '1.0.8')}</span>
                        </div>
                        <div style="padding:13px 14px;">
                            <div style="font-size:11.5px;color:#cbd5e1;margin-bottom:8px;line-height:1.45;">
                                Nhập mã Key <strong style="color:#38bdf8;">YANZ-VNEDU-...</strong> từ <strong>YanzBn Shop</strong> để mở khóa giải SCORM Tier 0, Đề thi COC &amp; Bỏ qua Video 100%.
                            </div>
                            <input id="yanzvnedu-lic-inp" type="text" placeholder="YANZ-VNEDU-XXXX-XXXX-XXXX" autocomplete="off" style="width:100%;box-sizing:border-box;background:rgba(2,6,23,0.8);border:1px solid rgba(56,189,248,0.45);border-radius:8px;color:#f8fafc;padding:9px 10px;font-size:12.5px;font-weight:700;letter-spacing:0.6px;outline:none;text-transform:uppercase;">
                            <div id="yanzvnedu-lic-status" style="display:none;margin-top:8px;padding:7px 9px;border-radius:6px;font-size:11px;line-height:1.4;word-break:break-word;"></div>
                            <div style="display:flex;gap:7px;margin-top:10px;">
                                <button id="yanzvnedu-lic-btn" type="button" style="flex:2;background:linear-gradient(135deg,#0284c7,#2563eb);color:#fff;border:none;border-radius:8px;padding:9px 10px;font-size:12px;font-weight:800;cursor:pointer;">🔓 Kích Hoạt Ngay</button>
                                <button id="yanzvnedu-lic-paste" type="button" style="flex:1;background:#1e293b;color:#cbd5e1;border:1px solid rgba(148,163,184,0.35);border-radius:8px;padding:9px 8px;font-size:11.5px;font-weight:700;cursor:pointer;">📋 Dán</button>
                            </div>
                            <div style="margin-top:10px;padding:7px 9px;background:rgba(30,41,59,0.75);border-radius:7px;display:flex;align-items:center;justify-content:space-between;gap:6px;">
                                <span style="font-size:10.5px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">HWID: <strong id="yanzvnedu-lic-hwid" style="color:#e2e8f0;font-family:monospace;"></strong></span>
                                <button id="yanzvnedu-lic-cphwid" type="button" style="background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.35);color:#38bdf8;border-radius:5px;padding:2px 7px;font-size:10px;font-weight:700;cursor:pointer;">Copy</button>
                            </div>
                            <div style="margin-top:9px;display:flex;justify-content:space-between;font-size:11px;">
                                <a href="${SHOP_URL}" target="_blank" rel="noopener" style="color:#38bdf8;text-decoration:none;font-weight:700;">🛒 Mua Key YanzBn</a>
                                <a href="${RESET_URL}" target="_blank" rel="noopener" style="color:#fbbf24;text-decoration:none;font-weight:700;">🔄 Đổi Máy (Reset HWID)</a>
                            </div>
                        </div>
                    </div>
                `;
                document.body.appendChild(wrap);

                const inp = document.getElementById('yanzvnedu-lic-inp');
                const btn = document.getElementById('yanzvnedu-lic-btn');
                const pst = document.getElementById('yanzvnedu-lic-paste');
                const cpBtn = document.getElementById('yanzvnedu-lic-cphwid');
                const setSt = (msg, isErr) => {
                    const stEl = document.getElementById('yanzvnedu-lic-status');
                    if (!stEl) return;
                    if (!msg) { stEl.style.display = 'none'; return; }
                    stEl.style.display = 'block';
                    stEl.style.background = isErr ? 'rgba(239,68,68,0.16)' : 'rgba(16,185,129,0.16)';
                    stEl.style.border = isErr ? '1px solid rgba(239,68,68,0.45)' : '1px solid rgba(16,185,129,0.45)';
                    stEl.style.color = isErr ? '#fca5a5' : '#6ee7b7';
                    stEl.textContent = msg;
                };

                const doActivate = async () => {
                    const k = (inp?.value || '').trim().toUpperCase();
                    if (!k) { setSt('Vui lòng nhập mã Key trước!', true); return; }
                    btn.disabled = true;
                    btn.textContent = '⏳ Đang xác thực...';
                    setSt('Đang kiểm tra bản quyền & HWID với YanzBn Shop...', false);
                    const r = await verifyKeyRemote(k);
                    btn.disabled = false;
                    btn.textContent = '🔓 Kích Hoạt Ngay';
                    if (r.ok) {
                        setSt(`✓ Kích hoạt thành công! Hạn: ${licenseState.expiresAt}`, false);
                        VNEDU.timers.setTimeout(() => removeLicenseModal(), 500);
                    } else {
                        setSt(r.error || 'Kích hoạt thất bại!', true);
                    }
                };
                btn?.addEventListener('click', doActivate);
                inp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') doActivate(); });
                pst?.addEventListener('click', async () => {
                    try {
                        const txt = await navigator.clipboard.readText();
                        if (txt && inp) inp.value = txt.trim().toUpperCase();
                    } catch (e) { setSt('Trình duyệt chặn đọc Clipboard, hãy dán trực tiếp vào ô nhập!', true); }
                });
                cpBtn?.addEventListener('click', async () => {
                    try { await navigator.clipboard.writeText(hwid); } catch (e) {}
                    VNEDU.toast('✓ Đã copy HWID: ' + hwid, 1500);
                });
            }

            const hwidEl = document.getElementById('yanzvnedu-lic-hwid');
            if (hwidEl) hwidEl.textContent = hwid;
            const stEl = document.getElementById('yanzvnedu-lic-status');
            if (stEl && statusText) {
                stEl.style.display = 'block';
                stEl.style.background = 'rgba(245,158,11,0.16)';
                stEl.style.border = '1px solid rgba(245,158,11,0.45)';
                stEl.style.color = '#fde68a';
                stEl.textContent = statusText;
            }
        });
    }

    async function bootstrapLicenseGate() {
        if (!VNEDU.isLiveOrigin) {
            await getHardwareHwid();
            licenseState.hwid = cachedHwid;
            return !!VNEDU.state.licensed;
        }
        for (let i = 0; i < 10 && document.documentElement?.dataset?.vneduBridge !== '1'; i++) {
            await VNEDU.delay(25);
        }
        const hwid = await getHardwareHwid();
        licenseState.hwid = hwid;

        // Child SCORM iframe: try shared extension/GM cache first, then ask parent LMS frame for signed ticket
        if (!VNEDU.isTopFrame) {
            try {
                const rawCache = await kvGet(SESSION_CACHE_KEY);
                if (rawCache) {
                    const c = JSON.parse(rawCache);
                    const ageMs = Date.now() - Number(c.cachedAt || 0);
                    if (c.key && ageMs >= 0 && ageMs < 1800000 && applyVerifiedTicket(c, false)) {
                        return true;
                    }
                }
            } catch (e) {}
            const askParent = () => {
                if (licenseState.licensed) return;
                try { win.top.postMessage({ type: 'VNEDU_REQUEST_LICENSE' }, '*'); } catch (e) {}
            };
            askParent();
            VNEDU.timers.setTimeout(askParent, 400);
            VNEDU.timers.setTimeout(askParent, 1500);
            VNEDU.timers.setTimeout(askParent, 3500);
            return false;
        }

        // 1. Validate short offline grace cache if Ed25519 YVNEDU1 signature is intact (max 30 min)
        try {
            const rawCache = await kvGet(SESSION_CACHE_KEY);
            if (rawCache) {
                const c = JSON.parse(rawCache);
                const ageMs = Date.now() - Number(c.cachedAt || 0);
                if (c.key && c.hwid === hwid && ageMs >= 0 && ageMs < 1800000 && applyVerifiedTicket(c, true)) {
                    verifyKeyRemote(c.key).then(res => {
                        if (!res.ok) showLicenseModal(res.error);
                    });
                    return true;
                }
            }
        } catch (e) {}

        // 2. Try saved key from storage
        const savedKey = (await kvGet(KEY_STORAGE_KEY)).trim().toUpperCase();
        if (savedKey) {
            const res = await verifyKeyRemote(savedKey);
            if (res.ok) return true;
            await showLicenseModal(res.error);
            return false;
        }

        // 3. Prompt user cleanly
        await showLicenseModal();
        return false;
    }

    Object.defineProperty(VNEDU, 'kv', {
        value: Object.freeze({ get: kvGet, set: kvSet }),
        enumerable: true,
        writable: false,
        configurable: false
    });
    const licApi = Object.freeze({
        getState: () => ({ ...licenseState }),
        isLicensed: () => verifySeal(EXPECTED_ANCHOR, false),
        verifySeal,
        getHardwareHwid,
        verifyKeyRemote,
        verifyEd25519,
        applyVerifiedTicket,
        clearKey,
        showLicenseModal,
        removeLicenseModal,
        bootstrap: bootstrapLicenseGate
    });
    Object.defineProperty(VNEDU, 'license', {
        value: licApi,
        enumerable: true,
        writable: false,
        configurable: false
    });
    if (!VNEDU.isLiveOrigin) {
        win.YanzVnEduLicense = licApi;
    }

    bootstrapLicenseGate();
})(__yanz_vnedu_scope);


/* --- functions/mathCas.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const VNEDU = global.VNEDU || win.VNEDU;
    if (!VNEDU) return;

    /* ================= LOCAL SYMBOLIC & NUMERIC MATH CAS (0ms, TOÁN THPT / CTGDPT 2018) ================= */
    function factorial(n) {
        const k = Math.round(Number(n));
        if (!Number.isFinite(k) || k < 0 || k > 170) return NaN;
        let r = 1;
        for (let i = 2; i <= k; i++) r *= i;
        return r;
    }

    function nCr(n, r) {
        n = Math.round(n); r = Math.round(r);
        if (r < 0 || n < 0 || r > n) return 0;
        r = Math.min(r, n - r);
        let res = 1;
        for (let i = 1; i <= r; i++) res = (res * (n - r + i)) / i;
        return Math.round(res);
    }

    function nPr(n, r) {
        n = Math.round(n); r = Math.round(r);
        if (r < 0 || n < 0 || r > n) return 0;
        let res = 1;
        for (let i = 0; i < r; i++) res *= (n - i);
        return Math.round(res);
    }

    function latexToJsExpr(raw) {
        let s = String(raw || '').trim();
        if (!s) return '';
        s = s
            .replace(/\\left|\\right|\\displaystyle|\\,|\\;|\\!|\\quad|\\qquad/g, '')
            .replace(/\\cdot|\\times|×|·/g, '*')
            .replace(/\\div|÷|:/g, '/')
            .replace(/−|–|—/g, '-')
            .replace(/\\pi\b|π/g, '(Math.PI)')
            .replace(/\b(\d+),(\d+)\b/g, '$1.$2');

        // Recursively expand \frac{a}{b} and \dfrac{a}{b}
        for (let pass = 0; pass < 8; pass++) {
            const next = s.replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, '(($1)/($2))');
            if (next === s) break;
            s = next;
        }
        // \sqrt[n]{x} and \sqrt{x}
        for (let pass = 0; pass < 6; pass++) {
            const next = s
                .replace(/\\sqrt\[([^{}\]]+)\]\{([^{}]+)\}/g, '(Math.pow(($2), 1/($1)))')
                .replace(/\\sqrt\{([^{}]+)\}/g, '(Math.sqrt($1))');
            if (next === s) break;
            s = next;
        }
        // \binom{n}{k}, C_n^k, A_n^k
        s = s.replace(/\\binom\{([^{}]+)\}\{([^{}]+)\}/g, 'nCr(($1),($2))');
        s = s.replace(/C_\{?(\d+)\}?\^\{?(\d+)\}?/g, 'nCr($1,$2)');
        s = s.replace(/A_\{?(\d+)\}?\^\{?(\d+)\}?/g, 'nPr($1,$2)');
        // Logarithms & trig
        s = s
            .replace(/\\log_\{?([^{}\s]+)\}?\s*\{([^{}]+)\}/g, '(Math.log($2)/Math.log($1))')
            .replace(/\\log_\{?([^{}\s]+)\}?\s*\(([^()]+)\)/g, '(Math.log($2)/Math.log($1))')
            .replace(/\\log_\{?(\d+)\}?\s*(\d+)/g, '(Math.log($2)/Math.log($1))')
            .replace(/\\ln\b/g, 'Math.log')
            .replace(/\\lg\b|\\log\b/g, 'Math.log10')
            .replace(/\\sin\b/g, 'Math.sin')
            .replace(/\\cos\b/g, 'Math.cos')
            .replace(/\\tan\b/g, 'Math.tan')
            .replace(/\\abs\{([^{}]+)\}/g, 'Math.abs($1)')
            .replace(/\|([^|]+)\|/g, 'Math.abs($1)')
            .replace(/(\d+)!/g, 'factorial($1)')
            .replace(/\^\{([^{}]+)\}/g, '**($1)')
            .replace(/\^(-?\d+(?:\.\d+)?)/g, '**($1)')
            .replace(/\{([^{}]+)\}/g, '($1)')
            .replace(/\be\*\*/g, '(Math.E)**')
            .replace(/(\d)([xyzt]\b|Math\.|\()/g, '$1*$2')
            .replace(/\)(\d|[xyzt]\b|\(|Math\.)/g, ')*$1');

        return s.trim();
    }

    function safeEvalNumeric(expr, vars = {}) {
        const js = latexToJsExpr(expr);
        if (!js || js.length > 260) return NaN;
        // Strict allowlist check: only math tokens, numbers, operators, and allowed identifiers
        const stripped = js
            .replace(/Math\.(PI|E|sqrt|pow|log|log10|sin|cos|tan|abs|exp|floor|ceil|round)/g, '')
            .replace(/\b(nCr|nPr|factorial)\b/g, '')
            .replace(/\b[xyzt]\b/g, '');
        if (/[^0-9+\-*/().,\s*]/.test(stripped)) return NaN;
        try {
            const fn = new Function('nCr', 'nPr', 'factorial', 'x', 'y', 'z', 't', `"use strict"; return (${js});`);
            const val = fn(nCr, nPr, factorial, vars.x ?? 0, vars.y ?? 0, vars.z ?? 0, vars.t ?? 0);
            return (typeof val === 'number' && Number.isFinite(val)) ? val : NaN;
        } catch (e) {
            return NaN;
        }
    }

    function integrateNumeric(expr, a, b, steps = 200) {
        if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
        const n = steps % 2 === 0 ? steps : steps + 1;
        const h = (b - a) / n;
        let sum = safeEvalNumeric(expr, { x: a }) + safeEvalNumeric(expr, { x: b });
        if (!Number.isFinite(sum)) return NaN;
        for (let i = 1; i < n; i++) {
            const fx = safeEvalNumeric(expr, { x: a + i * h });
            if (!Number.isFinite(fx)) return NaN;
            sum += (i % 2 === 0 ? 2 : 4) * fx;
        }
        return (h / 3) * sum;
    }

    function derivativeAt(expr, x0) {
        const h = 1e-5;
        const f1 = safeEvalNumeric(expr, { x: x0 + h });
        const f2 = safeEvalNumeric(expr, { x: x0 - h });
        if (!Number.isFinite(f1) || !Number.isFinite(f2)) return NaN;
        return (f1 - f2) / (2 * h);
    }

    function formatVnNumber(num, decimals = null, useComma = true) {
        if (!Number.isFinite(num)) return '';
        let rounded = Math.abs(num) < 1e-12 ? 0 : num;
        if (typeof decimals === 'number' && decimals >= 0) {
            rounded = Number(rounded.toFixed(decimals));
        } else {
            rounded = Number(rounded.toFixed(6));
        }
        let s = String(rounded);
        if (s.includes('.')) s = s.replace(/\.?0+$/, '');
        if (s === '-0') s = '0';
        return useComma ? s.replace('.', ',') : s;
    }

    function detectRoundingDecimals(questionText) {
        const t = String(questionText || '').toLowerCase();
        if (/hàng đơn vị|số nguyên gần nhất|làm tròn đến hàng đơn vị/i.test(t)) return 0;
        if (/hàng phần mười|chữ số thập phân thứ nhất|1 chữ số thập phân|một chữ số thập phân/i.test(t)) return 1;
        if (/hàng phần trăm|chữ số thập phân thứ hai|2 chữ số thập phân|hai chữ số thập phân/i.test(t)) return 2;
        if (/hàng phần nghìn|chữ số thập phân thứ ba|3 chữ số thập phân|ba chữ số thập phân/i.test(t)) return 3;
        return null;
    }

    function areMathEquivalent(a, b, tol = 1e-4) {
        const sa = String(a || '').trim();
        const sb = String(b || '').trim();
        if (!sa || !sb) return false;
        if (sa.toLowerCase() === sb.toLowerCase()) return true;
        const na = safeEvalNumeric(sa);
        const nb = safeEvalNumeric(sb);
        if (Number.isFinite(na) && Number.isFinite(nb)) {
            return Math.abs(na - nb) <= tol * Math.max(1, Math.abs(na), Math.abs(nb));
        }
        return false;
    }

    /* Try pure 0ms CAS on unambiguous direct numeric/calculus expressions (never guesses word problems!) */
    function trySolveLocalMath(questionText, options = []) {
        const raw = String(questionText || '').trim();
        if (!raw || raw.length > 260) return null;

        // 1. Direct definite integral: \int_{a}^{b} expr dx
        const intRx = /\\int_\{?([^{}\^]+?)\}?\^\{?([^{}\s]+?)\}?\s*\(?(.+?)\)?\s*\\?,?\s*d\s*x/i;
        const mInt = intRx.exec(raw);
        if (mInt && /^(tính|giá trị của|tích phân|kết quả)/i.test(raw.replace(/\$|\\\(|\\\)/g, '').trim())) {
            const a = safeEvalNumeric(mInt[1]);
            const b = safeEvalNumeric(mInt[2]);
            const val = integrateNumeric(mInt[3], a, b);
            if (Number.isFinite(val)) {
                const dec = detectRoundingDecimals(raw);
                const fmt = formatVnNumber(val, dec, true);
                if (options.length > 0) {
                    const hitIdx = options.findIndex(o => areMathEquivalent(o, val));
                    if (hitIdx >= 0) {
                        return { answer: options[hitIdx], index: hitIdx, tier: 'Tier 1 (Math CAS 0ms)', reason: `Tích phân số Simpson trên [${a}, ${b}] ≈ ${fmt} khớp phương án #${hitIdx + 1}` };
                    }
                } else {
                    return { answer: fmt, tier: 'Tier 1 (Math CAS 0ms)', reason: `Tích phân xác định trên [${a}, ${b}] = ${fmt}` };
                }
            }
        }

        // 2. Direct pure arithmetic expression: "Tính giá trị biểu thức P = <expr>" (no unknown variables!)
        const exprMatch = /(?:tính(?:\s+giá\s+trị)?(?:\s+biểu\s+thức)?|giá trị của)\s*(?:[A-Z]\s*=\s*)?[\$\\\[]*([^?.\n$]+)[\$\\\]]*/i.exec(raw);
        if (exprMatch && !/\b[xyzmnab]\b/i.test(exprMatch[1].replace(/\\(sin|cos|tan|log|ln|frac|dfrac|sqrt|pi|binom)/gi, ''))) {
            const val = safeEvalNumeric(exprMatch[1]);
            if (Number.isFinite(val)) {
                const dec = detectRoundingDecimals(raw);
                const fmt = formatVnNumber(val, dec, true);
                if (options.length > 0) {
                    const hitIdx = options.findIndex(o => areMathEquivalent(o, val));
                    if (hitIdx >= 0) {
                        return { answer: options[hitIdx], index: hitIdx, tier: 'Tier 1 (Math CAS 0ms)', reason: `Tính chính xác biểu thức = ${fmt} khớp phương án #${hitIdx + 1}` };
                    }
                } else {
                    return { answer: fmt, tier: 'Tier 1 (Math CAS 0ms)', reason: `Giá trị chính xác biểu thức = ${fmt}` };
                }
            }
        }

        return null;
    }

    VNEDU.mathCas = {
        factorial,
        nCr,
        nPr,
        latexToJsExpr,
        safeEvalNumeric,
        integrateNumeric,
        derivativeAt,
        formatVnNumber,
        detectRoundingDecimals,
        areMathEquivalent,
        trySolveLocalMath
    };
})(__yanz_vnedu_scope);


/* --- functions/questionSolver.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const VNEDU = global.VNEDU || win.VNEDU;
    if (!VNEDU) return;

    const origJsonParse = JSON.parse;
    const mediaBase64Cache = new Map();
    const discoveredModelCache = new Map();
    let lastAiError = '';
    let lastUsedModelName = '';

    /* ================= 1. MASTER SYSTEM PROMPT (TOÁN THPT / CTGDPT 2018 + ĐA MÔN) ================= */
    const VNEDU_SYSTEM_INSTRUCTION = [
        'Bạn là Chuyên gia Thủ khoa Quốc gia thi Tốt nghiệp THPT Việt Nam (chương trình GDPT 2018), chuyên sâu Toán 12 (Giải tích, Hàm số, Nguyên hàm-Tích phân, Hình học không gian Oxyz, Xác suất có điều kiện/Bayes, Thống kê mẫu ghép nhóm) cùng Vật lí, Hóa học, Sinh học, Tiếng Anh, Lịch sử, Địa lí, GDKT&PL, Tin học, Ngữ văn.',
        'NGUYÊN TẮC TỐI THƯỢNG (CHÍNH XÁC TUYỆT ĐỐI 100%):',
        '- Với TOÁN / LÝ / HÓA: Giải đầy đủ từng bước trong trường "reason" TRƯỚC khi chốt đáp án. Kiểm tra chặt: tập xác định, dấu đạo hàm, cận tích phân, dấu tọa độ vector/mặt phẳng/đường thẳng, đơn vị đo (cm/m, phút/giờ, độ/radian), điều kiện nghiệm (nguyên, dương, thuộc đoạn [a;b]), và quy tắc làm tròn (hàng đơn vị / phần mười / phần trăm).',
        '- Với câu TRẢ LỜI NGẮN (free_text) Toán/Lý/Hóa CTGDPT 2018: Chỉ trả về giá trị số/biểu thức ngắn gọn theo đúng yêu cầu làm tròn (dùng dấu phẩy "," cho số thập phân tiếng Việt nếu đề không yêu cầu dấu chấm, ví dụ "0,25" hoặc "16,76", KHÔNG ghi kèm đơn vị hay giải thích vào trường "answer").',
        '- Với câu ĐÚNG - SAI nhiều ý (table / 4 ý a, b, c, d): Độc lập chứng minh và kiểm tra TỪNG ý một trong "reason", tuyệt đối không đoán mò theo tỷ lệ.',
        '- Với TIẾNG ANH: Quy tắc phát âm -ed (/ɪd/ sau /t,d/; /t/ sau âm vô thanh /p,k,f,s,ʃ,tʃ,θ/; /d/ còn lại), -s/-es (/ɪz/ sau /s,z,ʃ,ʒ,tʃ,dʒ/; /s/ sau vô thanh; /z/ còn lại), trọng âm theo hậu tố, đọc kỹ từ khóa NOT/EXCEPT/OPPOSITE vs CLOSEST.',
        '- Khi có hình ảnh đồ thị/hình học/bảng biến thiên/sơ đồ mạch đính kèm, đọc thật kỹ từng con số trên trục tọa độ, điểm cực trị, tiệm cận và ký hiệu trên hình trước khi tính.',
        '- Luôn trả về DUY NHẤT JSON hợp lệ đúng định dạng yêu cầu, không markdown fence.'
    ].join('\n');

    /* ================= 2. HTML / MATHJAX / IMAGE NORMALIZERS ================= */
    function normalizeKeyStr(s) {
        return String(s || '').toLowerCase()
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function extractImagesFromHtml(html) {
        const urls = [];
        if (!html || typeof html !== 'string') return urls;
        const rx = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
        let m;
        while ((m = rx.exec(html)) !== null) {
            const u = String(m[1] || '').trim();
            if (!u || /^data:image\/svg/i.test(u)) continue;
            // Skip tiny latex gif URLs only if their alt already holds the formula; keep real diagrams/photos!
            if (/(codecogs\.com\/gif\.latex|pdfquizextract\/gif\.latex)/i.test(u)) continue;
            if (!urls.includes(u)) urls.push(u);
        }
        return urls;
    }

    function htmlToCleanMathText(html) {
        if (!html) return '';
        let s = String(html);
        // Recover LaTeX embedded in codecogs / pdfquizextract img URLs!
        s = s.replace(/<img\b[^>]*\bsrc\s*=\s*["'][^"']*(?:gif\.latex\?|katex\/\?)([^"']+)["'][^>]*>/gi, (_, enc) => {
            try { return ' $' + decodeURIComponent(enc) + '$ '; } catch (e) { return ' ' + enc + ' '; }
        });
        // Preserve <u> underlined text for English pronunciation/error questions as [text]
        s = s.replace(/<u>([\s\S]*?)<\/u>/gi, (_, inner) => {
            const c = inner.replace(/<[^>]+>/g, '').trim();
            return c ? `[${c}]` : '';
        });
        // Convert <br>, </p>, </tr>, </div> to newlines
        s = s.replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(p|div|li|tr)>/gi, '\n')
            .replace(/<\/t[dh]>/gi, ' | ')
            .replace(/<[^>]+>/g, ' ');
        // Decode common HTML entities
        s = s.replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>')
            .replace(/&quot;/gi, '"')
            .replace(/&#39;|&apos;/gi, "'")
            .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
        return s.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    }

    /* Extract 100% lossless LaTeX from live DOM nodes even after MathJax 2 rendered HTML-CSS/SVG! */
    function domElementToCleanMathText(el) {
        if (!el) return '';
        try {
            const clone = el.cloneNode(true);
            // Replace MathJax hidden <script type="math/tex"> with inline $...$ and remove MathJax visual preview spans
            clone.querySelectorAll('.MathJax, .MathJax_Preview, .MathJax_Display, .MJX_Assistive_MathML, .mjx-chtml, mjx-assistive-mml').forEach(n => n.remove());
            clone.querySelectorAll('script[type^="math/tex"]').forEach(sc => {
                const tex = (sc.textContent || '').trim();
                const rep = document.createTextNode(tex ? ` $${tex}$ ` : '');
                sc.replaceWith(rep);
            });
            // KaTeX annotation fallback
            clone.querySelectorAll('.katex').forEach(kn => {
                const ann = kn.querySelector('annotation[encoding="application/x-tex"]');
                if (ann && ann.textContent) {
                    kn.replaceWith(document.createTextNode(` $${ann.textContent.trim()}$ `));
                }
            });
            return htmlToCleanMathText(clone.innerHTML);
        } catch (e) {
            return String(el.innerText || el.textContent || '').trim();
        }
    }

    function cleanOptionList(opts = []) {
        const list = (opts || []).map(o => String(o ?? '').trim());
        const hasPairedBare = list.some(o => /^A\s+\S/.test(o)) && list.some(o => /^B\s+\S/.test(o));
        return list.map(o => {
            let out = o.replace(/^[A-H]\s*[.:)\]]\s*/, '');
            if (hasPairedBare) out = out.replace(/^[A-H]\s+/, '');
            return out.trim();
        });
    }

    /* ================= 3. MULTI-PROVIDER AI ENGINE (ALL 6 YANZKHAN PROVIDERS) ================= */
    function detectProvider(apiKey) {
        const k = String(apiKey || '').trim();
        const cfg = VNEDU.featureConfigs?.aiProvider;
        if (k.startsWith('AIza')) return 'gemini';
        if (k.startsWith('gsk_')) return 'groq';
        if (k.startsWith('sk-or-')) return 'openrouter';
        if (k.startsWith('csk-')) return 'cerebras';
        if (k.startsWith('nvapi-')) return 'nvidia';
        if (k.startsWith('sk-')) return (cfg && cfg !== 'auto') ? cfg : 'deepseek';
        return (cfg && cfg !== 'auto') ? cfg : 'gemini';
    }

    function inferMimeFromUrl(url, rawContentType = '', fallback = 'image/jpeg') {
        const ct = String(rawContentType || '').split(';')[0].trim().toLowerCase();
        if (ct && !/^(application\/octet-stream|binary\/octet-stream|text\/plain|text\/html)$/.test(ct)) {
            return ct;
        }
        const u = String(url || '').toLowerCase();
        if (/\.png(\?|$)/.test(u)) return 'image/png';
        if (/\.jpe?g(\?|$)/.test(u)) return 'image/jpeg';
        if (/\.webp(\?|$)/.test(u)) return 'image/webp';
        if (/\.gif(\?|$)/.test(u)) return 'image/gif';
        if (/\.mp3(\?|$)/.test(u)) return 'audio/mpeg';
        if (/\.wav(\?|$)/.test(u)) return 'audio/wav';
        if (/\.ogg(\?|$)/.test(u)) return 'audio/ogg';
        if (/\.m4a(\?|$)/.test(u)) return 'audio/mp4';
        return fallback;
    }

    function resolveAbsoluteUrl(url) {
        const raw = String(url || '').trim();
        if (!raw) return '';
        if (/^data:/i.test(raw)) return raw;
        if (/^https?:\/\//i.test(raw)) return raw;
        try {
            if (typeof location !== 'undefined' && /^https?:/i.test(location.protocol || '')) {
                return new URL(raw, location.href).href;
            }
        } catch (e) {}
        return raw;
    }

    async function fetchMediaBase64(url) {
        const absUrl = resolveAbsoluteUrl(url);
        if (!absUrl) return null;
        if (/^data:([^;]+);base64,(.+)$/i.test(absUrl)) {
            const m = /^data:([^;]+);base64,(.+)$/i.exec(absUrl);
            return { contentType: m[1], base64: m[2] };
        }
        if (mediaBase64Cache.has(absUrl)) return mediaBase64Cache.get(absUrl);
        try {
            const r = await VNEDU.net.requestExternal(absUrl, { method: 'GET', responseType: 'base64', timeoutMs: 14000, credentials: 'include' });
            if (r?.ok && r.base64) {
                const out = { base64: r.base64, contentType: inferMimeFromUrl(absUrl, r.contentType || '', 'image/png') };
                if (mediaBase64Cache.size >= 30) {
                    mediaBase64Cache.delete(mediaBase64Cache.keys().next().value);
                }
                mediaBase64Cache.set(absUrl, out);
                return out;
            }
        } catch (e) {}
        return null;
    }

    function stripReasoningTags(s) {
        return String(s || '')
            .replace(/<think>[\s\S]*?<\/think>/gi, '')
            .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
            .trim();
    }

    function extractJsonPayload(raw) {
        const cleaned = stripReasoningTags(raw).replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
        try {
            const direct = origJsonParse(cleaned);
            if (direct && typeof direct === 'object') return direct;
        } catch (e) {}
        const firstBrace = cleaned.indexOf('{');
        const lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            try {
                const sliced = origJsonParse(cleaned.slice(firstBrace, lastBrace + 1));
                if (sliced && typeof sliced === 'object') return sliced;
            } catch (e) {}
        }
        return null;
    }

    function promoteWorkingModel(provider, model) {
        // Never demote flagship reasoning models to weaker lite/8b models on a transient 429
        if (/lite|8b|instant|free$/i.test(model)) return;
        const cur = discoveredModelCache.get(provider) || [];
        discoveredModelCache.set(provider, [model, ...cur.filter(m => m !== model)]);
    }

    async function callGeminiApi(apiKey, prompt, expectJson = true, inlineParts = []) {
        const defaultModels = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'];
        const cached = discoveredModelCache.get('gemini') || [];
        const models = [...new Set([...cached, ...defaultModels])];

        for (const model of models) {
            let useJsonMime = expectJson;
            let useThinking = /^gemini-2\.5-/i.test(model);
            let retried429 = false;

            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    const parts = [...inlineParts, { text: prompt }];
                    const genConfig = { temperature: 0, maxOutputTokens: 4096 };
                    if (useJsonMime) genConfig.responseMimeType = 'application/json';
                    if (useThinking) genConfig.thinkingConfig = { thinkingBudget: 2048 };

                    const bodyObj = {
                        systemInstruction: { parts: [{ text: VNEDU_SYSTEM_INSTRUCTION }] },
                        contents: [{ role: 'user', parts }],
                        generationConfig: genConfig
                    };
                    const r = await VNEDU.net.requestExternal(
                        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
                        {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(bodyObj),
                            timeoutMs: 28000
                        }
                    );
                    if (r?.ok && r.text) {
                        const j = origJsonParse(r.text);
                        const respParts = j?.candidates?.[0]?.content?.parts || [];
                        const nonThought = respParts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('').trim();
                        const txt = nonThought || respParts.map(p => p.text || '').join('').trim();
                        if (txt) {
                            promoteWorkingModel('gemini', model);
                            lastUsedModelName = model;
                            lastAiError = '';
                            return txt;
                        }
                    } else if (r) {
                        lastAiError = `${model}: HTTP ${r.status} ${(r.text || r.error || '').slice(0, 140)}`;
                        if ((r.status === 429 || r.status === 503) && !retried429 && !/lite/i.test(model)) {
                            retried429 = true;
                            await VNEDU.delay(1200);
                            continue;
                        }
                        if (r.status === 400 && (useThinking || useJsonMime)) {
                            if (/thinking/i.test(r.text || '')) { useThinking = false; continue; }
                            if (/responseMimeType|json/i.test(r.text || '')) { useJsonMime = false; continue; }
                        }
                        if (r.status === 401 || r.status === 403) return null;
                    }
                } catch (e) {
                    lastAiError = `${model}: ${e?.message || e}`;
                }
                break;
            }
        }
        return null;
    }

    async function callOpenAiCompat(endpoint, apiKey, defaultModels, prompt, expectJson = true, providerTag = 'groq', imageDataUrls = []) {
        const cached = discoveredModelCache.get(providerTag) || [];
        const models = [...new Set([...cached, ...defaultModels])];
        const hasImages = Array.isArray(imageDataUrls) && imageDataUrls.length > 0;
        const userContent = hasImages
            ? [{ type: 'text', text: prompt }, ...imageDataUrls.map(u => ({ type: 'image_url', image_url: { url: u } }))]
            : prompt;

        for (const model of models) {
            let wantJson = expectJson && !/deepseek-r1|deepseek-reasoner|gemma/i.test(model);
            let useSys = !/gemma/i.test(model);
            let retried429 = false;

            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    const messages = useSys
                        ? [{ role: 'system', content: VNEDU_SYSTEM_INSTRUCTION }, { role: 'user', content: userContent }]
                        : [{ role: 'user', content: userContent }];
                    const bodyObj = { model, messages, temperature: 0 };
                    if (wantJson) bodyObj.response_format = { type: 'json_object' };
                    const headers = {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${apiKey}`
                    };
                    if (providerTag === 'openrouter') {
                        headers['HTTP-Referer'] = 'https://lms.vnedu.vn';
                        headers['X-Title'] = 'YANZVNEDU';
                    }
                    const r = await VNEDU.net.requestExternal(endpoint, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify(bodyObj),
                        timeoutMs: 28000
                    });
                    if (r?.ok && r.text) {
                        const j = origJsonParse(r.text);
                        const txt = String(j?.choices?.[0]?.message?.content || '').trim();
                        if (txt) {
                            promoteWorkingModel(providerTag, model);
                            lastUsedModelName = model;
                            lastAiError = '';
                            return txt;
                        }
                    } else if (r) {
                        lastAiError = `${model}: HTTP ${r.status} ${(r.text || r.error || '').slice(0, 140)}`;
                        if ((r.status === 429 || r.status === 503) && !retried429 && !/8b|instant/i.test(model)) {
                            retried429 = true;
                            await VNEDU.delay(1100);
                            continue;
                        }
                        if (r.status === 400 && (wantJson || useSys)) {
                            if (/system/i.test(r.text || '')) { useSys = false; continue; }
                            if (/response_format|json/i.test(r.text || '')) { wantJson = false; continue; }
                        }
                        if (r.status === 401 || r.status === 403) return null;
                    }
                } catch (e) {
                    lastAiError = `${model}: ${e?.message || e}`;
                }
                break;
            }
        }
        return null;
    }

    async function callAiRaw(prompt, inlineParts = [], imageDataUrls = []) {
        const apiKey = (VNEDU.featureConfigs?.apiKey || '').trim();
        if (!apiKey) { lastAiError = 'Chưa nhập API Key AI'; return null; }
        const provider = detectProvider(apiKey);
        const hasImgs = Array.isArray(imageDataUrls) && imageDataUrls.length > 0;

        if (provider === 'gemini') {
            return await callGeminiApi(apiKey, prompt, true, inlineParts);
        }
        if (provider === 'groq') {
            const models = hasImgs
                ? ['meta-llama/llama-4-maverick-17b-128e-instruct', 'meta-llama/llama-4-scout-17b-16e-instruct', 'llama-3.3-70b-versatile']
                : ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'meta-llama/llama-4-maverick-17b-128e-instruct', 'llama-3.1-8b-instant'];
            return await callOpenAiCompat('https://api.groq.com/openai/v1/chat/completions', apiKey, models, prompt, true, 'groq', imageDataUrls);
        }
        if (provider === 'deepseek') {
            return await callOpenAiCompat('https://api.deepseek.com/chat/completions', apiKey, ['deepseek-reasoner', 'deepseek-chat'], prompt, true, 'deepseek', imageDataUrls);
        }
        if (provider === 'cerebras') {
            return await callOpenAiCompat('https://api.cerebras.ai/v1/chat/completions', apiKey, ['qwen-3-32b', 'llama-3.3-70b'], prompt, true, 'cerebras', imageDataUrls);
        }
        if (provider === 'nvidia') {
            return await callOpenAiCompat('https://integrate.api.nvidia.com/v1/chat/completions', apiKey, ['deepseek-ai/deepseek-r1', 'qwen/qwen3-235b-a22b', 'meta/llama-3.3-70b-instruct'], prompt, true, 'nvidia', imageDataUrls);
        }
        return await callOpenAiCompat('https://openrouter.ai/api/v1/chat/completions', apiKey, [
            'deepseek/deepseek-r1:free',
            'qwen/qwen3-235b-a22b:free',
            'meta-llama/llama-3.3-70b-instruct:free',
            'google/gemma-3-27b-it:free',
            'openrouter/free'
        ], prompt, true, 'openrouter', imageDataUrls);
    }

    async function testAiKey() {
        const apiKey = (VNEDU.featureConfigs?.apiKey || '').trim();
        if (!apiKey) return { ok: false, error: 'Chưa nhập API Key!' };
        const raw = await callAiRaw('Reply ONLY raw JSON: {"answer":"OK"}');
        if (raw && raw.toUpperCase().includes('OK')) {
            return { ok: true, provider: detectProvider(apiKey), model: lastUsedModelName };
        }
        return { ok: false, error: lastAiError || 'Không nhận được phản hồi hợp lệ từ AI.' };
    }

    /* ================= 4. UNIVERSAL QUESTION SOLVER (ALL 9 VNEDU TYPES + 2-PASS VERIFY) ================= */
    function resolveSingleOption(rawAns, options = [], chosenIndex = null) {
        const cleanOpts = cleanOptionList(options);
        if (cleanOpts.length === 0) return { answer: String(rawAns || '').trim(), index: -1 };
        const ans = String(rawAns || '').trim();
        // True/False check
        if (cleanOpts.length === 2 && cleanOpts.some(o => /^(true|đúng)$/i.test(o)) && cleanOpts.some(o => /^(false|sai)$/i.test(o))) {
            const lo = ans.toLowerCase();
            if (/^(true|đúng|yes|1|t)$/i.test(lo)) {
                const idx = cleanOpts.findIndex(o => /^(true|đúng)$/i.test(o));
                return { answer: cleanOpts[idx], index: idx };
            }
            if (/^(false|sai|no|0|f)$/i.test(lo)) {
                const idx = cleanOpts.findIndex(o => /^(false|sai)$/i.test(o));
                return { answer: cleanOpts[idx], index: idx };
            }
        }
        // 1. Exact text match (before letter mapping so English "a" never hits Option A)
        const stripped = ans.replace(/^[A-H]\s*[.:)\]]\s*/, '').trim();
        const exactIdx = cleanOpts.findIndex(o => o.toLowerCase() === stripped.toLowerCase());
        if (exactIdx >= 0) return { answer: cleanOpts[exactIdx], index: exactIdx };
        // 2. Mathematical numeric equivalence match (\frac{1}{2} == 0.5 == 0,5)
        if (VNEDU.mathCas?.areMathEquivalent) {
            const mathIdx = cleanOpts.findIndex(o => VNEDU.mathCas.areMathEquivalent(o, stripped));
            if (mathIdx >= 0) return { answer: cleanOpts[mathIdx], index: mathIdx };
        }
        // 3. Valid 0-based index from AI
        if (typeof chosenIndex === 'number' && Number.isInteger(chosenIndex) && chosenIndex >= 0 && chosenIndex < cleanOpts.length) {
            return { answer: cleanOpts[chosenIndex], index: chosenIndex };
        }
        // 4. Letter A/B/C/D
        const mLet = /^([A-Ha-h])\.?$/.exec(ans);
        if (mLet) {
            const idx = mLet[1].toUpperCase().charCodeAt(0) - 65;
            if (cleanOpts[idx] !== undefined) return { answer: cleanOpts[idx], index: idx };
        }
        return { answer: ans, index: -1 };
    }

    function detectSubjectContext(qText) {
        const hint = VNEDU.featureConfigs?.subjectHint || 'auto';
        if (hint !== 'auto') return hint;
        const src = `${VNEDU.state.activeSubject || ''} ${VNEDU.state.activeCourseName || ''} ${qText || ''}`.toLowerCase();
        if (/toán|hàm số|đạo hàm|tích phân|nguyên hàm|oxyz|vectơ|xác suất|tiệm cận|cực trị|logarit|\\frac|\\int/i.test(src)) return 'toan';
        if (/vật l[íý]|điện xoay chiều|dao động|sóng|quang học|hạt nhân|nhiệt học|từ trường|cường độ dòng/i.test(src)) return 'ly';
        if (/hóa học|este|este|amin|polime|kim loại|phản ứng|mol|dung dịch|oxi hóa/i.test(src)) return 'hoa';
        if (/tiếng anh|ngoại ngữ|pronounc|stress pattern|underlined part|choose the best|passage/i.test(src)) return 'anh';
        if (/sinh học|gen|adn|arn|nhiễm sắc thể|di truyền|tiến hóa|sinh thái/i.test(src)) return 'sinh';
        return 'general';
    }

    async function solveQuestion(spec) {
        // spec: { id, type, stem, groupDesc, options, rows, cols, col1, col2, blanks, dragItems, imageUrls, audioUrl }
        const qId = spec.id ? String(spec.id) : '';
        const qType = String(spec.type || 'single_choice').toLowerCase();
        const stem = String(spec.stem || '').trim();
        const groupDesc = String(spec.groupDesc || '').trim();
        const fullStem = groupDesc && !stem.includes(groupDesc.slice(0, 40))
            ? `[Ngữ liệu / Đề chung]:\n${groupDesc}\n\n[Câu hỏi]:\n${stem}`
            : stem;
        const cleanOpts = cleanOptionList(spec.options || []);

        // Tier 0: Exact ground truth captured from API / DAP_AN / Storyline (matches both raw id & id_<index>)
        const baseQId = qId ? qId.replace(/_\d+$/, '') : '';
        const gt = (qId && VNEDU.state.groundTruth.get(qId)) ||
            (baseQId && VNEDU.state.groundTruth.get(baseQId)) ||
            (stem && VNEDU.state.groundTruth.get(normalizeKeyStr(stem)));
        if (gt !== undefined && gt !== null && gt !== '') {
            const resolved = (qType === 'single_choice' || qType === 'true_false')
                ? resolveSingleOption(gt, cleanOpts)
                : { answer: gt, index: -1 };
            const meta = {
                id: qId, type: qType, answer: resolved.answer, index: resolved.index,
                tier: 'Tier 0 (Key Gốc 100%)', reason: `Khớp chính xác đáp án gốc hệ thống: ${JSON.stringify(resolved.answer)}`
            };
            if (qId) VNEDU.state.solvedMeta.set(qId, meta);
            VNEDU.events.emit('questionSolved', meta);
            return meta;
        }

        // Tier 1: Local Math CAS 0ms (exact pure math expressions / definite integrals)
        if ((qType === 'single_choice' || qType === 'free_text') && VNEDU.mathCas?.trySolveLocalMath && (!spec.imageUrls || spec.imageUrls.length === 0)) {
            const cas = VNEDU.mathCas.trySolveLocalMath(fullStem, cleanOpts);
            if (cas && cas.answer) {
                const meta = { id: qId, type: qType, answer: cas.answer, index: cas.index ?? -1, tier: cas.tier, reason: cas.reason };
                if (qId) VNEDU.state.solvedMeta.set(qId, meta);
                VNEDU.events.emit('questionSolved', meta);
                return meta;
            }
        }

        // Tier 2: Multi-AI Vision/Thinking + 2-Pass Independent Verification
        const apiKey = (VNEDU.featureConfigs?.apiKey || '').trim();
        if (!apiKey) {
            VNEDU.toast('⚠️ Chưa nhập API Key AI trong tab Cài đặt (SCORM Toán vẫn chạy Tier 0 không cần key)', 2800);
            return null;
        }

        const provider = detectProvider(apiKey);
        const inlineParts = [];
        const imageDataUrls = [];
        const imgUrls = Array.isArray(spec.imageUrls) ? spec.imageUrls.slice(0, 5) : [];
        if (imgUrls.length > 0) {
            const loaded = await Promise.all(imgUrls.map(u => fetchMediaBase64(u)));
            for (const m of loaded) {
                if (!m?.base64) continue;
                if (provider === 'gemini') {
                    inlineParts.push({ inlineData: { mimeType: m.contentType || 'image/png', data: m.base64 } });
                } else {
                    imageDataUrls.push(`data:${m.contentType || 'image/png'};base64,${m.base64}`);
                }
            }
        }
        if (spec.audioUrl) {
            const aud = await fetchMediaBase64(spec.audioUrl);
            if (aud?.base64 && provider === 'gemini') {
                inlineParts.push({ inlineData: { mimeType: aud.contentType || 'audio/mpeg', data: aud.base64 } });
            }
        }

        const subj = detectSubjectContext(fullStem);
        const subjTag = subj === 'toan' ? 'Môn TOÁN THPT (CTGDPT 2018)'
            : subj === 'ly' ? 'Môn VẬT LÍ THPT'
            : subj === 'hoa' ? 'Môn HÓA HỌC THPT'
            : subj === 'anh' ? 'Môn TIẾNG ANH THPT'
            : subj === 'sinh' ? 'Môn SINH HỌC THPT'
            : 'Môn học THPT Việt Nam';

        let prompt = '';
        let jsonSpec = '';
        if (qType === 'table') {
            const rows = spec.rows || [];
            const cols = spec.cols || ['Đúng', 'Sai'];
            const colsFmt = cols.map((c, i) => `${i}: ${c}`).join(' | ');
            const rowsFmt = rows.map((r, i) => `Ý ${i} (${String.fromCharCode(97 + i)}): ${r}`).join('\n');
            jsonSpec = '{"reason": "chứng minh chi tiết từng ý a, b, c, d", "rows": [0, 1, 0, 1]}';
            prompt = `[${subjTag}] Dạng ĐÚNG-SAI / BẢNG MA TRẬN.\nĐề bài:\n${fullStem}\n\nCác cột lựa chọn (chỉ số 0-based): ${colsFmt}\nCác ý cần xét:\n${rowsFmt}\n\nYêu cầu: Độc lập kiểm tra từng ý một trong "reason", sau đó trả về mảng "rows" có đúng ${rows.length} phần tử là chỉ số cột (0..${cols.length - 1}) cho từng ý.\nChỉ trả về JSON thuần đúng mẫu ${jsonSpec}.`;
        } else if (qType === 'multiple_choice') {
            const optsFmt = cleanOpts.map((o, i) => `${i} (${String.fromCharCode(65 + i)}). ${o}`).join('\n');
            jsonSpec = '{"reason": "phân tích từng phương án", "indices": [0, 2], "answers": ["opt1", "opt2"]}';
            prompt = `[${subjTag}] Dạng CHỌN NHIỀU ĐÁP ÁN ĐÚNG.\nĐề bài:\n${fullStem}\n\nCác phương án:\n${optsFmt}\n\nYêu cầu: Xét từng phương án trong "reason", trả về mảng chỉ số 0-based "indices" của TẤT CẢ các phương án đúng.\nChỉ trả về JSON thuần đúng mẫu ${jsonSpec}.`;
        } else if (qType === 'matching') {
            const c1 = (spec.col1 || []).map((x, i) => `${i}: ${x}`).join('\n');
            const c2 = (spec.col2 || []).map((x, i) => `${i}: ${x}`).join('\n');
            jsonSpec = '{"reason": "ghép từng cặp", "pairs": [[0, 1], [1, 0]]}';
            prompt = `[${subjTag}] Dạng NỐI CỘT (Matching).\nĐề bài:\n${fullStem}\n\nCột 1 (0-based):\n${c1}\n\nCột 2 (0-based):\n${c2}\n\nYêu cầu: Nối mỗi mục ở Cột 1 với đúng mục tương ứng ở Cột 2. Trả về mảng "pairs" dạng [[col1Idx, col2Idx], ...].\nChỉ trả về JSON thuần đúng mẫu ${jsonSpec}.`;
        } else if (qType === 'select_missing_word') {
            const bDesc = (spec.blanks || []).map(b =>
                b.options?.length ? `Ô "${b.char}": chọn trong [${b.options.join(' | ')}]` : `Ô "${b.char}": điền từ/số chính xác`
            ).join('\n');
            jsonSpec = '{"reason": "phân tích từng chỗ trống", "blanks": {"a": "giá trị 1", "b": "giá trị 2"}}';
            prompt = `[${subjTag}] Dạng ĐIỀN KHUYẾT / CHỌN TỪ VÀO CHỖ TRỐNG ({a}, {b}...).\nĐề bài:\n${fullStem}\n\nDanh sách chỗ trống:\n${bDesc}\n\nYêu cầu: Điền chính xác từng ô theo đúng khóa chữ cái ("a", "b"...). Nếu có danh sách chọn sẵn, phải chọn khớp nguyên văn.\nChỉ trả về JSON thuần đúng mẫu ${jsonSpec}.`;
        } else if (qType === 'drag_drop') {
            const zonesFmt = (spec.dropZones || []).map(z => `Vị trí no="${z.no}" (ký hiệu ${z.char})`).join(', ');
            const itemsFmt = (spec.dragItems || []).map(it => `no="${it.no}": "${it.text}"`).join(' | ');
            jsonSpec = '{"reason": "phân tích vị trí kéo thả", "drops": {"0": "nội dung thẻ", "1": "nội dung thẻ"}}';
            prompt = `[${subjTag}] Dạng KÉO THẢ VÀO CHỖ TRỐNG.\nĐề bài:\n${fullStem}\n\nCác ô thả: ${zonesFmt}\nCác thẻ kéo sẵn: ${itemsFmt}\n\nYêu cầu: Ghép nguyên văn nội dung thẻ vào đúng khóa "no" của ô thả.\nChỉ trả về JSON thuần đúng mẫu ${jsonSpec}.`;
        } else if (qType === 'free_text') {
            const dec = VNEDU.mathCas?.detectRoundingDecimals?.(fullStem);
            const roundNote = dec !== null ? `\nLƯU Ý LÀM TRÒN BẮT BUỘC: Làm tròn đến ${dec} chữ số thập phân (dùng dấu phẩy "," cho số thập phân tiếng Việt nếu có phần thập phân).` : '\nNếu kết quả là số thập phân Toán/Lý/Hóa Việt Nam, dùng dấu phẩy "," (vd: 0,25 hoặc 16,76). Chỉ ghi duy nhất giá trị kết quả ngắn gọn vào "answer", không ghi kèm đơn vị hay chữ thừa.';
            jsonSpec = '{"reason": "giải chi tiết từng bước và kiểm tra lại số liệu", "answer": "giá trị ngắn gọn"}';
            prompt = `[${subjTag}] Dạng TRẢ LỜI NGẮN (CTGDPT 2018).\nĐề bài:\n${fullStem}${roundNote}\nChỉ trả về JSON thuần đúng mẫu ${jsonSpec}.`;
        } else if (qType === 'essay') {
            jsonSpec = '{"reason": "tóm tắt hướng giải", "answer": "bài giải tự luận hoàn chỉnh, trình bày rõ ràng từng bước"}';
            prompt = `[${subjTag}] Dạng TỰ LUẬN.\nĐề bài:\n${fullStem}\n\nYêu cầu: Viết lời giải tự luận đầy đủ, chính xác, trình bày sạch đẹp từng bước trong trường "answer".\nChỉ trả về JSON thuần đúng mẫu ${jsonSpec}.`;
        } else {
            const optsFmt = cleanOpts.map((o, i) => `${i} (${String.fromCharCode(65 + i)}). ${o}`).join('\n');
            jsonSpec = '{"reason": "giải chi tiết từng bước và loại trừ phương án nhiễu", "index": 0, "answer": "nội dung phương án đúng"}';
            prompt = `[${subjTag}] Dạng TRẮC NGHIỆM 1 ĐÁP ÁN ĐÚNG.\nĐề bài:\n${fullStem}\n\nCác phương án:\n${optsFmt}\n\nYêu cầu: Giải cẩn thận trong "reason" rồi trả về chỉ số 0-based "index" và nguyên văn "answer" (không ghi A./B./C./D.).\nChỉ trả về JSON thuần đúng mẫu ${jsonSpec}.`;
        }

        const shouldVerify = VNEDU.features.doubleCheck !== false &&
            VNEDU.featureConfigs?.questionMode !== 'turbo' &&
            (VNEDU.isLiveOrigin || VNEDU.state._enableVerifyForTest === true);

        const raw1 = await callAiRaw(prompt, inlineParts, imageDataUrls);
        if (!raw1) return null;
        let parsed = extractJsonPayload(raw1);
        if (!parsed) parsed = { answer: stripReasoningTags(raw1), reason: '' };

        // Independent 2-pass self-verification (catches sign errors, algebra slips, wrong rounding, wrong Đúng/Sai sub-item!)
        if (shouldVerify && qType !== 'essay' && qType !== 'rating_star') {
            const draftSummary = JSON.stringify(parsed).slice(0, 420);
            const vPrompt = `${prompt}\n\nKIỂM TRA ĐỘC LẬP (LƯỢT 2): Một đáp án nháp là ${draftSummary}.\nHãy TỰ GIẢI LẠI TỪ ĐẦU không tin tưởng đáp án nháp! Kiểm tra cực kỹ: dấu +/-, tập xác định, đạo hàm/tích phân, công thức Oxyz/xác suất, đọc lại đồ thị/hình ảnh, làm tròn số, từng ý Đúng/Sai a-b-c-d, từ khóa KHÔNG/NGOẠI TRỪ. Nếu nháp có bất kỳ lỗi nào hãy sửa ngay và trả về JSON chuẩn; nếu chắc chắn 100% đúng hãy xác nhận lại bằng JSON.`;
            const raw2 = await callAiRaw(vPrompt, inlineParts, imageDataUrls);
            const p2 = raw2 ? extractJsonPayload(raw2) : null;
            if (p2 && typeof p2 === 'object') {
                parsed = p2;
            }
        }

        const reason = typeof parsed.reason === 'string' ? parsed.reason.trim() : '';
        let meta = {
            id: qId,
            type: qType,
            tier: lastUsedModelName ? `Tier 2 (${lastUsedModelName})` : 'Tier 2 (AI)',
            reason,
            answer: ''
        };

        if (qType === 'table') {
            const rowsLen = (spec.rows || []).length;
            const colsLen = (spec.cols || ['Đúng', 'Sai']).length;
            const arr = Array.isArray(parsed.rows) ? parsed.rows.map(v => {
                if (typeof v === 'number' && v >= 0 && v < colsLen) return v;
                const s = String(v || '').toLowerCase();
                if (/^(true|đúng|đ|1|d)$/.test(s)) return (spec.cols || []).findIndex(c => /đúng|true/i.test(c));
                if (/^(false|sai|s|0)$/.test(s)) return (spec.cols || []).findIndex(c => /sai|false/i.test(c));
                return 0;
            }) : [];
            meta.rows = arr.slice(0, rowsLen);
            meta.answer = meta.rows.map((ci, ri) => `${String.fromCharCode(97 + ri)}:${(spec.cols || ['Đúng', 'Sai'])[ci] ?? ci}`).join(' | ');
        } else if (qType === 'multiple_choice') {
            let indices = Array.isArray(parsed.indices)
                ? parsed.indices.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < cleanOpts.length)
                : [];
            if (indices.length === 0 && Array.isArray(parsed.answers)) {
                indices = parsed.answers.map(a => resolveSingleOption(a, cleanOpts).index).filter(i => i >= 0);
            }
            meta.indices = [...new Set(indices)].sort((a, b) => a - b);
            meta.answer = meta.indices.map(i => `${String.fromCharCode(65 + i)}. ${cleanOpts[i]}`).join(' ; ');
        } else if (qType === 'matching') {
            meta.pairs = Array.isArray(parsed.pairs) ? parsed.pairs : [];
            meta.answer = meta.pairs.map(p => `${p[0] + 1}↔${p[1] + 1}`).join(', ');
        } else if (qType === 'select_missing_word') {
            meta.blanks = (parsed.blanks && typeof parsed.blanks === 'object') ? parsed.blanks : {};
            meta.answer = Object.entries(meta.blanks).map(([k, v]) => `${k}=${v}`).join(' | ');
        } else if (qType === 'drag_drop') {
            meta.drops = (parsed.drops && typeof parsed.drops === 'object') ? parsed.drops : {};
            meta.answer = Object.entries(meta.drops).map(([k, v]) => `${k}:${v}`).join(' | ');
        } else if (qType === 'free_text' || qType === 'essay') {
            let ans = String(parsed.answer ?? '').trim();
            if (qType === 'free_text' && subj === 'toan') {
                // Clean surrounding $ or trailing punctuation while keeping Vietnamese comma decimals
                ans = ans.replace(/^\$+|\$+$/g, '').trim();
            }
            meta.answer = ans;
        } else {
            const rawAns = Array.isArray(parsed.answer) ? parsed.answer[0] : parsed.answer;
            const aiIdx = (typeof parsed.index === 'number' && Number.isInteger(parsed.index)) ? parsed.index : null;
            const res = resolveSingleOption(rawAns, cleanOpts, aiIdx);
            meta.answer = res.answer;
            meta.index = res.index;
        }

        VNEDU.appendLog(`[AI ${lastUsedModelName || provider}] (${qType}) "${stem.slice(0, 48)}" -> ${meta.answer}`);
        if (qId) VNEDU.state.solvedMeta.set(qId, meta);
        VNEDU.events.emit('questionSolved', meta);
        return meta;
    }

    /* ================= 5. VNEDU LMS PACKET SNIFFER (startBaiThi / Study / Course / DAP_AN) ================= */
    function ingestVneduPacket(url, data) {
        if (!data || typeof data !== 'object') return;
        const u = String(url || '');

        try {
            // 1. Capture user/token/course metadata
            const d = data.data || data;
            if (d?.jwtToken) VNEDU.state.jwtToken = String(d.jwtToken);
            if (d?.user?.id || d?.student_id) VNEDU.state.userId = String(d.user?.id || d.student_id);

            // 2. Course outline (/service/course/enjoin)
            if (u.includes('/service/course/enjoin') || (d?.course && (d?.courseHoclieus || d?.courseFolder))) {
                if (d.course?.id) VNEDU.state.courseId = String(d.course.id);
                if (d.course?.name) VNEDU.state.activeCourseName = String(d.course.name);
                if (d.course?.mon_hoc_name || d.course?.subject_name) VNEDU.state.activeSubject = String(d.course.mon_hoc_name || d.course.subject_name);
                const units = [];
                const seenUnit = new Set();
                (function walkUnits(obj) {
                    if (!obj || typeof obj !== 'object') return;
                    if (Array.isArray(obj)) { obj.forEach(walkUnits); return; }
                    if (obj.module_id && (obj.id || obj.hoc_lieu_id || obj.course_module_id)) {
                        const uid = String(obj.id || obj.hoc_lieu_id || obj.instance || '');
                        const cmId = String(obj.course_module_id || obj.cm_id || (obj.instance ? obj.id : '') || '');
                        const key = `${uid}:${cmId}`;
                        if (!seenUnit.has(key)) {
                            seenUnit.add(key);
                            units.push({
                                id: uid,
                                courseModuleId: cmId || uid,
                                moduleId: String(obj.module_id),
                                name: String(obj.name || obj.title || ''),
                                completeState: Number(obj.complete_state || 0)
                            });
                        }
                    }
                    Object.values(obj).forEach(walkUnits);
                })(d.courseHoclieus || d.courseFolder || d.sections || []);
                if (units.length > 0) VNEDU.state.courseUnits = units;
            }

            // 3. Unit info (/service/study/getNhiemVuStudyInformation)
            if (u.includes('getNhiemVuStudyInformation') && d?.courseModule) {
                const cm = d.courseModule;
                if (cm.course_id) VNEDU.state.courseId = String(cm.course_id);
                if (cm.id) VNEDU.state.courseModuleId = String(cm.id);
                if (cm.module_id) VNEDU.state.moduleId = String(cm.module_id);
                if (cm.name) VNEDU.state.activeUnitTitle = String(cm.name);
                if (d.hocLieu?.id) VNEDU.state.itemId = String(d.hocLieu.id);
                if (d.hocLieu?.title && !VNEDU.state.activeUnitTitle) VNEDU.state.activeUnitTitle = String(d.hocLieu.title);
                if (d.hocLieu?.path) {
                    VNEDU.state.activeScormMeta = Object.assign({}, VNEDU.state.activeScormMeta || {}, {
                        scormPath: String(d.hocLieu.path).replace(/^\/+/, ''),
                        indexPath: String(d.hocLieu.index_path || 'index_lms.html'),
                        scormVersion: String(d.hocLieu.version || VNEDU.state.activeScormMeta?.scormVersion || '2004 4th Edition')
                    });
                }
            }

            // 4. Native Video Lesson (module_id = 6)
            if (u.includes('lessonVideo/study') && d?.lessonVideo) {
                VNEDU.state.moduleId = '6';
                VNEDU.state.itemId = String(d.lessonVideo.id || VNEDU.state.itemId || '');
                VNEDU.state.activeVideoMeta = {
                    type: 'native_video',
                    lessonVideoId: String(d.lessonVideo.id || ''),
                    title: d.lessonVideo.title || d.lessonVideo.name || '',
                    isSeekVideo: Number(d.lessonVideo.is_seek_video ?? 0),
                    timeSuspend: Number(d.timeSuspend?.time_suspend || 0),
                    questions: (function () {
                        try { return d.lessonVideo.question ? origJsonParse(d.lessonVideo.question) : []; } catch (e) { return []; }
                    })()
                };
                VNEDU.state.lastEngine = 'vnEdu Video (Module 6)';
                VNEDU.events.emit('mediaUnitLoaded', VNEDU.state.activeVideoMeta);
            }

            // 5. Embed Video Lesson (module_id = 12)
            if (u.includes('lessonVideoEmbed/study') && d?.lessonVideoEmbed) {
                VNEDU.state.moduleId = '12';
                VNEDU.state.itemId = String(d.lessonVideoEmbed.id || VNEDU.state.itemId || '');
                VNEDU.state.activeVideoMeta = {
                    type: 'embed_video',
                    lessonVideoEmbedId: String(d.lessonVideoEmbed.id || ''),
                    linkIframe: String(d.lessonVideoEmbed.link_iframe || ''),
                    typeVideo: Number(d.lessonVideoEmbed.type_video || 0)
                };
                VNEDU.state.lastEngine = 'vnEdu Video Embed (Module 12)';
                VNEDU.events.emit('mediaUnitLoaded', VNEDU.state.activeVideoMeta);
            }

            // 6. Audio Lesson (module_id = 23)
            if (u.includes('lessonAudio/study') && d?.lessonAudio) {
                VNEDU.state.moduleId = '23';
                VNEDU.state.itemId = String(d.lessonAudio.id || VNEDU.state.itemId || '');
                VNEDU.state.activeAudioMeta = { lessonAudioId: String(d.lessonAudio.id || ''), fileUrl: d.lessonAudio.file_url || '' };
                VNEDU.state.lastEngine = 'vnEdu Audio (Module 23)';
                VNEDU.events.emit('mediaUnitLoaded', VNEDU.state.activeAudioMeta);
            }

            // 7. Presentation / PDF (module_id = 3)
            if (u.includes('lessonPresentation/study') && d) {
                VNEDU.state.moduleId = '3';
                VNEDU.state.activePresentationMeta = {
                    type: 'presentation',
                    itemId: String(d.lessonPresentation?.id || VNEDU.state.itemId || ''),
                    fileExt: String(d.lessonPresentation?.file_extension || ''),
                    totalPage: Number(d.lessonPresentation?.total_page || d.totalPage || 10)
                };
                VNEDU.state.lastEngine = 'vnEdu Slide/PDF (Module 3)';
                VNEDU.events.emit('mediaUnitLoaded', VNEDU.state.activePresentationMeta);
            }

            // 8. Free Document (module_id = 7)
            if (u.includes('lessonFree/study') && d) {
                VNEDU.state.moduleId = '7';
                VNEDU.state.activeFreeMeta = { type: 'free_doc', itemId: String(d.lessonFree?.id || VNEDU.state.itemId || '') };
                VNEDU.state.lastEngine = 'vnEdu Tài liệu (Module 7)';
                VNEDU.events.emit('mediaUnitLoaded', VNEDU.state.activeFreeMeta);
            }

            // 9. SCORM Lesson (module_id = 5)
            if (u.includes('lessonScorm/study') && d) {
                VNEDU.state.moduleId = '5';
                if (d.courseId) VNEDU.state.courseId = String(d.courseId);
                if (d.courseModuleId) VNEDU.state.courseModuleId = String(d.courseModuleId);
                if (d.studentId) VNEDU.state.userId = String(d.studentId);
                VNEDU.state.activeScormMeta = Object.assign({}, VNEDU.state.activeScormMeta || {}, {
                    type: 'scorm',
                    scormIdActive: String(d.scormIdActive || d.lessonScorm?.id || ''),
                    scormVersion: String(d.scormVersion || '2004 4th Edition'),
                    isPractice: /luyện tập|kiểm tra|bài tập|quiz|test/i.test(VNEDU.state.activeUnitTitle || '')
                });
                VNEDU.state.lastEngine = 'vnEdu SCORM (Module 5)';
                VNEDU.events.emit('mediaUnitLoaded', VNEDU.state.activeScormMeta);
            }

            // 10. COC Exam / Quiz Questions (startBaiThi, /api/sessions/start, getQuestionById)
            const qList = d?.deThiContent || data?.deThiContent || (u.includes('getQuestionById') && d?.id ? [d] : null);
            if (Array.isArray(qList) && qList.length > 0) {
                for (const q of qList) {
                    if (!q || !q.id) continue;
                    const qid = String(q.id);
                    VNEDU.state.examQuestions.set(qid, q);
                    // Capture Tier 0 answer if present on practice/review response
                    const directAns = q.dap_an ?? q.correct_answer ?? q.true_ans;
                    if (directAns !== undefined && directAns !== null && String(directAns).trim() !== '') {
                        VNEDU.state.groundTruth.set(qid, directAns);
                    } else if (Array.isArray(q.answers)) {
                        const tOpt = q.answers.find(a => a && (a.is_correct === 1 || a.is_correct === true || a.isTrue === true || a.c === 1));
                        if (tOpt?.content) VNEDU.state.groundTruth.set(qid, htmlToCleanMathText(tOpt.content));
                    }
                }
                VNEDU.state.lastEngine = `vnEdu COC Exam (${VNEDU.state.examQuestions.size} câu)`;
                VNEDU.appendLog(`[Packet] Bắt được ${qList.length} câu hỏi raw LaTeX từ hệ thống vnEdu.`);
                VNEDU.events.emit('examQuestionsCaptured', qList.length);
            }

            // 11. AI Practice Generator cards (NOI_DUNG / DAP_AN / LOI_GIAI)
            (function scanDapAn(obj, depth = 0) {
                if (!obj || typeof obj !== 'object' || depth > 5) return;
                if (Array.isArray(obj)) { obj.forEach(x => scanDapAn(x, depth + 1)); return; }
                if (typeof obj.NOI_DUNG === 'string' && typeof obj.DAP_AN === 'string' && obj.DAP_AN.trim()) {
                    VNEDU.state.groundTruth.set(normalizeKeyStr(obj.NOI_DUNG), obj.DAP_AN.trim());
                }
                Object.values(obj).forEach(v => { if (v && typeof v === 'object') scanDapAn(v, depth + 1); });
            })(data, 0);
        } catch (e) {}
    }

    function captureRequestBodyContext(url, body) {
        if (!body) return;
        const u = String(url || '');
        try {
            if (typeof FormData !== 'undefined' && body instanceof FormData) {
                const get = (...keys) => {
                    for (const k of keys) {
                        const v = body.get(k);
                        if (v !== null && v !== undefined && String(v).trim() !== '') return String(v).trim();
                    }
                    return '';
                };
                const cid = get('cid', 'course_id', 'courseId', 'data[course_id]');
                const cmId = get('cMId', 'course_module_id', 'courseModuleId', 'nhiemVuId', 'data[course_module_id]');
                const uid = get('student_id', 'data[student_id]');
                const item = /\/study\b/i.test(u) ? get('id') : get('data[lesson_video_id]', 'data[lesson_video_embed_id]', 'data[lesson_audio_id]', 'data[lesson_presentation_id]', 'data[lesson_free_id]');
                if (cid) VNEDU.state.courseId = cid;
                if (cmId) VNEDU.state.courseModuleId = cmId;
                if (item) VNEDU.state.itemId = item;
                if (uid) VNEDU.state.userId = uid;
                return;
            }
            if (typeof body !== 'string' || !body.trim().startsWith('{')) return;
            const j = origJsonParse(body);
            const payload = j?.data || j;
            if (payload?.cid || payload?.course_id || payload?.courseId) {
                VNEDU.state.courseId = String(payload.cid || payload.course_id || payload.courseId);
            }
            if (payload?.cMId || payload?.course_module_id || payload?.courseModuleId || payload?.nhiemVuId) {
                VNEDU.state.courseModuleId = String(payload.cMId || payload.course_module_id || payload.courseModuleId || payload.nhiemVuId);
            }
            if (payload?.id && /\/study\b/i.test(u)) {
                VNEDU.state.itemId = String(payload.id);
            }
            if (payload?.student_id) VNEDU.state.userId = String(payload.student_id);
        } catch (e) {}
    }

    if (!win.__YANZVNEDU_NET_HOOKED__) {
        win.__YANZVNEDU_NET_HOOKED__ = true;

        try {
            const origFetch = typeof win.fetch === 'function' ? win.fetch.bind(win) : null;
            if (origFetch) {
                win.fetch = async function (...args) {
                    let url = '';
                    try {
                        url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
                        const init = args[1] || {};
                        if (init?.headers) {
                            const auth = init.headers.Authorization || init.headers.authorization || (typeof init.headers.get === 'function' ? init.headers.get('Authorization') : '');
                            if (auth && String(auth).trim().length > 16) {
                                VNEDU.state.jwtToken = String(auth).replace(/^Bearer\s+/i, '').trim();
                            }
                        }
                        if (init?.body) captureRequestBodyContext(url, init.body);
                    } catch (e) {}
                    const res = await origFetch(...args);
                    try {
                        const ct = res?.headers?.get?.('content-type') || '';
                        if (res && res.ok && !res.bodyUsed && /\/(service|module|api)\//i.test(url) && /json|text/i.test(ct)) {
                            const clone = res.clone();
                            clone.text().then(t => {
                                if (t && (t.trim().startsWith('{') || t.trim().startsWith('['))) {
                                    ingestVneduPacket(url, origJsonParse(t));
                                }
                            }).catch(() => {});
                        }
                    } catch (e) {}
                    return res;
                };
            }
        } catch (e) {}

        try {
            const origOpen = XMLHttpRequest.prototype.open;
            const origSetHdr = XMLHttpRequest.prototype.setRequestHeader;
            const origSend = XMLHttpRequest.prototype.send;
            XMLHttpRequest.prototype.open = function (m, url) {
                try { this._vneduUrl = String(url || ''); } catch (e) {}
                return origOpen.apply(this, arguments);
            };
            XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
                try {
                    if (String(k || '').toLowerCase() === 'authorization' && String(v || '').trim().length > 16) {
                        VNEDU.state.jwtToken = String(v).replace(/^Bearer\s+/i, '').trim();
                    }
                } catch (e) {}
                return origSetHdr.apply(this, arguments);
            };
            XMLHttpRequest.prototype.send = function (body) {
                try {
                    if (body) captureRequestBodyContext(this._vneduUrl, body);
                    this.addEventListener('load', function () {
                        try {
                            const u = this._vneduUrl || '';
                            if (this.status < 200 || this.status >= 300 || !/\/(service|module|api)\//i.test(u)) return;
                            const ct = this.getResponseHeader?.('content-type') || '';
                            if (ct && !/json|text/i.test(ct)) return;
                            if ((!this.responseType || this.responseType === 'text') && this.responseText) {
                                const t = this.responseText.trim();
                                if (t.startsWith('{') || t.startsWith('[')) ingestVneduPacket(u, origJsonParse(t));
                            } else if (this.responseType === 'json' && this.response) {
                                ingestVneduPacket(u, this.response);
                            }
                        } catch (e) {}
                    });
                } catch (e) {}
                return origSend.apply(this, arguments);
            };
        } catch (e) {}
    }

    VNEDU.solver = {
        VNEDU_SYSTEM_INSTRUCTION,
        detectProvider,
        inferMimeFromUrl,
        htmlToCleanMathText,
        domElementToCleanMathText,
        extractImagesFromHtml,
        cleanOptionList,
        resolveSingleOption,
        solveQuestion,
        testAiKey,
        ingestVneduPacket,
        getLastAiError: () => lastAiError,
        getLastModel: () => lastUsedModelName
    };
})(__yanz_vnedu_scope);


/* --- functions/scormEngine.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const VNEDU = global.VNEDU || win.VNEDU;
    if (!VNEDU) return;

    /* ================= ARTICULATE STORYLINE SCORM 2004 ENGINE (TOÁN / ANH BÀI HỌC SỐ) ================= */
    const slideDataCache = new Map();     // slideId -> parsed Storyline slide JSON
    const shortAnswerKeyMap = new Map();  // varName (e.g. "dien_1") -> exact official answer string ("0,25", "2")
    let frameData = null;
    let mainData = null;
    let outlineSlides = [];               // [{ id, title, sceneId, isSubmit }]
    let scoreSlidesScanned = false;
    let isAutoRunningScorm = false;

    /* 1. Hook window.globalProvideData at document-start (closure-safe, zero recursion on re-wrap!) */
    function captureStorylineData(key, val) {
        if (key === 'paths') return;
        try {
            const parsed = typeof val === 'string' ? JSON.parse(val) : val;
            if (!parsed || typeof parsed !== 'object') return;
            if (key === 'frame') {
                frameData = parsed;
                outlineSlides = [];
                (function walk(links) {
                    for (const x of (links || [])) {
                        if (x.slideid && x.slideid.split('.').length >= 3) {
                            const parts = x.slideid.split('.');
                            outlineSlides.push({
                                fullId: x.slideid,
                                sceneId: parts[1],
                                id: parts[2],
                                title: String(x.displaytext || x.slidetitle || '').trim(),
                                isSubmit: /nộp bài|kết quả|submit|result/i.test(String(x.displaytext || x.slidetitle || ''))
                            });
                        } else if (x.emptySceneId && /nộp bài|kết quả|submit/i.test(String(x.displaytext || ''))) {
                            outlineSlides.push({
                                fullId: x.emptySceneId,
                                sceneId: x.emptySceneId.replace(/^_player\./, ''),
                                id: '',
                                title: String(x.displaytext || 'NỘP BÀI').trim(),
                                isSubmit: true
                            });
                        }
                        if (Array.isArray(x.links)) walk(x.links);
                    }
                })(parsed?.navData?.outline?.links || []);
            } else if (key === 'data') {
                mainData = parsed;
            } else if (key && parsed.id) {
                slideDataCache.set(String(parsed.id), parsed);
                extractScoringAnswersFromSlide(parsed);
            } else if (typeof key === 'string' && key.length >= 6) {
                const sid = key.replace(/^.*\/|\.js$/g, '');
                slideDataCache.set(sid, parsed);
                extractScoringAnswersFromSlide(parsed);
            }
        } catch (e) {}
    }

    function installGlobalProvideDataHook() {
        if (win.__VNEDU_STORYLINE_HOOKED__) return;
        if (VNEDU.isLiveOrigin && !VNEDU.isScormHost && !/scorm|story|index_lms/i.test(location.href || '')) return;
        win.__VNEDU_STORYLINE_HOOKED__ = true;

        function wrapProvide(fn) {
            if (typeof fn !== 'function') return fn;
            if (fn.__yanzGpdWrapped) return fn;
            const wrapped = function (k, v) {
                try { if (k !== 'paths') captureStorylineData(k, v); } catch (e) {}
                return fn.apply(this, arguments);
            };
            wrapped.__yanzGpdWrapped = true;
            return wrapped;
        }

        let currentWrapped = typeof win.globalProvideData === 'function' ? wrapProvide(win.globalProvideData) : undefined;
        try {
            Object.defineProperty(win, 'globalProvideData', {
                configurable: true,
                enumerable: true,
                get() {
                    return currentWrapped;
                },
                set(fn) {
                    currentWrapped = wrapProvide(fn);
                }
            });
        } catch (e) {}
    }
    installGlobalProvideDataHook();

    /* 2. Fetch Storyline html5/data/js/<name>.js directly when needed (same-origin inside Storyline iframe) */
    function parseProvideJsText(jsText) {
        if (!jsText) return null;
        let out = null;
        try {
            const stubWin = { globalProvideData: (k, v) => { out = { k, v: typeof v === 'string' ? JSON.parse(v) : v }; } };
            new Function('window', jsText)(stubWin);
        } catch (e) {}
        return out;
    }

    function getStorylineBaseUrl() {
        try {
            const href = String(location.href || '');
            if (/\/(index_lms|story)\.html/i.test(href)) {
                return href.replace(/\/[^/?#]+(\?.*|#.*)?$/, '/');
            }
            const sc = Array.from(document.querySelectorAll('script[src]')).find(s => /html5\/(data|lib)\/scripts|story_content\//i.test(s.src));
            if (sc?.src) {
                return sc.src.replace(/(html5|story_content)\/.*$/i, '');
            }
        } catch (e) {}
        return '';
    }

    async function fetchStorylineJson(relPath) {
        const base = getStorylineBaseUrl();
        if (!base) return null;
        try {
            const r = await VNEDU.net.requestExternal(base + relPath, { method: 'GET', timeoutMs: 10000, credentials: 'include' });
            if (r?.ok && r.text) {
                const parsed = parseProvideJsText(r.text);
                if (parsed?.v) {
                    captureStorylineData(parsed.k, parsed.v);
                    return parsed.v;
                }
            }
        } catch (e) {}
        return null;
    }

    /* 3. TIER 0 AST EXTRACTOR FOR STORYLINE SLIDES (100% EXACT GROUND TRUTH — 0ms) */
    function extractScoringAnswersFromSlide(slideJson) {
        if (!slideJson || typeof slideJson !== 'object') return 0;
        let added = 0;

        function collectCompares(stmt, out = []) {
            if (!stmt || typeof stmt !== 'object') return out;
            if (stmt.kind === 'compare') out.push(stmt);
            if (Array.isArray(stmt.statements)) stmt.statements.forEach(s => collectCompares(s, out));
            if (stmt.statement) collectCompares(stmt.statement, out);
            return out;
        }

        function walk(o) {
            if (!o || typeof o !== 'object') return;
            if (Array.isArray(o)) { o.forEach(walk); return; }
            if (o.kind === 'if_action' && o.condition && Array.isArray(o.thenActions)) {
                const thenStr = JSON.stringify(o.thenActions);
                // Matches VNPT [BÀI HỌC SỐ] scoring triggers: add 1 to Tongcau_Dung / score / diem / dung
                const isPositiveScore =
                    /(Tongcau_Dung|TongDiem|Score|Diem|correct|dung)/i.test(thenStr) &&
                    (/"operator":"add"|"value":1\b|"value":true\b/i.test(thenStr));
                if (isPositiveScore) {
                    const comps = collectCompares(o.condition);
                    for (const cmp of comps) {
                        if (cmp.operator === 'eq' && typeof cmp.valuea === 'string' && cmp.valueb !== undefined && cmp.valueb !== null) {
                            const mVar = /^_player\.#?([a-zA-Z0-9_]+)$/.exec(cmp.valuea);
                            if (mVar && (cmp.typeb === 'string' || typeof cmp.valueb === 'string')) {
                                const varName = mVar[1];
                                const ansVal = String(cmp.valueb).trim();
                                if (ansVal && !/^(true|false)$/i.test(ansVal) && !/^Dalam$/i.test(varName)) {
                                    if (!shortAnswerKeyMap.has(varName)) added++;
                                    shortAnswerKeyMap.set(varName, ansVal);
                                }
                            }
                        }
                    }
                }
            }
            for (const v of Object.values(o)) walk(v);
        }
        walk(slideJson);
        return added;
    }

    async function ensureScoringSlidesLoaded() {
        if (scoreSlidesScanned && shortAnswerKeyMap.size > 0) return;
        scoreSlidesScanned = true;

        if (!mainData) await fetchStorylineJson('html5/data/js/data.js');
        if (!frameData) await fetchStorylineJson('html5/data/js/frame.js');

        const candidateSlideIds = new Set();
        // Extract all slide IDs from data.js scenes (especially the submit/result scene at the end!)
        const scenes = mainData?.scenes || [];
        for (const sc of scenes) {
            const slides = sc.slides || sc.slideRefs || [];
            for (const sl of slides) {
                const sid = String(sl.id || sl.slideId || sl || '').split('.').pop();
                if (sid && sid.length >= 8) candidateSlideIds.add(sid);
            }
        }
        // Prioritize submit/result scene slides first so we only fetch 1-2 files!
        const submitScenes = outlineSlides.filter(x => x.isSubmit).map(x => x.sceneId);
        const priorityIds = [];
        for (const sc of scenes) {
            if (submitScenes.includes(sc.id) || sc === scenes[scenes.length - 1]) {
                for (const sl of (sc.slides || [])) {
                    const sid = String(sl.id || '').split('.').pop();
                    if (sid) priorityIds.push(sid);
                }
            }
        }
        const toFetch = [...new Set([...priorityIds, ...candidateSlideIds])].slice(0, 12);
        for (const sid of toFetch) {
            if (slideDataCache.has(sid)) {
                extractScoringAnswersFromSlide(slideDataCache.get(sid));
                continue;
            }
            const loaded = await fetchStorylineJson(`html5/data/js/${sid}.js`);
            if (loaded && shortAnswerKeyMap.size > 0 && priorityIds.includes(sid)) {
                break;
            }
        }
    }

    function extractSlideTier0Plan(slideJson) {
        if (!slideJson || typeof slideJson !== 'object') return null;
        const clickModelIds = [];
        const textInputs = [];
        const seenClick = new Set();
        const seenInput = new Set();

        function collectCompares(stmt, out = []) {
            if (!stmt || typeof stmt !== 'object') return out;
            if (stmt.kind === 'compare') out.push(stmt);
            if (Array.isArray(stmt.statements)) stmt.statements.forEach(s => collectCompares(s, out));
            if (stmt.statement) collectCompares(stmt.statement, out);
            return out;
        }

        // A. Scan custom VNPT [BÀI HỌC SỐ] triggers:
        //    compare("<modelId>.#_checked" == true) -> adjustvar("_player.<var>", set, 1)
        //    Works identically for Phần I (pic1_1..N) AND Phần II (tf_a_1..tf_d_N)!
        function walk(o) {
            if (!o || typeof o !== 'object') return;
            if (Array.isArray(o)) { o.forEach(walk); return; }

            if (o.kind === 'textinput' && o.id && o.bindto) {
                const varName = String(o.bindto).replace(/^_player\.#?/, '');
                if (varName && !seenInput.has(varName)) {
                    seenInput.add(varName);
                    textInputs.push({
                        modelId: String(o.id),
                        varName,
                        answer: shortAnswerKeyMap.get(varName) ?? null
                    });
                }
            }

            if (o.kind === 'if_action' && o.condition && Array.isArray(o.thenActions)) {
                const setsCorrect = o.thenActions.some(a =>
                    a && a.kind === 'adjustvar' &&
                    typeof a.variable === 'string' &&
                    /^_player\.(pic|tf_|cau|ans|dung|correct|q)/i.test(a.variable) &&
                    ((a.operator === 'set' && (a.value?.value === 1 || a.value?.value === true || a.value?.value === '1')) ||
                     (a.operator === 'add' && Number(a.value?.value) > 0))
                );
                if (setsCorrect) {
                    const comps = collectCompares(o.condition);
                    for (const cmp of comps) {
                        if (cmp.operator === 'eq' && cmp.valueb === true && typeof cmp.valuea === 'string') {
                            const mId = /(?:^|\.)([A-Za-z0-9]{8,14})\.#_checked$/.exec(cmp.valuea);
                            if (mId && !seenClick.has(mId[1])) {
                                seenClick.add(mId[1]);
                                clickModelIds.push(mId[1]);
                            }
                        }
                    }
                }
            }

            // B. Standard Articulate Storyline native quiz interactions (evaluations -> correct)
            if (Array.isArray(o.evaluations)) {
                for (const ev of o.evaluations) {
                    if (ev?.result === 'correct' || /correct/i.test(String(ev?.id || ''))) {
                        const comps = collectCompares(ev.condition || ev);
                        for (const cmp of comps) {
                            if (cmp.valueb === true && typeof cmp.valuea === 'string') {
                                const mId = /(?:^|\.)([A-Za-z0-9]{8,14})\.#_checked$/.exec(cmp.valuea);
                                if (mId && !seenClick.has(mId[1])) {
                                    seenClick.add(mId[1]);
                                    clickModelIds.push(mId[1]);
                                }
                            }
                        }
                    }
                }
            }

            for (const v of Object.values(o)) walk(v);
        }
        walk(slideJson);

        if (clickModelIds.length === 0 && textInputs.length === 0) return null;
        return {
            slideId: String(slideJson.id || ''),
            clickModelIds,
            textInputs
        };
    }

    /* 4. LIVE STORYLINE DOM INTERACTION HELPERS */
    function getActiveStorylineSlideId() {
        const el = document.querySelector('.slide[data-id], [class*="cs-"][data-id]');
        if (el?.dataset?.id) return String(el.dataset.id).split('.').pop();
        return '';
    }

    async function dismissMobileStartOverlay() {
        const overlay = document.querySelector('.mobile-start-overlay, #mobile-start-overlay, .cs-play-overlay, button.mobile-load-play');
        if (!overlay) return false;
        try {
            const btn = overlay.querySelector('button, [role="button"], svg') || overlay;
            btn.click?.();
            overlay.click?.();
            await VNEDU.delay(650);
            return true;
        } catch (e) { return false; }
    }

    /* Map Storyline Tier 0 clickModelIds & textInputs -> human-readable A/B/C/D, a:Đúng/Sai, and short answers */
    function labelStorylinePlanAnswers(slideJson, plan) {
        if (!slideJson || !plan) return '';
        const coords = new Map();     // modelId -> { x, y }
        const radioGroups = new Map(); // groupName -> [{ id, x, y }]
        const idToGroup = new Map();

        function walkMeta(o) {
            if (!o || typeof o !== 'object') return;
            if (Array.isArray(o)) { o.forEach(walkMeta); return; }
            if (o.kind === 'stategroup' && o.id && (typeof o.xPos === 'number' || typeof o.yPos === 'number')) {
                coords.set(String(o.id), { x: Number(o.xPos || 0), y: Number(o.yPos || 0) });
            }
            if (o.kind === 'vectorshape' && o.accType === 'radio' && o.id && o.radioGroup) {
                idToGroup.set(String(o.id), String(o.radioGroup));
            }
            for (const v of Object.values(o)) walkMeta(v);
        }
        walkMeta(slideJson);

        for (const [id, grp] of idToGroup.entries()) {
            const c = coords.get(id) || { x: 0, y: 0 };
            if (!radioGroups.has(grp)) radioGroups.set(grp, []);
            const arr = radioGroups.get(grp);
            if (!arr.some(item => item.id === id)) arr.push({ id, x: c.x, y: c.y });
        }

        const parts = [];
        for (const mid of (plan.clickModelIds || [])) {
            const grp = idToGroup.get(mid);
            const peers = grp ? (radioGroups.get(grp) || []) : [];
            if (peers.length === 2) {
                const sorted = peers.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
                const isFirst = sorted[0].id === mid;
                const grpLabel = /^[a-d]$/i.test(grp) ? `${grp.toLowerCase()}: ` : '';
                parts.push(`${grpLabel}${isFirst ? 'Đúng' : 'Sai'}`);
            } else if (peers.length >= 3) {
                const sorted = peers.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
                const idx = sorted.findIndex(p => p.id === mid);
                parts.push(idx >= 0 ? String.fromCharCode(65 + idx) : mid);
            } else {
                parts.push(mid);
            }
        }
        for (const ti of (plan.textInputs || [])) {
            const ans = ti.answer ?? shortAnswerKeyMap.get(ti.varName);
            if (ans !== null && ans !== undefined && ans !== '') {
                parts.push(String(ans));
            }
        }
        return parts.join(' | ');
    }

    /* Top-frame CORS Tier 0 SCORM Answer Extractor (works on Chrome/Safari Mobile Bookmarklet with ZERO extension!) */
    let lastExtractedBaseUrl = '';

    async function extractAllScormAnswersFromBaseUrl(baseUrl) {
        if (!baseUrl) return null;
        const cleanBase = baseUrl.endsWith('/') ? baseUrl : (baseUrl + '/');
        // Clear stale caches whenever switching to a different SCORM package (Storyline templates reuse slide IDs & dien_1..N!)
        if (lastExtractedBaseUrl !== cleanBase) {
            slideDataCache.clear();
            shortAnswerKeyMap.clear();
            lastExtractedBaseUrl = cleanBase;
        }
        const fetchFromBase = async (rel) => {
            try {
                const r = await VNEDU.net.requestExternal(cleanBase + rel, { method: 'GET', timeoutMs: 10000, credentials: 'omit' });
                if (r?.ok && r.text) {
                    const p = parseProvideJsText(r.text);
                    if (p?.v) {
                        captureStorylineData(p.k, p.v);
                        return p.v;
                    }
                }
            } catch (e) {}
            return null;
        };

        const fData = await fetchFromBase('html5/data/js/frame.js');
        const dData = await fetchFromBase('html5/data/js/data.js');
        if (!fData && !dData) return null;

        // Collect all slide links from frame.js
        const slidesMeta = [];
        (function walkLinks(arr) {
            for (const x of (arr || [])) {
                if (x.slideid && x.slideid.split('.').length >= 3) {
                    const parts = x.slideid.split('.');
                    slidesMeta.push({
                        sceneId: parts[1],
                        id: parts[2],
                        title: String(x.displaytext || x.slidetitle || '').trim(),
                        isSubmit: /nộp bài|kết quả|submit|result/i.test(String(x.displaytext || x.slidetitle || ''))
                    });
                }
                if (Array.isArray(x.links)) walkLinks(x.links);
            }
        })(fData?.navData?.outline?.links || []);

        // Load scoring slides first (usually last scene in data.js) to populate shortAnswerKeyMap for Phần III
        const scenes = dData?.scenes || [];
        const scoreIds = new Set();
        if (scenes.length > 0) {
            for (const sl of (scenes[scenes.length - 1]?.slides || [])) {
                const sid = String(sl.id || sl.slideId || '').split('.').pop();
                if (sid) scoreIds.add(sid);
            }
        }
        for (const sid of scoreIds) {
            if (!slideDataCache.has(sid)) await fetchFromBase(`html5/data/js/${sid}.js`);
            else extractScoringAnswersFromSlide(slideDataCache.get(sid));
        }

        // Extract exact answers for every question slide in parallel (fast on mobile!)
        const qSlides = slidesMeta.filter(s => !s.isSubmit && s.id);
        const results = await Promise.all(qSlides.map(async (s) => {
            const sj = slideDataCache.get(s.id) || await fetchFromBase(`html5/data/js/${s.id}.js`);
            const plan = extractSlideTier0Plan(sj);
            const label = plan ? labelStorylinePlanAnswers(sj, plan) : '';
            return { title: s.title || s.id, slideId: s.id, label };
        }));

        const solvedList = results.filter(x => x.label);
        return {
            baseUrl: cleanBase,
            storyUrl: cleanBase + 'story.html',
            slides: solvedList
        };
    }

    function clickStorylineModel(modelId) {
        // 1. Primary: Storyline AccRadio / AccCheckbox / AccButton (#acc-<modelId>)
        // Directly triggers Storyline's React onClick, visual selected dot, AND _player variable triggers!
        const acc =
            document.getElementById(`acc-${modelId}`) ||
            document.querySelector(`input[data-represents$=".${modelId}"], button[data-represents$=".${modelId}"]`);
        if (acc) {
            try {
                if ((acc.type === 'radio' || acc.type === 'checkbox') && acc.checked) {
                    return true; // already selected; never uncheck by double-clicking!
                }
                acc.focus?.();
                acc.click();
                if ((acc.type === 'radio' || acc.type === 'checkbox') && !acc.checked) {
                    acc.checked = true;
                    acc.dispatchEvent(new Event('change', { bubbles: true }));
                }
                return true;
            } catch (e) {}
        }

        // 2. Fallback: non-zero-rect clickable SVG hit-target inside [data-model-id]
        const nodes = Array.from(document.querySelectorAll(`[data-model-id="${modelId}"]`));
        let target = null;
        for (const n of nodes) {
            const sub = Array.from(n.querySelectorAll('[data-accepts="events"]')).find(el => {
                const r = el.getBoundingClientRect();
                return r.width > 2 && r.height > 2;
            });
            if (sub) { target = sub; break; }
            const r = n.getBoundingClientRect();
            if (r.width > 2 && r.height > 2) target = n;
        }
        if (!target) target = nodes[0] || document.querySelector(`[data-dv_ref="${modelId}"]`);
        if (!target) return false;

        try {
            const rect = target.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const opts = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, view: win, button: 0, buttons: 1 };
            target.dispatchEvent(new PointerEvent('pointerdown', opts));
            target.dispatchEvent(new MouseEvent('mousedown', opts));
            target.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 }));
            target.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
            target.dispatchEvent(new MouseEvent('click', { ...opts, buttons: 0 }));
            return true;
        } catch (e) {
            return false;
        }
    }

    async function waitForStorylineControl(modelId, maxWaitMs = 1500) {
        const start = Date.now();
        while (Date.now() - start < maxWaitMs) {
            if (document.getElementById(`acc-${modelId}`) ||
                document.querySelector(`input[data-represents$=".${modelId}"], [data-model-id="${modelId}"]`)) {
                return true;
            }
            await VNEDU.delay(100);
        }
        return false;
    }

    function setStorylineInput(modelId, varName, value) {
        const valStr = String(value ?? '').trim();
        let filled = false;

        const collectInputs = () => {
            const set = new Set();
            const byId = document.getElementById(`acc-${modelId}`);
            if (byId) set.add(byId);
            document.querySelectorAll(`input[data-represents$=".${modelId}"], textarea[data-represents$=".${modelId}"], [data-model-id="${modelId}"] input, [data-model-id="${modelId}"] textarea`).forEach(el => set.add(el));
            if (set.size === 0) {
                const fb = document.querySelector('input.acc-textinput, input.acc-shadow-el[type="text"], .slide-object-textinput input');
                if (fb) set.add(fb);
            }
            return Array.from(set);
        };

        const applyDomVal = (inp, triggerBlur = true) => {
            if (!inp) return false;
            try {
                inp.focus?.();
                const proto = inp.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
                const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                if (setter) setter.call(inp, valStr);
                else inp.value = valStr;
                try {
                    inp.dispatchEvent(new InputEvent('input', { bubbles: true, data: valStr, inputType: 'insertText' }));
                } catch (e) {
                    inp.dispatchEvent(new Event('input', { bubbles: true }));
                }
                inp.dispatchEvent(new Event('change', { bubbles: true }));
                inp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' }));
                if (triggerBlur) inp.dispatchEvent(new Event('blur', { bubbles: true }));
                return true;
            } catch (e) { return false; }
        };

        const applyPlayerVar = () => {
            try {
                if (typeof win.GetPlayer === 'function' && varName) {
                    const p = win.GetPlayer();
                    if (p && typeof p.SetVar === 'function') {
                        p.SetVar(varName, valStr);
                        return true;
                    }
                }
            } catch (e) {}
            return false;
        };

        // 1. Populate all matching Storyline DOM inputs (#acc-<modelId> + visible stage input)
        const inputs = collectInputs();
        for (const inp of inputs) {
            if (applyDomVal(inp, true)) filled = true;
        }

        // 2. Set Storyline internal variable via GetPlayer().SetVar() AFTER blur so Script1 normalization never wipes it
        if (applyPlayerVar()) filled = true;
        VNEDU.timers.setTimeout(() => {
            applyPlayerVar();
            for (const inp of collectInputs()) {
                if (inp.value !== valStr) applyDomVal(inp, false);
            }
        }, 120);

        return filled;
    }

    async function solveCurrentStorylineSlide() {
        if (VNEDU.license && !VNEDU.license.isLicensed()) return { solved: false, reason: 'unlicensed' };
        await dismissMobileStartOverlay();
        const slideId = getActiveStorylineSlideId();
        if (!slideId) return { solved: false, reason: 'no_slide' };

        await ensureScoringSlidesLoaded();
        let slideJson = slideDataCache.get(slideId);
        if (!slideJson) {
            slideJson = await fetchStorylineJson(`html5/data/js/${slideId}.js`);
        }

        const plan = extractSlideTier0Plan(slideJson);
        if (plan) {
            let acted = 0;
            const summary = [];
            const shouldFill = VNEDU.features.autoFill !== false;
            for (const mid of plan.clickModelIds) {
                if (!shouldFill) {
                    acted++;
                    summary.push(`Ans[${mid}]`);
                    continue;
                }
                await waitForStorylineControl(mid, 1400);
                if (clickStorylineModel(mid)) {
                    acted++;
                    summary.push(`Click[${mid}]`);
                    await VNEDU.delay(150);
                }
            }
            for (const ti of plan.textInputs) {
                const ans = ti.answer ?? shortAnswerKeyMap.get(ti.varName);
                if (ans !== null && ans !== undefined && ans !== '') {
                    if (!shouldFill) {
                        acted++;
                        summary.push(`${ti.varName}="${ans}"`);
                        continue;
                    }
                    await waitForStorylineControl(ti.modelId, 1400);
                    if (setStorylineInput(ti.modelId, ti.varName, ans)) {
                        acted++;
                        summary.push(`${ti.varName}="${ans}"`);
                        await VNEDU.delay(150);
                    }
                }
            }
            if (acted > 0) {
                VNEDU.appendLog(`[Tier 0 Storyline] Slide ${slideId}: ${summary.join(', ')}`);
                VNEDU.toast(`⚡ [SCORM 100%] Slide ${slideId}: ${summary.join(' | ')}`, 1600);
                return { solved: true, tier: 'Tier 0 (Storyline AST 100%)', summary: summary.join(' | ') };
            }
        }

        // Theory / Audio / Video slide without quiz controls: fast-forward any media cleanly
        const mediaEls = Array.from(document.querySelectorAll('video, audio'));
        for (const m of mediaEls) {
            try {
                if (Number.isFinite(m.duration) && m.duration > 1 && m.currentTime < m.duration - 0.3) {
                    m.currentTime = Math.max(0, m.duration - 0.1);
                }
            } catch (e) {}
        }
        return { solved: false, reason: 'theory_or_submit_slide' };
    }

    /* 4B. AUTO-ADVANCE TO NEXT QUESTION SLIDE (desktop MỤC LỤC + mobile hamburger -> #outline-link -> .cs-listitem + visible #next) */
    function fireStorylineTap(el) {
        if (!el) return false;
        try {
            const r = el.getBoundingClientRect();
            const cx = (r.width > 0 ? r.left + r.width / 2 : 40);
            const cy = (r.height > 0 ? r.top + r.height / 2 : 40);
            const opts = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, view: win, button: 0, buttons: 1 };
            try {
                if (typeof Touch === 'function' && typeof TouchEvent === 'function') {
                    const t = new Touch({ identifier: Date.now() % 10000, target: el, clientX: cx, clientY: cy });
                    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] }));
                    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] }));
                }
            } catch (e) {}
            el.dispatchEvent(new PointerEvent('pointerdown', opts));
            el.dispatchEvent(new MouseEvent('mousedown', opts));
            el.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 }));
            el.dispatchEvent(new MouseEvent('mouseup', { ...opts, buttons: 0 }));
            el.click?.();
            return true;
        } catch (e) {
            try { el.click?.(); return true; } catch (err) { return false; }
        }
    }

    function hydrateSubmitItemDataRef(el) {
        if (!el || el.getAttribute?.('data-ref')) return;
        try {
            const scenes = mainData?.scenes || [];
            const submitScenes = outlineSlides.filter(x => x.isSubmit).map(x => x.sceneId);
            const sc = scenes.find(s => submitScenes.includes(s.id)) || scenes[scenes.length - 1];
            const firstSlide = sc?.slides?.[0];
            const sid = String(firstSlide?.id || firstSlide?.slideId || '').split('.').pop();
            if (sc?.id && sid) {
                el.setAttribute('data-ref', `_player.${sc.id}.${sid}`);
            }
        } catch (e) {}
    }

    function getLeafOutlineItems() {
        const seen = new Set();
        const out = [];
        const addIfLeaf = (li) => {
            if (!li || seen.has(li)) return;
            if (li.querySelector('li')) return;
            const el = li.querySelector('.cs-listitem') || li;
            const t = String(el.getAttribute?.('data-slide-title') || el.innerText || el.textContent || li.textContent || '').split('\n')[0].trim();
            if (!t || /^phần\s+[ivx]+/i.test(t)) return;
            seen.add(li);
            out.push(li);
        };
        // 1. Desktop Storyline treeitems
        document.querySelectorAll('li[role="treeitem"]').forEach(addIfLeaf);
        // 2. Mobile Storyline outline items (<li><div class="cs-listitem" data-ref="..."> without role="treeitem"!)
        document.querySelectorAll('.cs-listitem').forEach(div => addIfLeaf(div.closest('li') || div));
        return out;
    }

    async function ensureOutlineItemsMounted() {
        let items = getLeafOutlineItems();
        const firstVisible = items.some(li => {
            const el = li.querySelector('.cs-listitem') || li;
            return el.getBoundingClientRect().width > 0;
        });
        if (items.length > 0 && firstVisible) return { items, openedDrawer: false };

        // Mobile Storyline: tap visible hamburger -> tap #outline-link ("MỤC LỤC") to expose clickable items
        const burger = Array.from(document.querySelectorAll('button.hamburger, button[aria-label*="thanh bên" i], button[aria-label*="menu" i]'))
            .find(b => b.getBoundingClientRect().width > 0) ||
            document.querySelector('button.hamburger, button[aria-label*="thanh bên" i]');
        if (burger) {
            fireStorylineTap(burger);
            await VNEDU.delay(350);
            const outlineTab = document.getElementById('outline-link') ||
                Array.from(document.querySelectorAll('button.tab, [role="tab"]')).find(b => /mục lục|menu|outline/i.test(String(b.textContent || b.getAttribute('aria-label') || '')));
            if (outlineTab) {
                fireStorylineTap(outlineTab);
                await VNEDU.delay(350);
            }
            for (let w = 0; w < 6; w++) {
                items = getLeafOutlineItems();
                if (items.length > 0) break;
                await VNEDU.delay(80);
            }
            return { items, openedDrawer: true };
        }
        return { items, openedDrawer: false };
    }

    function closeMobileDrawerIfOpen() {
        try {
            const burger = document.querySelector('button.hamburger[aria-expanded="true"], button.hamburger.is-active, button.hamburger.open');
            if (burger && burger.getBoundingClientRect().width > 0) fireStorylineTap(burger);
        } catch (e) {}
    }

    function findActiveOutlineIndex(leafItems) {
        const curSid = getActiveStorylineSlideId();
        // 1. Direct active/selected class or aria attribute on leaf treeitem
        let idx = leafItems.findIndex(li =>
            li.getAttribute('aria-selected') === 'true' ||
            li.getAttribute('aria-current') === 'page' ||
            li.classList.contains('cs-selected') ||
            !!li.querySelector('.cs-selected, .selected, [aria-selected="true"], [aria-current="page"]')
        );
        if (idx >= 0) return idx;
        // 2. Match via mobile Storyline data-ref="_player.<scene>.<slideId>"
        if (curSid) {
            idx = leafItems.findIndex(li => {
                const ref = String(li.querySelector('[data-ref]')?.getAttribute('data-ref') || li.getAttribute('data-ref') || '');
                return ref.endsWith('.' + curSid);
            });
            if (idx >= 0) return idx;
        }
        // 3. Match via outlineSlides title from frame.js
        if (curSid && outlineSlides.length > 0) {
            const matchMeta = outlineSlides.find(x => x.id === curSid);
            if (matchMeta?.title) {
                idx = leafItems.findIndex(li => {
                    const el = li.querySelector('.cs-listitem') || li;
                    const t = String(el.getAttribute?.('data-slide-title') || el.innerText || el.textContent || '').split('\n')[0].trim();
                    return t === matchMeta.title;
                });
                if (idx >= 0) return idx;
            }
        }
        // 4. Match via #slide-label ("slide: Câu 1")
        const lbl = String(document.getElementById('slide-label')?.textContent || '').replace(/^slide:\s*/i, '').trim();
        if (lbl) {
            idx = leafItems.findIndex(li => {
                const el = li.querySelector('.cs-listitem') || li;
                const t = String(el.getAttribute?.('data-slide-title') || el.innerText || el.textContent || '').split('\n')[0].trim();
                return t === lbl;
            });
            if (idx >= 0) return idx;
        }
        return -1;
    }

    async function clickStorylineSubmitButtonOnCurrentSlide() {
        const subSlideId = getActiveStorylineSlideId();
        let subSlideJson = subSlideId ? slideDataCache.get(subSlideId) : null;
        if (subSlideId && !subSlideJson) subSlideJson = await fetchStorylineJson(`html5/data/js/${subSlideId}.js`);
        let submitModelId = '';
        const baseObjs = subSlideJson?.slideLayers?.[0]?.objects || subSlideJson?.objects || [];
        for (const o of baseObjs) {
            const evStr = JSON.stringify(o?.events || []);
            if (o?.id && evStr.includes('show_slidelayer') && !evStr.includes('reset_player') && !evStr.includes('close_player')) {
                submitModelId = String(o.id);
                break;
            }
        }
        if (submitModelId) {
            await waitForStorylineControl(submitModelId, 1200);
            return clickStorylineModel(submitModelId);
        }
        const subBtn =
            document.querySelector('button.acc-shadow-el.acc-button[id^="acc-"]') ||
            document.querySelector('[data-acc-text*="Nộp"], [data-acc-text*="NỘP"], [aria-label*="Nộp"]');
        if (subBtn) {
            subBtn.focus?.();
            subBtn.click();
            return true;
        }
        return false;
    }

    async function advanceToNextStorylineSlide(allowAutoSubmit = false) {
        await dismissMobileStartOverlay();
        const { items: leafItems, openedDrawer } = await ensureOutlineItemsMounted();
        if (leafItems.length > 0) {
            const curIdx = findActiveOutlineIndex(leafItems);
            const nextIdx = curIdx >= 0 ? curIdx + 1 : 0;
            if (nextIdx >= 0 && nextIdx < leafItems.length) {
                const li = leafItems[nextIdx];
                const el = li.querySelector('.cs-listitem') || li;
                const txt = String(el.getAttribute?.('data-slide-title') || el.innerText || el.textContent || li.textContent || '').split('\n')[0].trim();
                const isSub = /nộp bài|submit|kết quả/i.test(txt);
                const clickTarget = li.querySelector('.cs-listitem, .list-item-link, a, button') || li;
                if (isSub) {
                    if (!mainData) await ensureScoringSlidesLoaded();
                    hydrateSubmitItemDataRef(clickTarget);
                }
                fireStorylineTap(clickTarget);
                if (openedDrawer) VNEDU.timers.setTimeout(closeMobileDrawerIfOpen, 260);
                VNEDU.appendLog(`[SCORM Auto-Next] Chuyển sang: ${txt}`);
                if (isSub && allowAutoSubmit && VNEDU.features.autoSubmit) {
                    await VNEDU.delay(850);
                    await clickStorylineSubmitButtonOnCurrentSlide();
                }
                return { advanced: true, target: txt, isSubmit: isSub };
            }
            if (openedDrawer) closeMobileDrawerIfOpen();
            return { advanced: false, reason: 'end_of_outline' };
        }
        const nextBtn = document.getElementById('next');
        if (nextBtn && nextBtn.offsetParent !== null && !nextBtn.disabled && nextBtn.getAttribute('aria-disabled') !== 'true') {
            fireStorylineTap(nextBtn);
            VNEDU.appendLog('[SCORM Auto-Next] Bấm nút #next sang slide kế tiếp.');
            return { advanced: true, target: '#next', isSubmit: false };
        }
        return { advanced: false, reason: 'no_next_control' };
    }

    /* 5. COMPLETE / SKIP ENTIRE SCORM 2004 LESSON (WORKS FOR BOTH THEORY & PRACTICE!) */
    function findScorm2004Api(w) {
        let cur = w;
        for (let i = 0; i < 6 && cur; i++) {
            try {
                if (cur.API_1484_11) return cur.API_1484_11;
                if (cur.SCORM2004_objAPI) return cur.SCORM2004_objAPI;
                if (cur.API) return cur.API;
                if (cur.parent === cur) break;
                cur = cur.parent;
            } catch (e) { break; }
        }
        return null;
    }

    function completeScorm100(scoreRaw = 100) {
        if (VNEDU.license && !VNEDU.license.isLicensed()) return false;
        let ok = false;
        const scoreNum = Math.min(100, Math.max(0, Number(scoreRaw ?? 100)));
        // Stop/fast-forward any embedded <video>/<audio> playing inside Storyline slide
        try {
            document.querySelectorAll('video, audio').forEach(m => {
                try {
                    if (Number.isFinite(m.duration) && m.duration > 0) m.currentTime = Math.max(0, m.duration - 0.1);
                    m.pause?.();
                } catch (e) {}
            });
        } catch (e) {}

        const api = findScorm2004Api(win);
        if (api) {
            try {
                if (typeof api.SetValue === 'function') {
                    api.SetValue('cmi.score.min', '0');
                    api.SetValue('cmi.score.max', '100');
                    api.SetValue('cmi.score.raw', String(scoreNum));
                    api.SetValue('cmi.score.scaled', String(scoreNum / 100));
                    api.SetValue('cmi.progress_measure', '1');
                    api.SetValue('cmi.completion_status', 'completed');
                    api.SetValue('cmi.success_status', 'passed');
                    api.SetValue('cmi.exit', 'normal');
                    if (typeof api.Commit === 'function') api.Commit('');
                    ok = true;
                } else if (typeof api.LMSSetValue === 'function') {
                    api.LMSSetValue('cmi.core.score.min', '0');
                    api.LMSSetValue('cmi.core.score.max', '100');
                    api.LMSSetValue('cmi.core.score.raw', String(scoreNum));
                    api.LMSSetValue('cmi.core.lesson_status', 'completed');
                    if (typeof api.LMSCommit === 'function') api.LMSCommit('');
                    ok = true;
                }
            } catch (e) {}
        }
        // Fire BOTH SendResult (full SCORM 2004 progress_measure=1 + lesson_status=completed) AND autoSaveInteractive on ThamGiaNhiemVuModule5_V2!
        try {
            win.top.postMessage({
                message: 'SendResult',
                type: 'scorm',
                data: {
                    suspendData: '',
                    isComplete: true,
                    completeRatio: 100,
                    timeLearned: 900,
                    point: scoreNum,
                    dataUserInterActive: {
                        lesson_status: 'completed',
                        exit: 'normal',
                        progress_measure: '1',
                        score_max: '100',
                        score_min: '0',
                        score_raw: String(scoreNum),
                        scaled: String(scoreNum / 100),
                        pattern: 'PT0H15M0S',
                        success_status: 'passed',
                        suspend_data: '',
                        slide_states: ''
                    }
                }
            }, '*');
            win.top.postMessage({ action: 'autoSaveInteractive', scoreRaw: scoreNum }, '*');
            ok = true;
        } catch (e) {}
        if (typeof win.SendResult === 'function') {
            try { win.SendResult(); ok = true; } catch (e) {}
        }
        VNEDU.appendLog(`[SCORM 100%] Đã gửi SendResult + autoSaveInteractive (score=${scoreNum}, completed).`);
        return ok;
    }

    async function runFullScormAutoSolve(autoSubmit = false) {
        if (VNEDU.license && !VNEDU.license.isLicensed()) return false;
        if (isAutoRunningScorm) return false;
        isAutoRunningScorm = true;
        let solvedSlides = 0;
        try {
            await dismissMobileStartOverlay();
            await ensureScoringSlidesLoaded();
            const firstMount = await ensureOutlineItemsMounted();
            const outlineCount = firstMount.items.length;
            let submitTitle = '';

            if (outlineCount > 0) {
                for (let idx = 0; idx < outlineCount; idx++) {
                    // On mobile Storyline, clicking an outline item collapses/unmounts the drawer — re-mount cleanly each step!
                    const { items, openedDrawer } = await ensureOutlineItemsMounted();
                    const item = items[idx];
                    if (!item) continue;
                    const el = item.querySelector('.cs-listitem') || item;
                    const txt = String(el.innerText || el.textContent || item.textContent || '').split('\n')[0].trim();
                    if (!txt) continue;
                    if (/nộp bài|submit|kết quả/i.test(txt)) {
                        submitTitle = txt;
                        continue;
                    }
                    const prevId = getActiveStorylineSlideId();
                    const clickTarget = item.querySelector('.cs-listitem, .list-item-link, a, button') || item;
                    fireStorylineTap(clickTarget);
                    if (openedDrawer) VNEDU.timers.setTimeout(closeMobileDrawerIfOpen, 220);
                    // Wait for slide transition to mount
                    for (let w = 0; w < 15; w++) {
                        await VNEDU.delay(120);
                        const nowId = getActiveStorylineSlideId();
                        if (nowId && (nowId !== prevId || w >= 4)) break;
                    }
                    await VNEDU.delay(250);
                    const res = await solveCurrentStorylineSlide();
                    if (res.solved) solvedSlides++;
                }

                if (autoSubmit && submitTitle) {
                    await VNEDU.delay(320);
                    const { items, openedDrawer } = await ensureOutlineItemsMounted();
                    const submitItem = items.find(li => {
                        const el = li.querySelector('.cs-listitem') || li;
                        return /nộp bài|submit|kết quả/i.test(String(el.getAttribute?.('data-slide-title') || el.innerText || el.textContent || ''));
                    });
                    if (submitItem) {
                        const prevId = getActiveStorylineSlideId();
                        const clickTarget = submitItem.querySelector('.cs-listitem, .list-item-link, a, button') || submitItem;
                        hydrateSubmitItemDataRef(clickTarget);
                        fireStorylineTap(clickTarget);
                        if (openedDrawer) VNEDU.timers.setTimeout(closeMobileDrawerIfOpen, 220);
                        for (let w = 0; w < 15; w++) {
                            await VNEDU.delay(120);
                            const nowId = getActiveStorylineSlideId();
                            if (nowId && nowId !== prevId) break;
                        }
                        await VNEDU.delay(550);
                        await clickStorylineSubmitButtonOnCurrentSlide();
                        await VNEDU.delay(700);
                    }
                }
            } else {
                // Linear #next walk fallback
                for (let step = 0; step < 30; step++) {
                    const prevId = getActiveStorylineSlideId();
                    const res = await solveCurrentStorylineSlide();
                    if (res.solved) solvedSlides++;
                    const nextBtn = document.getElementById('next');
                    if (!nextBtn || nextBtn.offsetParent === null || nextBtn.disabled || nextBtn.getAttribute('aria-disabled') === 'true') break;
                    nextBtn.click();
                    await VNEDU.delay(700);
                    if (getActiveStorylineSlideId() === prevId) break;
                }
            }
            VNEDU.toast(`🎉 [SCORM] Đã giải chuẩn 100% ${solvedSlides} slide câu hỏi!`, 2400);
            return solvedSlides > 0;
        } finally {
            isAutoRunningScorm = false;
        }
    }

    // Auto-solve active SCORM slide & auto-advance to next question when enabled
    const autoSolvedSlides = new Set();
    let isAutoSteppingSlide = false;
    if (VNEDU.isScormHost || /story|index_lms/i.test(location.pathname || '')) {
        VNEDU.timers.setInterval(async () => {
            if (!VNEDU.features.autoSolve || isAutoRunningScorm || isAutoSteppingSlide) return;
            if (VNEDU.license && !VNEDU.license.isLicensed()) return;
            const sid = getActiveStorylineSlideId();
            if (sid && !autoSolvedSlides.has(sid)) {
                isAutoSteppingSlide = true;
                try {
                    const res = await solveCurrentStorylineSlide();
                    if (res.solved) {
                        autoSolvedSlides.add(sid);
                        if (VNEDU.features.autoNextQuestion !== false) {
                            await VNEDU.delay(550);
                            await advanceToNextStorylineSlide(true);
                        }
                    } else if (res.reason === 'theory_or_submit_slide') {
                        autoSolvedSlides.add(sid);
                    }
                } finally {
                    isAutoSteppingSlide = false;
                }
            }
        }, 900);
    }

    /* 6. Cross-frame command listener (Parent HUD -> Outer SCORM wrapper -> Inner Storyline iframe) */
    function relayToChildFrames(msg) {
        try {
            document.querySelectorAll('iframe').forEach(fr => {
                try { fr.contentWindow?.postMessage(msg, '*'); } catch (e) {}
            });
        } catch (e) {}
    }

    let configSyncedFromParent = false;

    if (typeof win.addEventListener === 'function') {
        win.addEventListener('message', async (ev) => {
            const d = ev.data;
            if (!d || typeof d !== 'object') return;
            if (d.type === 'VNEDU_SCORM_CMD') {
                if (VNEDU.license && !VNEDU.license.isLicensed()) return;
                if (typeof d.autoNextQuestion === 'boolean') VNEDU.features.autoNextQuestion = d.autoNextQuestion;
                if (typeof d.autoSubmit === 'boolean') VNEDU.features.autoSubmit = d.autoSubmit;
                if (typeof d.autoFill === 'boolean') VNEDU.features.autoFill = d.autoFill;
                const hasChildFrames = document.querySelectorAll('iframe').length > 0;
                if (hasChildFrames) relayToChildFrames(d);
                if (d.cmd === 'complete_100') {
                    try { win.top.postMessage({ type: 'VNEDU_SCORM_ACK', cmd: d.cmd }, '*'); } catch (e) {}
                    completeScorm100(d.scoreRaw ?? 100);
                } else if (getActiveStorylineSlideId() || document.querySelector('[role="treeitem"], #slide-window, button.hamburger, .mobile-start-overlay')) {
                    try { win.top.postMessage({ type: 'VNEDU_SCORM_ACK', cmd: d.cmd }, '*'); } catch (e) {}
                    if (d.cmd === 'solve_current') {
                        const res = await solveCurrentStorylineSlide();
                        if (res.solved && VNEDU.features.autoNextQuestion !== false) {
                            await VNEDU.delay(450);
                            await advanceToNextStorylineSlide(!!VNEDU.features.autoSubmit);
                        }
                    } else if (d.cmd === 'solve_all') {
                        runFullScormAutoSolve(!!d.autoSubmit);
                    } else if (d.cmd === 'next_slide') {
                        await advanceToNextStorylineSlide(!!VNEDU.features.autoSubmit);
                    }
                }
            } else if (d.type === 'VNEDU_SYNC_CONFIG' && d.config) {
                const wasAuto = !!VNEDU.features.autoSolve;
                configSyncedFromParent = true;
                if (d.config.features) Object.assign(VNEDU.features, d.config.features);
                if (d.config.featureConfigs) Object.assign(VNEDU.featureConfigs, d.config.featureConfigs);
                if (!wasAuto && VNEDU.features.autoSolve) autoSolvedSlides.clear();
                relayToChildFrames(d);
            }
        });
    }

    // Request live config (autoSolve/autoFill/autoNextQuestion/apiKey) from top LMS frame on SCORM iframe load
    if (!VNEDU.isTopFrame && (VNEDU.isScormHost || /story|index_lms|player-compress/i.test(location.href || ''))) {
        const reqCfg = () => {
            if (configSyncedFromParent) return;
            try { win.top.postMessage({ type: 'VNEDU_REQUEST_CONFIG' }, '*'); } catch (e) {}
        };
        VNEDU.timers.setTimeout(reqCfg, 350);
        VNEDU.timers.setTimeout(reqCfg, 1400);
        VNEDU.timers.setTimeout(reqCfg, 3000);
    }

    VNEDU.scorm = {
        captureStorylineData,
        extractScoringAnswersFromSlide,
        extractSlideTier0Plan,
        labelStorylinePlanAnswers,
        extractAllScormAnswersFromBaseUrl,
        ensureScoringSlidesLoaded,
        ensureOutlineItemsMounted,
        dismissMobileStartOverlay,
        getShortAnswerKeyMap: () => shortAnswerKeyMap,
        getSlideDataCache: () => slideDataCache,
        solveCurrentStorylineSlide,
        advanceToNextStorylineSlide,
        runFullScormAutoSolve,
        completeScorm100,
        clickStorylineModel,
        setStorylineInput
    };
})(__yanz_vnedu_scope);


/* --- functions/videoSkipEngine.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const VNEDU = global.VNEDU || win.VNEDU;
    if (!VNEDU) return;

    /* ================= 1. NON-INVASIVE ANTI-PAUSE GUARD (CAPTURE-PHASE ONLY ON VIDEO/EXAM) ================= */
    function isActiveVideoOrExamContext() {
        try {
            if (document.querySelector('video, .question-wrapper[id^="question-"]')) return true;
            if (/lam-bai-thi|vao-hoc/i.test(location.pathname || '')) return true;
        } catch (e) {}
        return false;
    }

    function installAntiPauseGuard() {
        if (win.__VNEDU_ANTIPAUSE_HOOKED__ || VNEDU.isScormHost) return;
        win.__VNEDU_ANTIPAUSE_HOOKED__ = true;

        try {
            document.addEventListener('visibilitychange', (ev) => {
                if (VNEDU.features.antiFocusGuard && document.hidden && isActiveVideoOrExamContext()) {
                    ev.stopImmediatePropagation();
                }
            }, true);
        } catch (e) {}

        try {
            win.addEventListener('blur', (ev) => {
                if (VNEDU.features.antiFocusGuard && isActiveVideoOrExamContext()) {
                    ev.stopImmediatePropagation();
                }
            }, true);
        } catch (e) {}
    }
    installAntiPauseGuard();

    /* ================= 2. RELAY COMMANDS TO NESTED SCORM IFRAMES ================= */
    function broadcastToIframes(msg) {
        try {
            document.querySelectorAll('iframe').forEach(fr => {
                try { fr.contentWindow?.postMessage(msg, '*'); } catch (e) {}
            });
        } catch (e) {}
    }

    /* ================= 3. UNLOCK PLYR SEEK & SPEED ON MODULE 6 / 12 ================= */
    function unlockVideoControls() {
        document.querySelectorAll('.plyr__progress input[type="range"]').forEach(el => {
            el.style.pointerEvents = 'auto';
            el.disabled = false;
        });
        document.querySelectorAll('video').forEach(v => {
            try {
                v.controls = true;
                v.disablePictureInPicture = false;
            } catch (e) {}
        });
    }

    function setVideoPlaybackSpeed(rate = 16) {
        if (VNEDU.license && !VNEDU.license.isLicensed()) {
            VNEDU.license.showLicenseModal?.('Vui lòng kích hoạt Key YANZ-VNEDU để tăng tốc Video!');
            return 0;
        }
        const clamped = Math.max(0.5, Math.min(16, Number(rate || 16)));
        let count = 0;
        document.querySelectorAll('video, audio').forEach(m => {
            try {
                m.muted = true;
                m.playbackRate = clamped;
                if (m.paused) m.play?.().catch(() => {});
                count++;
            } catch (e) {}
        });
        if (count > 0) {
            VNEDU.toast(`⏩ Đã đặt tốc độ phát ${clamped}x (${count} media)`, 1500);
        }
        return count;
    }

    /* ================= 4. UNIVERSAL VIDEO / MEDIA / SCORM / PDF / DOC SKIP (100%) ================= */
    function resolveContextIds() {
        let courseId = VNEDU.state.courseId || '';
        let courseModuleId = VNEDU.state.courseModuleId || '';
        let itemId = VNEDU.state.itemId || '';
        let userId = VNEDU.state.userId || VNEDU.net.readVneduUserId?.() || '';

        // 1. Parse URL: /app/vao-hoc/:courseId/bai-hoc/:itemId  (NOTE: 2nd segment is hocLieu itemId, NOT courseModuleId!)
        try {
            const m = /\/vao-hoc\/([^/?#]+)\/bai-hoc\/([^/?#]+)/i.exec(location.pathname || '');
            if (m) {
                courseId = m[1] || courseId;
                if (m[2] && m[2] !== 'thong-tin' && m[2] !== 'tong-ket') {
                    if (itemId && itemId !== m[2]) {
                        // User navigated to a different lesson unit -> reset stale per-unit IDs!
                        courseModuleId = '';
                        VNEDU.state.courseModuleId = '';
                        VNEDU.state.moduleId = '';
                        VNEDU.state.activeScormMeta = null;
                        VNEDU.state.activeVideoMeta = null;
                        VNEDU.state.activeAudioMeta = null;
                        VNEDU.state.activePresentationMeta = null;
                        VNEDU.state.activeFreeMeta = null;
                    }
                    itemId = m[2];
                    VNEDU.state.itemId = itemId;
                }
                VNEDU.state.courseId = courseId;
            }
        } catch (e) {}

        // 2. Parse exact IDs directly from SCORM player iframe src (?id=itemId&c=courseId&cmId=courseModuleId&_t=jwt)
        try {
            const fr = document.querySelector('iframe[src*="lessonScormPlayer"], iframe[src*="cmId="]');
            if (fr?.src) {
                const sp = new URL(fr.src, location.href).searchParams;
                const fItem = sp.get('id') || '';
                const fCid = sp.get('c') || '';
                const fCmId = sp.get('cmId') || '';
                const fTok = sp.get('_t') || '';
                if (fCid) { courseId = fCid; VNEDU.state.courseId = fCid; }
                if (fItem) { itemId = fItem; VNEDU.state.itemId = fItem; }
                if (fCmId) { courseModuleId = fCmId; VNEDU.state.courseModuleId = fCmId; }
                if (fTok && !VNEDU.state.jwtToken) VNEDU.state.jwtToken = fTok;
            }
        } catch (e) {}

        // 3. Look up exact courseModuleId & moduleId from courseUnits (enjoin -> courseHoclieus)
        if (itemId && Array.isArray(VNEDU.state.courseUnits) && VNEDU.state.courseUnits.length > 0) {
            const u = VNEDU.state.courseUnits.find(x => x.id === itemId);
            if (u) {
                if (!courseModuleId && u.courseModuleId) {
                    courseModuleId = u.courseModuleId;
                    VNEDU.state.courseModuleId = courseModuleId;
                }
                if (!VNEDU.state.moduleId && u.moduleId) {
                    VNEDU.state.moduleId = u.moduleId;
                }
            }
        }

        return { courseId, courseModuleId, itemId, userId };
    }

    function syncPiniaCourseCompletion(courseId, itemId, progress = 100, completionState = 1) {
        if (!courseId || !itemId) return false;
        try {
            const app = document.querySelector('#app')?.__vue_app__;
            const pinia = app?.config?.globalProperties?.$pinia;
            const stores = pinia?._s;
            if (stores && typeof stores.forEach === 'function') {
                let updated = false;
                stores.forEach((store) => {
                    if (store && typeof store.updateCourseCompletion === 'function') {
                        try {
                            store.updateCourseCompletion(String(courseId), String(itemId), {
                                result_percent: Number(progress),
                                completion_state: Number(completionState)
                            });
                            updated = true;
                        } catch (e) {}
                    }
                });
                return updated;
            }
        } catch (e) {}
        return false;
    }

    /* Module 6: Native Video (handles backend is_abnormal anti-seek cleanly!) */
    async function skipNativeVideoModule6() {
        unlockVideoControls();
        const { courseId, courseModuleId, itemId, userId } = resolveContextIds();
        const videoEl = document.querySelector('video');
        const duration = Number(videoEl?.duration || VNEDU.state.activeVideoMeta?.duration || 120);
        const lessonVideoId = VNEDU.state.activeVideoMeta?.lessonVideoId || itemId;

        if (!lessonVideoId || !courseId || !courseModuleId) {
            if (videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 1) {
                videoEl.muted = true;
                videoEl.playbackRate = 16;
                videoEl.play?.().catch(() => {});
                VNEDU.toast('⏩ Chưa đủ ID video — đang tua nhanh 16x tự động!', 2200);
                return true;
            }
            return false;
        }

        const safeDur = Number.isFinite(duration) && duration > 0 ? duration : 120;
        const basePayload = {
            lesson_video_id: lessonVideoId,
            student_id: userId,
            durationVideo: safeDur,
            course_id: courseId,
            course_module_id: courseModuleId
        };

        // Try direct 100% completion WITHOUT action:"seek" first
        const directRes = await VNEDU.net.callVneduApi('/module/lms/service/lessonVideoInteractive/saveUserInteractive', {
            data: { ...basePayload, resultPercent: '100.00', time_suspend: safeDur }
        });

        if (directRes?.data?.success && !directRes?.data?.data?.is_abnormal) {
            const prog = Number(directRes.data.data?.progress ?? 100);
            const cState = Number(directRes.data.data?.completion_state ?? 1);
            syncPiniaCourseCompletion(courseId, lessonVideoId, prog, cState);
            VNEDU.appendLog(`[Video Mod 6] Hoàn thành trực tiếp ${prog}% (state=${cState}).`);
            VNEDU.toast(`✅ Đã bỏ qua Video (Module 6) -> ${prog}%!`, 2200);
            if (videoEl) {
                try { videoEl.pause(); } catch (e) {}
            }
            return true;
        }

        // If backend anti-seek returns is_abnormal === 1, step safely in <4.5s increments (below the 5s seek threshold!)
        let curT = Number(directRes?.data?.data?.last_time_action ?? videoEl?.currentTime ?? 0);
        if (!Number.isFinite(curT) || curT < 0) curT = 0;
        VNEDU.toast('🛡️ Video bật chống tua — đang đẩy tiến độ an toàn từng bước...', 2400);

        const stepSec = 4;
        let maxTicks = Math.min(180, Math.ceil((safeDur - curT) / stepSec) + 2);
        while (curT < safeDur && maxTicks-- > 0) {
            curT = Math.min(safeDur, curT + stepSec);
            const pct = ((curT / safeDur) * 100).toFixed(2);
            const r = await VNEDU.net.callVneduApi('/module/lms/service/lessonVideoInteractive/saveUserInteractive', {
                data: { ...basePayload, resultPercent: pct, time_suspend: curT }
            });
            if (r?.data?.data?.completion_state === 1 || Number(r?.data?.data?.progress) >= 100) {
                syncPiniaCourseCompletion(courseId, lessonVideoId, Number(r.data.data?.progress ?? 100), 1);
                VNEDU.appendLog(`[Video Mod 6] Hoàn thành an toàn 100% tại t=${curT.toFixed(1)}s.`);
                VNEDU.toast('✅ Đã hoàn thành Video 100% (chế độ an toàn)!', 2200);
                if (videoEl) { try { videoEl.pause(); } catch (e) {} }
                return true;
            }
            if (r?.data?.data?.is_abnormal === 1) {
                if (videoEl) {
                    videoEl.muted = true;
                    videoEl.playbackRate = Math.min(16, Number(VNEDU.featureConfigs.videoSpeed || 8));
                    videoEl.play?.().catch(() => {});
                }
                VNEDU.appendLog('[Video Mod 6] Server giới hạn thời gian thực -> chuyển sang phát tăng tốc tự động.');
                VNEDU.toast('⏩ Server check thời gian thực — đã bật tăng tốc phát video!', 2400);
                return true;
            }
            await VNEDU.delay(180);
        }
        return true;
    }

    /* Module 12: Embed Video / YouTube / PhET / Hoc10 (no abnormal seek guard) */
    async function skipEmbedVideoModule12() {
        const { courseId, courseModuleId, itemId } = resolveContextIds();
        const vidId = VNEDU.state.activeVideoMeta?.lessonVideoEmbedId || itemId;
        if (!vidId || !courseId || !courseModuleId) return false;
        const payload = {
            lesson_video_embed_id: vidId,
            course_id: courseId,
            course_module_id: courseModuleId,
            result_percent: 100,
            durationVideo: 100,
            time_suspend: 100
        };
        const r = await VNEDU.net.callVneduApi('/module/lms/service/lessonVideoEmbedInteractive/saveUserInteractive', { data: payload });
        if (r?.data?.success) {
            const prog = Number(r.data.data?.progress ?? 100);
            syncPiniaCourseCompletion(courseId, vidId, prog, Number(r.data.data?.completion_state ?? 1));
            VNEDU.appendLog(`[Video Embed Mod 12] Hoàn thành ${prog}%.`);
            VNEDU.toast(`✅ Đã bỏ qua Video Embed / YouTube -> ${prog}%!`, 2200);
            return true;
        }
        return false;
    }

    /* Module 23: Audio Lesson */
    async function skipAudioModule23() {
        const { courseId, courseModuleId, itemId, userId } = resolveContextIds();
        const audioId = VNEDU.state.activeAudioMeta?.lessonAudioId || itemId;
        if (!audioId || !courseId || !courseModuleId) return false;
        const r = await VNEDU.net.callVneduApi('/module/lms/service/lessonAudioInteractive/saveUserInteractive', {
            data: { lesson_audio_id: audioId, student_id: userId, course_id: courseId, course_module_id: courseModuleId, resultPercent: 100 }
        });
        if (r?.data?.success) {
            syncPiniaCourseCompletion(courseId, audioId, Number(r.data.data?.progress ?? 100), Number(r.data.data?.completion_state ?? 1));
            VNEDU.appendLog('[Audio Mod 23] Hoàn thành 100%.');
            VNEDU.toast('✅ Đã bỏ qua bài Audio -> 100%!', 2000);
            return true;
        }
        return false;
    }

    /* Module 3: Presentation / Slide / PDF */
    async function skipPresentationModule3() {
        const { courseId, courseModuleId, itemId } = resolveContextIds();
        const pId = VNEDU.state.activePresentationMeta?.itemId || itemId;
        if (!pId || !courseId || !courseModuleId) return false;
        const total = Math.max(1, Number(VNEDU.state.activePresentationMeta?.totalPage || 1));
        const r = await VNEDU.net.callVneduApi('/module/lms/service/lessonPresentationInteractive/saveUserInteractive', {
            data: {
                lesson_presentation_id: pId,
                course_id: courseId,
                course_module_id: courseModuleId,
                result_percent: 100,
                check: 1,
                check_page: 1,
                process: total
            }
        });
        if (r?.data?.success) {
            syncPiniaCourseCompletion(courseId, pId, Number(r.data.data?.progress ?? 100), Number(r.data.data?.completion_state ?? 1));
            VNEDU.appendLog('[Presentation Mod 3] Hoàn thành bài giảng Slide/PDF 100%.');
            VNEDU.toast('✅ Đã hoàn thành Slide/PDF -> 100%!', 2000);
            return true;
        }
        return false;
    }

    /* Module 7: Free Document Lesson */
    async function skipFreeDocModule7() {
        const { courseId, courseModuleId, itemId } = resolveContextIds();
        const fId = VNEDU.state.activeFreeMeta?.itemId || itemId;
        if (!fId || !courseId || !courseModuleId) return false;
        const r = await VNEDU.net.callVneduApi('/module/lms/service/lessonFreeInteractive/saveUserInteractive', {
            data: { lesson_free_id: fId, course_id: courseId, course_module_id: courseModuleId, result_percent: 100 }
        });
        if (r?.data?.success) {
            syncPiniaCourseCompletion(courseId, fId, Number(r.data.data?.progress ?? 100), Number(r.data.data?.completion_state ?? 1));
            VNEDU.appendLog('[Document Mod 7] Hoàn thành tài liệu 100%.');
            VNEDU.toast('✅ Đã hoàn thành Tài liệu -> 100%!', 2000);
            return true;
        }
        return false;
    }

    /* Module 5: SCORM Lesson (Theory/Video/Interactive) */
    async function skipScormModule5(scoreRaw = 100) {
        await hydrateUnitMetaIfMissing();
        const scoreNum = Math.min(100, Math.max(0, Number(scoreRaw ?? 100)));
        const { courseId, courseModuleId, itemId } = resolveContextIds();

        // 1. Trigger inside child SCORM iframe (edu-lms.lms.vnedu.vn) to stop embedded media + commit SCORM API
        broadcastToIframes({ type: 'VNEDU_SCORM_CMD', cmd: 'complete_100', scoreRaw: scoreNum });

        // 2. Fire ThamGiaNhiemVuModule5_V2 native window message listener (BOTH SendResult + autoSaveInteractive!)
        //    SendResult sends lesson_status="completed" + progress_measure="1" (required for Video/Theory SCORM!),
        //    and autoSaveInteractive updates score_raw + calls updateCourseCompletion() in Vue!
        try {
            win.postMessage({
                message: 'SendResult',
                type: 'scorm',
                data: {
                    suspendData: '',
                    isComplete: true,
                    completeRatio: 100,
                    timeLearned: 900,
                    point: scoreNum,
                    dataUserInterActive: {
                        lesson_status: 'completed',
                        credit: '',
                        entry: '',
                        exit: 'normal',
                        lesson_location: '',
                        lesson_mode: '',
                        session_time: '00:15:00',
                        suspend_data: '',
                        total_time: '00:15:00',
                        progress_measure: '1',
                        score_max: '100',
                        score_min: '0',
                        score_raw: String(scoreNum),
                        scaled: String(scoreNum / 100),
                        pattern: 'PT0H15M0S',
                        success_status: 'passed',
                        slide_id: '',
                        objectives_id: '',
                        result: '',
                        student_response: '',
                        latency: '',
                        time: '',
                        type: '',
                        weighting: '',
                        slide_states: ''
                    }
                }
            }, '*');
            win.postMessage({ action: 'autoSaveInteractive', scoreRaw: scoreNum }, '*');
        } catch (e) {}

        // 3. Direct multipart/form-data API fallback (guarantees 100% save + verifies real backend progress!)
        const scormId = VNEDU.state.activeScormMeta?.scormIdActive;
        const scormVer = VNEDU.state.activeScormMeta?.scormVersion || '2004 4th Edition';
        if (scormId && courseId && courseModuleId) {
            const r = await VNEDU.net.callVneduApi('/module/lms/service/lessonScormInteractive/saveUserInteractive', {
                data: {
                    lesson_status: 'completed',
                    exit: 'normal',
                    progress_measure: '1',
                    score_max: '100',
                    score_min: '0',
                    score_raw: String(scoreNum),
                    scaled: String(scoreNum / 100),
                    pattern: 'PT0H15M0S',
                    success_status: 'passed',
                    suspend_data: '',
                    suspend_data_full: '',
                    slide_states: '',
                    version: scormVer,
                    course_id: courseId,
                    lesson_scorm_id: scormId,
                    course_module_id: courseModuleId
                }
            });
            if (r?.data?.success) {
                const prog = Number(r.data.data?.progress ?? 100);
                const cState = Number(r.data.data?.completion_state ?? (prog >= 100 ? 1 : 0));
                syncPiniaCourseCompletion(courseId, itemId || scormId, prog, cState);
                VNEDU.appendLog(`[SCORM Mod 5] Server xác nhận ${prog}% (completion_state=${cState}).`);
                VNEDU.toast(`✅ Đã hoàn thành bài giảng SCORM -> ${prog}%!`, 2200);
                return true;
            }
            VNEDU.appendLog(`[SCORM Mod 5] API trả về: HTTP ${r?.status} ${(r?.raw || r?.error || '').slice(0, 120)}`);
        }
        VNEDU.toast('✅ Đã gửi tín hiệu hoàn thành SCORM 100%!', 2000);
        return true;
    }

    /* Late-injection hydration (works for Mobile Bookmarklet & F5 after opening any lesson!) */
    async function hydrateUnitMetaIfMissing() {
        let { courseId, courseModuleId, itemId } = resolveContextIds();
        try {
            // 1. If courseModuleId is unknown (URL only carries itemId!), fetch course enjoin -> courseHoclieus
            if (!courseModuleId && courseId && itemId) {
                const enj = await VNEDU.net.callVneduApi('/service/course/enjoin', { id: courseId });
                if (enj?.data) {
                    VNEDU.solver?.ingestVneduPacket?.('/service/course/enjoin', enj.data);
                    ({ courseId, courseModuleId, itemId } = resolveContextIds());
                }
            }
            // 2. Fetch exact unit details via getNhiemVuStudyInformation (also populates hocLieu.path for Mobile CORS SCORM!)
            const needInfo = !VNEDU.state.moduleId || !VNEDU.state.itemId ||
                ((VNEDU.state.moduleId === '5' || !!document.querySelector('iframe[src*="lessonScormPlayer"], iframe[src*="edu-lms"]')) && !VNEDU.state.activeScormMeta?.scormPath);
            if (courseModuleId && needInfo) {
                const info = await VNEDU.net.callVneduApi('/service/study/getNhiemVuStudyInformation', { nhiemVuId: courseModuleId });
                const d = info?.data?.data || info?.data;
                if (d?.courseModule) {
                    VNEDU.state.courseId = String(d.courseModule.course_id || courseId || '');
                    VNEDU.state.courseModuleId = String(d.courseModule.id || courseModuleId);
                    VNEDU.state.moduleId = String(d.courseModule.module_id || '');
                    if (d.hocLieu?.id) VNEDU.state.itemId = String(d.hocLieu.id);
                    if (d.hocLieu?.title) VNEDU.state.activeUnitTitle = String(d.hocLieu.title);
                    if (d.hocLieu?.path) {
                        VNEDU.state.activeScormMeta = Object.assign({}, VNEDU.state.activeScormMeta || {}, {
                            scormPath: String(d.hocLieu.path).replace(/^\/+/, ''),
                            indexPath: String(d.hocLieu.index_path || 'index_lms.html'),
                            scormVersion: String(d.hocLieu.version || VNEDU.state.activeScormMeta?.scormVersion || '2004 4th Edition')
                        });
                    }
                    ({ courseId, courseModuleId, itemId } = resolveContextIds());
                }
            }
            // 3. Fetch module-specific study metadata if missing
            const mod = String(VNEDU.state.moduleId || '');
            if (mod === '5' && itemId && courseId && courseModuleId && !VNEDU.state.activeScormMeta?.scormIdActive) {
                const sc = await VNEDU.net.callVneduApi('/module/lms/service/lessonScorm/study', {
                    id: itemId, cid: courseId, cMId: courseModuleId, reset: 0
                });
                const sd = sc?.data?.data;
                if (sd?.scormIdActive) {
                    if (sd.studentId) VNEDU.state.userId = String(sd.studentId);
                    VNEDU.state.activeScormMeta = Object.assign({}, VNEDU.state.activeScormMeta || {}, {
                        scormIdActive: String(sd.scormIdActive),
                        scormVersion: String(sd.scormVersion || '2004 4th Edition')
                    });
                }
            } else if (mod === '6' && itemId && courseId && courseModuleId && !VNEDU.state.activeVideoMeta?.lessonVideoId) {
                const vs = await VNEDU.net.callVneduApi('/module/lms/service/lessonVideo/study', {
                    id: itemId, cid: courseId, cMId: courseModuleId
                });
                if (vs?.data) VNEDU.solver?.ingestVneduPacket?.('/module/lms/service/lessonVideo/study', vs.data);
            } else if (mod === '12' && itemId && courseId && courseModuleId && !VNEDU.state.activeVideoMeta?.lessonVideoEmbedId) {
                const ve = await VNEDU.net.callVneduApi('/module/lmsCourse/service/lessonVideoEmbed/study', {
                    id: itemId, cid: courseId, cMId: courseModuleId
                });
                if (ve?.data) VNEDU.solver?.ingestVneduPacket?.('/module/lmsCourse/service/lessonVideoEmbed/study', ve.data);
            }
        } catch (e) {}
    }

    /* Unified Smart Skip dispatcher */
    async function skipCurrentMediaUnit() {
        if (VNEDU.license && !VNEDU.license.isLicensed()) {
            VNEDU.license.showLicenseModal?.('Vui lòng kích hoạt Key YANZ-VNEDU để bỏ qua Video!');
            return false;
        }
        await hydrateUnitMetaIfMissing();
        const mod = String(VNEDU.state.moduleId || '');
        if (mod === '6' || document.querySelector('video[id^="video-"], .plyr video')) return await skipNativeVideoModule6();
        if (mod === '12') return await skipEmbedVideoModule12();
        if (mod === '23' || document.querySelector('audio')) return await skipAudioModule23();
        if (mod === '3') return await skipPresentationModule3();
        if (mod === '7') return await skipFreeDocModule7();
        if (mod === '5' || document.querySelector('iframe[src*="lessonScormPlayer"], iframe[src*="scorm-player"], iframe[src*="edu-lms"]')) {
            return await skipScormModule5(100);
        }
        // Generic fallback: fast-forward any HTML5 video on page
        const cnt = setVideoPlaybackSpeed(VNEDU.featureConfigs.videoSpeed || 16);
        if (cnt > 0) return true;
        VNEDU.toast('ℹ️ Không phát hiện Video/SCORM/Slide đang mở trên trang này.', 2000);
        return false;
    }

    /* ================= 5. SIDEBAR AUTO-NEXT INCOMPLETE UNIT (VaoHoc.js + Mobile Top-bar Fallback) ================= */
    function clickNextIncompleteCourseUnit() {
        const unitBtns = Array.from(document.querySelectorAll('button[id^="hocLieu-"]'));
        if (unitBtns.length > 0) {
            const curIdx = unitBtns.findIndex(b =>
                b.className.includes('bg-xanh') ||
                b.className.includes('active') ||
                (VNEDU.state.itemId && b.id === `hocLieu-${VNEDU.state.itemId}`) ||
                (VNEDU.state.courseModuleId && b.id.includes(VNEDU.state.courseModuleId))
            );
            for (let i = Math.max(0, curIdx + 1); i < unitBtns.length; i++) {
                const btn = unitBtns[i];
                const txt = String(btn.innerText || btn.textContent || '').toLowerCase();
                const hasDoneIcon = !!btn.querySelector('img[alt="checkbox-circle-select"], img[src*="checkbox-circle-select"], svg.text-green-500, .text-check-ok, [class*="complete"]');
                if (!hasDoneIcon && !txt.includes('100%')) {
                    btn.click();
                    VNEDU.toast(`➡️ Chuyển bài tiếp: ${txt.split('\n')[0].slice(0, 40)}`, 1600);
                    return true;
                }
            }
        }
        // Mobile fallback when left sidebar is collapsed: click vnEdu top-bar "Tiếp theo" button
        const topNext = Array.from(document.querySelectorAll('button, a')).find(b =>
            !b.disabled && /^tiếp theo$/i.test(String(b.innerText || b.textContent || '').trim())
        );
        if (topNext) {
            topNext.click();
            VNEDU.toast('➡️ Chuyển sang mục học tiếp theo!', 1500);
            return true;
        }
        return false;
    }

    // Auto-skip listener when a media unit loads and user enabled autoSkipVideo
    VNEDU.events.on('mediaUnitLoaded', (meta) => {
        if (!VNEDU.features.autoSkipVideo) return;
        if (VNEDU.license && !VNEDU.license.isLicensed()) return;
        if (meta?.type === 'scorm' && meta?.isPractice) return;
        VNEDU.timers.setTimeout(async () => {
            const ok = await skipCurrentMediaUnit();
            if (ok && VNEDU.features.autoNextLesson) {
                await VNEDU.delay(1400);
                clickNextIncompleteCourseUnit();
            }
        }, 900);
    });

    VNEDU.media = {
        unlockVideoControls,
        setVideoPlaybackSpeed,
        resolveContextIds,
        syncPiniaCourseCompletion,
        skipNativeVideoModule6,
        skipEmbedVideoModule12,
        skipAudioModule23,
        skipPresentationModule3,
        skipFreeDocModule7,
        skipScormModule5,
        hydrateUnitMetaIfMissing,
        skipCurrentMediaUnit,
        clickNextIncompleteCourseUnit,
        broadcastToIframes
    };
})(__yanz_vnedu_scope);


/* --- functions/examEngine.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const VNEDU = global.VNEDU || win.VNEDU;
    if (!VNEDU) return;

    /* ================= UNIVERSAL COC QUIZ / EXAM / IN-VIDEO QUESTION ENGINE (ALL 9 TYPES) ================= */
    let isRunningBatch = false;
    const filledQuestionIds = new Set();

    function setNativeValue(el, value) {
        if (!el) return false;
        const str = String(value ?? '');
        try {
            el.focus?.();
            const proto = el.tagName === 'TEXTAREA'
                ? HTMLTextAreaElement.prototype
                : (el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype);
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(el, str);
            else el.value = str;
            try {
                el.dispatchEvent(new InputEvent('input', { bubbles: true, data: str, inputType: 'insertText' }));
            } catch (e) {
                el.dispatchEvent(new Event('input', { bubbles: true }));
            }
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Enter' }));
            el.dispatchEvent(new Event('blur', { bubbles: true }));
            return true;
        } catch (e) {
            return false;
        }
    }

    /* 1. EXTRACT QUESTION SPEC FROM RAW PACKET + LIVE VUE 3 DOM (LOSSLESS MATHJAX LATEX + IMAGES!) */
    function getAttachOptionButtons(wrapper) {
        return Array.from(wrapper.querySelectorAll('button')).filter(b => {
            const cls = String(b.className || '');
            const t = String(b.innerText || b.textContent || '').trim();
            return (/^[A-H]$/i.test(t)) && (cls.includes('w-[42px]') || cls.includes('rounded-full') || cls.includes('uppercase'));
        });
    }

    function extractQuestionSpecFromWrapper(wrapper) {
        if (!wrapper) return null;
        const qId = String(wrapper.id || '').replace(/^question-/, '').trim();
        const baseQId = qId.replace(/_\d+$/, '');
        const rawQ = (qId && VNEDU.state.examQuestions.get(qId)) || (baseQId && VNEDU.state.examQuestions.get(baseQId)) || null;

        // Shared passage/context for grouped CTGDPT 2018 questions (#question-group-...)
        const groupEl = wrapper.querySelector('[id^="question-group-"]');
        let groupDesc = rawQ?.group_desc ? VNEDU.solver.htmlToCleanMathText(rawQ.group_desc) : '';
        if (!groupDesc && groupEl) groupDesc = VNEDU.solver.domElementToCleanMathText(groupEl);

        // Collect all images (from raw HTML + live <img> inside wrapper)
        const imgUrls = new Set();
        if (rawQ?.group_desc) VNEDU.solver.extractImagesFromHtml(rawQ.group_desc).forEach(u => imgUrls.add(u));
        if (rawQ?.content) VNEDU.solver.extractImagesFromHtml(rawQ.content).forEach(u => imgUrls.add(u));
        wrapper.querySelectorAll('img[src]').forEach(im => {
            const src = im.getAttribute('src') || im.src || '';
            if (src && !/codecogs|gif\.latex|data:image\/svg|icon|avatar/i.test(src)) imgUrls.add(src);
        });

        // Audio inside question
        const audEl = wrapper.querySelector('audio source[src], audio[src]');
        const audioUrl = audEl ? (audEl.getAttribute('src') || audEl.src || '') : '';

        // Detect exact question type from rawQ.type_code or DOM structure
        let qType = String(rawQ?.type_code || rawQ?.type_code_text || '').toLowerCase();
        const tableEl = wrapper.querySelector('table.table-question');
        const radios = Array.from(wrapper.querySelectorAll(`input[type="radio"][name="question-${qId}-ans"], input[type="radio"]:not([name^="selected_answers"])`));
        const checkboxes = Array.from(wrapper.querySelectorAll(`input[type="checkbox"][name="question-${qId}-ans"], input[type="checkbox"]`));
        const matchSvg = wrapper.querySelector(`svg[id^="svg_"]`);
        const dragItems = Array.from(wrapper.querySelectorAll(`.drag_item_${qId}, .drag[draggable="true"]`));
        const missingInputs = Array.from(wrapper.querySelectorAll(`.value_${qId}, select[id^="value_"], input[id^="value_"]`));
        const freeTextarea = wrapper.querySelector('textarea');
        const ckEditable = wrapper.querySelector('.ck-editor__editable, .cke');
        const attachBtns = getAttachOptionButtons(wrapper);

        if (!qType) {
            if (tableEl) qType = 'table';
            else if (matchSvg || wrapper.querySelector('[id^="dot-col1-"]')) qType = 'matching';
            else if (dragItems.length > 0) qType = 'drag_drop';
            else if (missingInputs.length > 0) qType = 'select_missing_word';
            else if (checkboxes.length >= 2) qType = 'multiple_choice';
            else if (radios.length >= 2) qType = 'single_choice';
            else if (attachBtns.length >= 2) qType = attachBtns.some(b => String(b.className || '').includes('rounded-[2px]')) ? 'multiple_choice' : 'single_choice';
            else if (ckEditable) qType = 'essay';
            else if (freeTextarea) qType = 'free_text';
            else qType = 'single_choice';
        }

        // Extract stem text (prefer raw LaTeX from intercepted startBaiThi packet, fallback lossless MathJax DOM)
        let stem = rawQ?.content ? VNEDU.solver.htmlToCleanMathText(rawQ.content) : '';
        if (!stem) {
            const stemEl = wrapper.querySelector('.text-base.font-semibold, .question-content, .font-semibold') || wrapper;
            stem = VNEDU.solver.domElementToCleanMathText(stemEl);
        }

        const spec = {
            id: qId,
            type: qType,
            stem,
            groupDesc,
            options: [],
            rows: [],
            cols: [],
            col1: [],
            col2: [],
            blanks: [],
            dropZones: [],
            dragItems: [],
            imageUrls: [...imgUrls],
            audioUrl,
            wrapper
        };

        // Populate type-specific options/structures
        if (qType === 'single_choice' || qType === 'true_false' || qType === 'multiple_choice') {
            if (Array.isArray(rawQ?.answers) && rawQ.answers.length > 0) {
                spec.options = rawQ.answers.map(a => {
                    if (a?.content) VNEDU.solver.extractImagesFromHtml(a.content).forEach(u => imgUrls.add(u));
                    return VNEDU.solver.htmlToCleanMathText(a?.content || a?.text || '');
                });
                spec.imageUrls = [...imgUrls];
            } else {
                const inputs = qType === 'multiple_choice' ? checkboxes : radios;
                if (inputs.length > 0) {
                    spec.options = inputs.map(inp => {
                        const lbl = inp.closest('label') || wrapper.querySelector(`label[for="${inp.id}"]`) || inp.parentElement;
                        return VNEDU.solver.domElementToCleanMathText(lbl);
                    });
                } else if (attachBtns.length > 0) {
                    spec.options = attachBtns.map(b => String(b.innerText || b.textContent || '').trim().toUpperCase());
                }
            }
        } else if (qType === 'table') {
            if (rawQ?.answers?.cols && rawQ?.answers?.rows) {
                spec.cols = rawQ.answers.cols.map(c => VNEDU.solver.htmlToCleanMathText(c?.content ?? c));
                spec.rows = rawQ.answers.rows.map(r => VNEDU.solver.htmlToCleanMathText(r?.content ?? r));
            } else if (tableEl) {
                const ths = Array.from(tableEl.querySelectorAll('thead th, tr:first-child th')).slice(1);
                spec.cols = ths.map(th => VNEDU.solver.domElementToCleanMathText(th));
                const trs = Array.from(tableEl.querySelectorAll('tbody tr'));
                spec.rows = trs.map(tr => VNEDU.solver.domElementToCleanMathText(tr.querySelector('td')));
            }
        } else if (qType === 'matching') {
            if (rawQ?.answers?.column1 && rawQ?.answers?.column2) {
                spec.col1 = rawQ.answers.column1.map(c => VNEDU.solver.htmlToCleanMathText(c?.content ?? c));
                spec.col2 = rawQ.answers.column2.map(c => VNEDU.solver.htmlToCleanMathText(c?.content ?? c));
            } else {
                const d1 = Array.from(wrapper.querySelectorAll(`[id^="dot-col1-${qId}-"]`));
                const d2 = Array.from(wrapper.querySelectorAll(`[id^="dot-col2-${qId}-"]`));
                spec.col1 = d1.map(d => VNEDU.solver.domElementToCleanMathText(d.parentElement));
                spec.col2 = d2.map(d => VNEDU.solver.domElementToCleanMathText(d.parentElement));
            }
        } else if (qType === 'select_missing_word') {
            spec.blanks = missingInputs.map(el => {
                const ch = el.dataset?.char || String(el.id || '').split('_').pop() || '';
                const opts = el.tagName === 'SELECT'
                    ? Array.from(el.options).map(o => String(o.value || o.textContent || '').trim()).filter(Boolean)
                    : [];
                return { char: ch, options: opts, el };
            });
        } else if (qType === 'drag_drop') {
            const zones = Array.from(wrapper.querySelectorAll(`.drop_zone_${qId} .drop, .drop[id^="value_"]`));
            spec.dropZones = zones.map((z, idx) => {
                const inp = wrapper.querySelector(`input.${z.id}`);
                const no = inp?.dataset?.no ?? String(idx);
                const ch = String(z.id || '').split('_')[1] || String.fromCharCode(97 + idx);
                return { id: z.id, no, char: ch, el: z };
            });
            spec.dragItems = dragItems.map((it, idx) => ({
                id: it.id,
                no: it.dataset?.no ?? String(idx),
                text: String(it.innerText || it.textContent || '').trim(),
                el: it
            }));
        }

        return spec;
    }

    /* 2. FILL ANSWER CLEANLY INTO LIVE VUE 3 DOM FOR ALL 9 QUESTION TYPES */
    function fillQuestionDom(spec, meta) {
        if (!spec?.wrapper || !meta) return false;
        const w = spec.wrapper;
        const qId = spec.id;
        const qType = spec.type;

        try {
            if (qType === 'single_choice' || qType === 'true_false') {
                const radios = Array.from(w.querySelectorAll(`input[type="radio"][name="question-${qId}-ans"], input[type="radio"]:not([name^="selected_answers"])`));
                let targetIdx = typeof meta.index === 'number' && meta.index >= 0 ? meta.index : -1;
                if (targetIdx < 0 && meta.answer) {
                    const res = VNEDU.solver.resolveSingleOption(meta.answer, spec.options);
                    targetIdx = res.index;
                }
                if (radios.length === 0) {
                    // QuestionDisplayAttach circle letter buttons (A/B/C/D)
                    const aBtns = getAttachOptionButtons(w);
                    const btn = aBtns[targetIdx];
                    if (!btn || btn.disabled) return false;
                    if (!String(btn.className || '').includes('bg-xanh')) btn.click();
                    return true;
                }
                const isZeroBased = radios.some(r => String(r.value) === '0');
                const target = (isZeroBased ? radios.find(r => Number(r.value) === targetIdx) : null) || radios[targetIdx];
                if (!target || target.disabled) return false;
                if (!target.checked) {
                    const lbl = target.closest('label') || (target.id ? w.querySelector(`label[for="${target.id}"]`) : null);
                    target.focus?.();
                    if (lbl && lbl !== target) lbl.click();
                    if (!target.checked) target.click();
                    if (!target.checked) {
                        target.checked = true;
                        target.dispatchEvent(new Event('input', { bubbles: true }));
                        target.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                }
                return true;
            }

            if (qType === 'multiple_choice') {
                const boxes = Array.from(w.querySelectorAll(`input[type="checkbox"][name="question-${qId}-ans"], input[type="checkbox"]`));
                const wanted = new Set(Array.isArray(meta.indices) ? meta.indices.map(Number) : []);
                if (wanted.size === 0) return false;
                if (boxes.length === 0) {
                    const aBtns = getAttachOptionButtons(w);
                    if (aBtns.length === 0) return false;
                    aBtns.forEach((btn, idx) => {
                        const isSel = String(btn.className || '').includes('bg-xanh');
                        if (wanted.has(idx) !== isSel) btn.click();
                    });
                    return true;
                }
                const isZeroBased = boxes.some(b => String(b.value) === '0');
                let changed = 0;
                boxes.forEach((cb, idx) => {
                    if (cb.disabled) return;
                    const valIdx = (isZeroBased && Number.isFinite(Number(cb.value)) && cb.value !== '') ? Number(cb.value) : idx;
                    const shouldCheck = wanted.has(valIdx);
                    if (cb.checked !== shouldCheck) {
                        const lbl = cb.closest('label') || (cb.id ? w.querySelector(`label[for="${cb.id}"]`) : null);
                        if (lbl && lbl !== cb) lbl.click();
                        if (cb.checked !== shouldCheck) cb.click();
                        if (cb.checked !== shouldCheck) {
                            cb.checked = shouldCheck;
                            cb.dispatchEvent(new Event('input', { bubbles: true }));
                            cb.dispatchEvent(new Event('change', { bubbles: true }));
                        }
                        changed++;
                    }
                });
                return changed > 0 || wanted.size > 0;
            }

            if (qType === 'table') {
                const rows = Array.isArray(meta.rows) ? meta.rows : [];
                if (rows.length === 0) return false;
                let filled = 0;
                const trList = Array.from(w.querySelectorAll('table.table-question tbody tr, tbody tr'));
                rows.forEach((colIdx, rowIdx) => {
                    const namedRadios = Array.from(w.querySelectorAll(`input[type="radio"][name="selected_answers[${qId}][${rowIdx}]"]`));
                    const rowRadios = namedRadios.length > 0 ? namedRadios : Array.from(trList[rowIdx]?.querySelectorAll('input[type="radio"]') || []);
                    const isZeroBased = rowRadios.some(r => String(r.value) === '0');
                    const radio = (isZeroBased ? rowRadios.find(r => String(r.value) === String(colIdx)) : null) || rowRadios[colIdx];
                    if (radio && !radio.disabled) {
                        if (!radio.checked) {
                            radio.click();
                            if (!radio.checked) {
                                radio.checked = true;
                                radio.dispatchEvent(new Event('input', { bubbles: true }));
                                radio.dispatchEvent(new Event('change', { bubbles: true }));
                            }
                        }
                        filled++;
                    }
                });
                return filled > 0;
            }

            if (qType === 'free_text') {
                const ta = w.querySelector('textarea, input[type="text"], input[type="number"], input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"]):not([type="button"]):not([type="submit"])');
                if (!ta || ta.disabled) return false;
                return setNativeValue(ta, meta.answer);
            }

            if (qType === 'select_missing_word') {
                const blanks = meta.blanks && typeof meta.blanks === 'object' ? meta.blanks : {};
                let filled = 0;
                for (const b of (spec.blanks || [])) {
                    const val = blanks[b.char] ?? blanks[b.char.toLowerCase()] ?? blanks[b.char.toUpperCase()];
                    if (val === undefined || val === null || !b.el || b.el.disabled) continue;
                    if (b.el.tagName === 'SELECT') {
                        const matchOpt = Array.from(b.el.options).find(o =>
                            String(o.value).trim().toLowerCase() === String(val).trim().toLowerCase() ||
                            String(o.textContent).trim().toLowerCase() === String(val).trim().toLowerCase()
                        );
                        setNativeValue(b.el, matchOpt ? matchOpt.value : String(val));
                    } else {
                        setNativeValue(b.el, String(val));
                    }
                    filled++;
                }
                return filled > 0;
            }

            if (qType === 'matching') {
                const pairs = Array.isArray(meta.pairs) ? meta.pairs : [];
                if (pairs.length === 0) return false;
                let connected = 0;
                for (const [c1, c2] of pairs) {
                    const d1 = document.getElementById(`dot-col1-${qId}-${c1}`);
                    const d2 = document.getElementById(`dot-col2-${qId}-${c2}`);
                    const box1 = d1?.closest('[class*="cursor-pointer"]') || d1?.parentElement;
                    const box2 = d2?.closest('[class*="cursor-pointer"]') || d2?.parentElement;
                    if (box1 && box2) {
                        box1.click();
                        box2.click();
                        connected++;
                    }
                }
                return connected > 0;
            }

            if (qType === 'drag_drop') {
                const drops = meta.drops && typeof meta.drops === 'object' ? meta.drops : {};
                let dropped = 0;
                for (const z of (spec.dropZones || [])) {
                    const wantedText = drops[z.no] ?? drops[z.char];
                    if (!wantedText) continue;
                    const item = (spec.dragItems || []).find(it =>
                        it.no === z.no && it.text.toLowerCase() === String(wantedText).trim().toLowerCase()
                    ) || (spec.dragItems || []).find(it => it.no === z.no);
                    if (!item?.el || !z.el) continue;
                    try {
                        const dt = { getData: () => item.id, setData: () => {} };
                        const ev = new Event('drop', { bubbles: true, cancelable: true });
                        Object.defineProperty(ev, 'dataTransfer', { value: dt });
                        z.el.dispatchEvent(ev);
                        dropped++;
                    } catch (e) {}
                }
                return dropped > 0;
            }

            if (qType === 'essay') {
                const text = String(meta.answer || '').trim();
                if (!text) return false;
                // 1. CKEditor 4 global instances
                try {
                    if (win.CKEDITOR?.instances) {
                        const insts = Object.values(win.CKEDITOR.instances);
                        if (insts.length > 0) {
                            insts[0].setData(text.replace(/\n/g, '<br>'));
                            return true;
                        }
                    }
                } catch (e) {}
                // 2. CKEditor 5 editable div
                const editable = w.querySelector('.ck-editor__editable[contenteditable="true"]');
                if (editable) {
                    editable.innerHTML = `<p>${VNEDU.escHtml(text).replace(/\n/g, '</p><p>')}</p>`;
                    editable.dispatchEvent(new Event('input', { bubbles: true }));
                    return true;
                }
                // 3. Plain textarea
                const ta = w.querySelector('textarea');
                if (ta) return setNativeValue(ta, text);
            }

            if (qType === 'rating_star') {
                const stars = w.querySelectorAll('button');
                if (stars.length > 0) { stars[stars.length - 1].click(); return true; }
            }
        } catch (e) {
            VNEDU.appendLog(`[Fill Error] Q#${qId}: ${e?.message || e}`);
        }
        return false;
    }

    /* 3. ALSO SUPPORT VNEDU AI PRACTICE CARDS (name="question-0" with DAP_AN) */
    async function solveAiPracticeCards() {
        const cards = Array.from(document.querySelectorAll('div.mb-6.p-4.border.rounded-lg'));
        let solved = 0;
        for (let i = 0; i < cards.length; i++) {
            const radios = Array.from(cards[i].querySelectorAll(`input[type="radio"][name="question-${i}"]`));
            if (radios.length < 2 || radios.some(r => r.checked)) continue;
            const stemEl = cards[i].querySelector('p');
            const stem = VNEDU.solver.domElementToCleanMathText(stemEl).replace(/^\d+\.\s*/, '');
            const opts = radios.map(r => VNEDU.solver.domElementToCleanMathText(r.closest('label')));
            const meta = await VNEDU.solver.solveQuestion({ id: `ai_card_${i}`, type: 'single_choice', stem, options: opts });
            if (meta) {
                const target = radios.find(r => String(r.value).toUpperCase() === String(meta.answer).toUpperCase()) || radios[meta.index];
                if (target) { target.click(); solved++; }
            }
        }
        return solved;
    }

    /* 3B. AUTO-ADVANCE TO NEXT QUESTION OR NEXT EXAM PAGE (Paginate.js <img alt="next"> + QuestionDoQuizBox + scroll) */
    function isWrapperAnsweredInDom(w) {
        if (!w) return false;
        if (filledQuestionIds.has(w.id)) return true;
        if (w.querySelector('input[type="radio"]:checked, input[type="checkbox"]:checked')) return true;
        const ta = w.querySelector('textarea, input[type="text"]');
        if (ta && String(ta.value || '').trim().length > 0) return true;
        return false;
    }

    function findNextExamButton() {
        const btns = Array.from(document.querySelectorAll('button, a[role="button"]')).filter(b =>
            !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !b.closest('#yanzvnedu-menu, #yanzvnedu-hud')
        );
        // 1. Exact vnEdu Paginate.js next-page button: <button><img alt="next" ...></button>
        const imgNext = btns.find(b => !!b.querySelector('img[alt="next" i], img[src*="next" i], svg[data-icon*="right" i]'));
        if (imgNext) return imgNext;
        // 2. Exact vnEdu Paginate.js numbered page pills: active page has border-xanh + text-xanh -> click next numeric page button
        const activePageBtn = btns.find(b => {
            const c = String(b.className || '');
            return c.includes('border-xanh') && c.includes('text-xanh') && /^\d+$/.test(String(b.innerText || b.textContent || '').trim());
        });
        if (activePageBtn) {
            const nextNum = String(Number(String(activePageBtn.innerText || activePageBtn.textContent).trim()) + 1);
            const sibs = Array.from(activePageBtn.parentElement?.querySelectorAll('button') || []);
            const nextPill = sibs.find(b => !b.disabled && String(b.innerText || b.textContent || '').trim() === nextNum);
            if (nextPill) return nextPill;
        }
        // 3. Explicit text/aria buttons ("Câu tiếp theo", "Trang sau", "Next", etc.)
        return btns.find(b => {
            const txt = String(b.innerText || b.textContent || '').trim();
            const aria = String(b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
            return /^(câu tiếp( theo)?|câu sau|trang sau|trang tiếp( theo)?|tiếp theo|tiếp tục|next)$/i.test(txt) ||
                /^(câu tiếp|trang sau|next)/i.test(aria);
        }) || null;
    }

    function findNextUnansweredQuizBox() {
        const boxes = Array.from(document.querySelectorAll('button.aspect-square.cursor-pointer, button[class*="aspect-square"][class*="border-back1"]')).filter(b =>
            !b.disabled && !b.closest('#yanzvnedu-menu, #yanzvnedu-hud') && !String(b.className || '').includes('bg-xanh')
        );
        return boxes[0] || null;
    }

    function advanceToNextExamQuestion(currentWrapper = null) {
        const wrappers = Array.from(document.querySelectorAll('.question-wrapper[id^="question-"]'));
        if (wrappers.length > 1) {
            const curIdx = currentWrapper ? wrappers.indexOf(currentWrapper) : -1;
            const nextUnfilled = wrappers.find((w, idx) => idx > curIdx && !isWrapperAnsweredInDom(w));
            if (nextUnfilled) {
                try { nextUnfilled.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
                return { advanced: true, mode: 'scroll', id: nextUnfilled.id };
            }
        }
        const nextBtn = findNextExamButton();
        if (nextBtn) {
            nextBtn.click();
            const lbl = String(nextBtn.innerText || nextBtn.querySelector('img')?.alt || 'Next').trim();
            VNEDU.appendLog(`[Exam Auto-Next] Bấm nút "${lbl}" qua câu/trang tiếp.`);
            return { advanced: true, mode: 'button', text: lbl };
        }
        const nextBox = findNextUnansweredQuizBox();
        if (nextBox) {
            nextBox.click();
            const lbl = String(nextBox.innerText || nextBox.textContent || '').trim();
            VNEDU.appendLog(`[Exam Auto-Next] Nhảy sang câu chưa làm #${lbl} qua Bảng câu hỏi.`);
            return { advanced: true, mode: 'quizbox', text: lbl };
        }
        return { advanced: false };
    }

    async function solveScormFromTopFrameFallback(forceAll = false) {
        VNEDU.events.emit('scormMobileLoading', { forceAll });
        await VNEDU.media?.hydrateUnitMetaIfMissing?.();
        const scormPath = VNEDU.state.activeScormMeta?.scormPath || '';
        let sheet = null;
        if (scormPath && VNEDU.scorm?.extractAllScormAnswersFromBaseUrl) {
            const candidateBases = /^https?:\/\//i.test(scormPath)
                ? [scormPath]
                : [
                    `https://edu-lms.lms.vnedu.vn/objectstorage4-lms-school/${scormPath}/`,
                    `https://edu-lms.lms.vnedu.vn/objectstorage3-lms-school/${scormPath}/`,
                    `https://edu-lms.lms.vnedu.vn/objectstorage2-lms-school/${scormPath}/`,
                    `https://edu-lms.lms.vnedu.vn/objectstorage5-lms-school/${scormPath}/`,
                    `https://edu-lms.lms.vnedu.vn/objectstorage1-lms-school/${scormPath}/`
                ];
            for (const baseUrl of candidateBases) {
                const res = await VNEDU.scorm.extractAllScormAnswersFromBaseUrl(baseUrl);
                if (res && res.slides?.length > 0) {
                    sheet = res;
                    break;
                }
            }
        }
        let graded = false;
        if (forceAll || !sheet || !sheet.slides?.length) {
            graded = !!(await VNEDU.media?.skipScormModule5?.(100));
        }
        if (sheet && sheet.slides?.length > 0) {
            VNEDU.state.scormSheet = { ...sheet, activeIndex: 0, graded };
            VNEDU.events.emit('scormAnswerSheet', VNEDU.state.scormSheet);
            VNEDU.appendLog(`[Mobile SCORM 100%] Đã trích xuất ${sheet.slides.length} đáp án gốc (graded=${graded}): ` + sheet.slides.map(s => `${s.title}: ${s.label}`).join(' | '));
            VNEDU.toast(graded
                ? `✅ Đã chấm 100% (10đ) & hiện bảng ${sheet.slides.length} đáp án!`
                : `📱 Đã hiện bảng ${sheet.slides.length} đáp án chuẩn 100%!`, 2600);
        } else {
            VNEDU.events.emit('scormAnswerSheet', {
                slides: [{ title: 'Trạng thái', label: graded ? 'Đã gửi chấm hoàn thành 100% lên vnEdu!' : 'Không đọc được gói SCORM — mở tab Logs để xem chi tiết' }],
                activeIndex: 0,
                graded
            });
        }
        if (forceAll && graded && VNEDU.features.autoNextLesson) {
            await VNEDU.delay(1100);
            VNEDU.media?.clickNextIncompleteCourseUnit?.();
        }
        return sheet;
    }

    async function advanceCurrentQuestion() {
        if (VNEDU.license && !VNEDU.license.isLicensed()) {
            VNEDU.license.showLicenseModal?.('Vui lòng kích hoạt Key YANZ-VNEDU để sử dụng!');
            return false;
        }
        const wrappers = Array.from(document.querySelectorAll('.question-wrapper[id^="question-"]'));
        if (wrappers.length > 0) {
            const adv = advanceToNextExamQuestion();
            if (adv.advanced) {
                VNEDU.toast(`⏭️ Đã chuyển sang câu/trang tiếp (${adv.text || adv.id || adv.mode})`, 1400);
                return true;
            }
            VNEDU.toast('ℹ️ Đã đến câu/trang cuối cùng.', 1600);
            return false;
        }
        const scormIframe = document.querySelector('iframe[src*="lessonScormPlayer"], iframe[src*="scorm-player"], iframe[src*="edu-lms"]');
        if (scormIframe) {
            let acked = false;
            const onAck = (ev) => { if (ev.data?.type === 'VNEDU_SCORM_ACK') acked = true; };
            win.addEventListener('message', onAck);
            VNEDU.media?.broadcastToIframes?.({ type: 'VNEDU_SCORM_CMD', cmd: 'next_slide', autoSubmit: !!VNEDU.features.autoSubmit });
            await VNEDU.delay(650);
            win.removeEventListener('message', onAck);
            if (acked) return true;
            // Mobile Bookmarklet fallback: advance answer sheet index or move to next lesson unit
            const sh = VNEDU.state.scormSheet;
            if (sh && Array.isArray(sh.slides) && sh.slides.length > 0 && (sh.activeIndex ?? 0) < sh.slides.length - 1) {
                sh.activeIndex = (sh.activeIndex ?? 0) + 1;
                VNEDU.events.emit('scormAnswerSheet', sh);
                return true;
            }
            return VNEDU.media?.clickNextIncompleteCourseUnit?.() || false;
        }
        return VNEDU.media?.clickNextIncompleteCourseUnit?.() || false;
    }

    /* 4. SOLVE ONE OR ALL QUESTIONS ON ACTIVE PAGE */
    async function solveVisibleQuestions(forceAll = false) {
        if (VNEDU.license && !VNEDU.license.isLicensed()) {
            VNEDU.license.showLicenseModal?.('Vui lòng kích hoạt Key YANZ-VNEDU để giải bài!');
            return 0;
        }
        if (isRunningBatch) return 0;
        isRunningBatch = true;
        let solvedCount = 0;
        let lastWrapper = null;
        try {
            // Track whether SCORM iframe actually has YANZVNEDU running (Extension/Tampermonkey vs Mobile Bookmarklet)
            let lastScormAckAt = 0;
            const onScormAck = (ev) => {
                if (ev.data?.type === 'VNEDU_SCORM_ACK') lastScormAckAt = Date.now();
            };

            // Check if SCORM iframe is present on top frame -> delegate SCORM solve!
            const scormIframe = document.querySelector('iframe[src*="lessonScormPlayer"], iframe[src*="scorm-player"], iframe[src*="edu-lms"]');
            const wrappers = Array.from(document.querySelectorAll('.question-wrapper[id^="question-"]'));
            if (wrappers.length === 0 && scormIframe) {
                const cmdSentAt = Date.now();
                win.addEventListener('message', onScormAck);
                VNEDU.media?.broadcastToIframes?.({
                    type: 'VNEDU_SCORM_CMD',
                    cmd: forceAll ? 'solve_all' : 'solve_current',
                    autoFill: VNEDU.features.autoFill !== false,
                    autoNextQuestion: VNEDU.features.autoNextQuestion !== false,
                    autoSubmit: !!VNEDU.features.autoSubmit
                });
                VNEDU.toast(forceAll ? '🚀 Đã gửi lệnh giải toàn bộ bài SCORM (Tier 0 100%)!' : '⚡ Đã gửi lệnh giải slide SCORM hiện tại!', 1800);
                await VNEDU.delay(850);
                win.removeEventListener('message', onScormAck);
                // Mobile Bookmarklet fallback: cross-origin SCORM iframe can't run bookmarklet -> extract ALL Tier 0 answers over CORS + grade 100%!
                if (lastScormAckAt < cmdSentAt && VNEDU.isLiveOrigin) {
                    VNEDU.appendLog('[Mobile Bookmarklet] Không thấy Extension trong iframe SCORM -> lấy bảng đáp án Tier 0 100% qua CORS.');
                    await solveScormFromTopFrameFallback(forceAll);
                }
                return 1;
            }

            if (wrappers.length === 0) {
                solvedCount = await solveAiPracticeCards();
                if (solvedCount === 0 && !forceAll) {
                    VNEDU.toast('ℹ️ Không thấy câu hỏi đang mở trên trang hiện tại.', 1800);
                }
                return solvedCount;
            }

            VNEDU.state.lastEngine = `vnEdu COC Exam (${wrappers.length} câu hiển thị)`;
            const targets = forceAll ? wrappers : [wrappers.find(w => !filledQuestionIds.has(w.id)) || wrappers[0]];

            for (const w of targets) {
                if (!w || (!forceAll && filledQuestionIds.has(w.id))) continue;
                const spec = extractQuestionSpecFromWrapper(w);
                if (!spec || (!spec.stem && spec.imageUrls.length === 0)) continue;

                const meta = await VNEDU.solver.solveQuestion(spec);
                if (!meta) continue;

                if (VNEDU.features.autoFill !== false) {
                    const ok = fillQuestionDom(spec, meta);
                    if (ok) {
                        filledQuestionIds.add(w.id);
                        lastWrapper = w;
                        solvedCount++;
                        // For in-video interactive question popup: auto-click its "Gửi đáp án" / "Trả lời" button
                        const inVideoBtn = w.parentElement?.querySelector('button[class*="bg-xanh"], button[type="submit"]');
                        if (inVideoBtn && /gửi|trả lời|xác nhận|kiểm tra/i.test(inVideoBtn.innerText || '')) {
                            await VNEDU.delay(250);
                            inVideoBtn.click();
                        }
                    }
                } else {
                    lastWrapper = w;
                    solvedCount++;
                }
                await VNEDU.delay(Number(VNEDU.featureConfigs.solveDelayMs || 450));
            }

            // Auto-advance to next question / next exam page when enabled
            if (solvedCount > 0 && VNEDU.features.autoNextQuestion !== false) {
                const adv = advanceToNextExamQuestion(lastWrapper);
                if (forceAll && adv.advanced && adv.mode === 'button') {
                    await VNEDU.delay(700);
                    isRunningBatch = false;
                    return solvedCount + await solveVisibleQuestions(true);
                }
            }

            if (solvedCount > 0) {
                VNEDU.toast(`✅ Đã giải & điền ${solvedCount} câu hỏi trên trang!`, 2200);
            }
            return solvedCount;
        } finally {
            isRunningBatch = false;
        }
    }

    // Periodic auto-solve loop when user explicitly toggles "Tự động giải" ON
    if (VNEDU.isTopFrame) {
        VNEDU.timers.setInterval(() => {
            if (!VNEDU.features.autoSolve || isRunningBatch) return;
            if (VNEDU.license && !VNEDU.license.isLicensed()) return;
            const wrappers = document.querySelectorAll('.question-wrapper[id^="question-"]');
            if (wrappers.length > 0) {
                const hasUnfilled = Array.from(wrappers).some(w => !filledQuestionIds.has(w.id));
                if (hasUnfilled) solveVisibleQuestions(false);
            }
        }, 1200);
    }

    VNEDU.exam = {
        extractQuestionSpecFromWrapper,
        fillQuestionDom,
        advanceToNextExamQuestion,
        advanceCurrentQuestion,
        solveScormFromTopFrameFallback,
        solveVisibleQuestions,
        solveAiPracticeCards,
        resetFilledCache: () => filledQuestionIds.clear()
    };
})(__yanz_vnedu_scope);


/* --- visuals/mainMenu.js --- */
(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const VNEDU = global.VNEDU || win.VNEDU;
    if (!VNEDU || !VNEDU.isTopFrame) return;

    /* ================= YANZKHAN-STYLE DARK GLASSMORPHISM MENU + FLOATING ANSWER HUD ================= */
    let menuEl = null;
    let hudEl = null;
    let togglePill = null;
    let activeTab = 'solve';

    const MOBILE_BOOKMARKLET = `javascript:void(fetch('https://yanzbnshop.onrender.com/api/v1/yanzvnedu/cokey.js').then(r=>r.text()).then(t=>(0,eval)(t)))`;

    // Listen to child SCORM iframe toast, log & config-sync requests
    if (typeof win.addEventListener === 'function') {
        win.addEventListener('message', (ev) => {
            const d = ev.data;
            if (!d || typeof d !== 'object') return;
            if (d.type === 'VNEDU_TOAST' && d.msg) VNEDU.toast(d.msg, d.duration || 2200);
            if (d.type === 'VNEDU_LOG' && d.line) VNEDU.appendLog(d.line);
            if (d.type === 'VNEDU_REQUEST_CONFIG') syncConfigToIframes();
        });
    }

    function syncConfigToIframes() {
        VNEDU.media?.broadcastToIframes?.({
            type: 'VNEDU_SYNC_CONFIG',
            config: { features: VNEDU.features, featureConfigs: VNEDU.featureConfigs }
        });
    }

    function copyTextFallback(text) {
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                navigator.clipboard.writeText(text).catch(() => {});
                return true;
            }
        } catch (e) {}
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            return true;
        } catch (e) { return false; }
    }

    function injectStyles() {
        if (document.getElementById('yanzvnedu-styles')) return;
        const st = document.createElement('style');
        st.id = 'yanzvnedu-styles';
        st.textContent = `
            #yanzvnedu-pill {
                position: fixed; top: 14px; right: 12px; z-index: 2147483646;
                background: linear-gradient(135deg, rgba(15,23,42,0.95), rgba(30,41,59,0.95));
                border: 1.5px solid #38bdf8; border-radius: 999px;
                padding: 7px 14px; cursor: pointer; display: flex; align-items: center; gap: 8px;
                color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                font-size: 12.5px; font-weight: 700; box-shadow: 0 6px 22px rgba(2,132,199,0.35);
                user-select: none; touch-action: manipulation; transition: transform 0.15s ease;
            }
            #yanzvnedu-pill:hover { transform: translateY(-1px); }
            #yanzvnedu-pill .yv-dot {
                width: 8px; height: 8px; border-radius: 50%; background: #22c55e;
                box-shadow: 0 0 8px #22c55e;
            }
            #yanzvnedu-menu {
                position: fixed; top: 58px; right: 10px; width: min(375px, calc(100vw - 20px)); max-height: 78vh;
                z-index: 2147483646; display: none; flex-direction: column;
                background: rgba(11, 17, 32, 0.94); backdrop-filter: blur(14px);
                border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 14px;
                color: #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                box-shadow: 0 18px 46px rgba(0,0,0,0.65); overflow: hidden;
            }
            #yanzvnedu-menu.open { display: flex; }
            .yv-hdr {
                display: flex; align-items: center; justify-content: space-between;
                padding: 11px 14px; background: rgba(30, 41, 59, 0.78);
                border-bottom: 1px solid rgba(148,163,184,0.18); cursor: move; user-select: none; touch-action: none;
            }
            .yv-brand {
                font-weight: 800; font-size: 14px; letter-spacing: 0.4px;
                background: linear-gradient(90deg, #38bdf8, #818cf8, #f472b6);
                -webkit-background-clip: text; -webkit-text-fill-color: transparent;
            }
            .yv-ver { font-size: 11px; color: #94a3b8; font-weight: 600; margin-left: 6px; }
            .yv-tabs {
                display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px;
                padding: 8px 10px 6px; background: rgba(15,23,42,0.7);
                border-bottom: 1px solid rgba(148,163,184,0.14);
            }
            .yv-tab {
                background: transparent; border: 1px solid transparent; color: #94a3b8;
                border-radius: 8px; padding: 6px 4px; font-size: 11.5px; font-weight: 700;
                cursor: pointer; transition: all 0.15s;
            }
            .yv-tab.active {
                background: rgba(56,189,248,0.18); color: #38bdf8;
                border-color: rgba(56,189,248,0.45);
            }
            .yv-body { padding: 12px 14px; overflow-y: auto; flex: 1; font-size: 12.5px; }
            .yv-sec { display: none; flex-direction: column; gap: 9px; }
            .yv-sec.active { display: flex; }
            .yv-row {
                display: flex; align-items: center; justify-content: space-between;
                padding: 7px 10px; background: rgba(30,41,59,0.58);
                border: 1px solid rgba(148,163,184,0.14); border-radius: 9px;
            }
            .yv-btn {
                width: 100%; padding: 9px 12px; border-radius: 9px; border: none;
                font-weight: 700; font-size: 12.5px; cursor: pointer; color: #fff;
                background: linear-gradient(135deg, #0284c7, #4f46e5);
                box-shadow: 0 4px 12px rgba(2,132,199,0.3); transition: opacity 0.15s;
            }
            .yv-btn:hover { opacity: 0.92; }
            .yv-btn.green { background: linear-gradient(135deg, #059669, #0d9488); }
            .yv-btn.amber { background: linear-gradient(135deg, #d97706, #ea580c); }
            .yv-btn.ghost {
                background: rgba(30,41,59,0.8); border: 1px solid rgba(148,163,184,0.28);
                color: #cbd5e1; box-shadow: none;
            }
            .yv-inp, .yv-sel {
                width: 100%; padding: 7px 10px; border-radius: 8px;
                background: rgba(15,23,42,0.9); border: 1px solid rgba(56,189,248,0.35);
                color: #f8fafc; font-size: 12px; outline: none; box-sizing: border-box;
            }
            .yv-status {
                font-size: 11.5px; color: #94a3b8; background: rgba(15,23,42,0.65);
                border-radius: 8px; padding: 7px 10px; border: 1px dashed rgba(148,163,184,0.22);
                line-height: 1.4;
            }
            .yv-logs {
                background: rgba(2,6,23,0.85); border: 1px solid rgba(148,163,184,0.18);
                border-radius: 8px; padding: 8px; height: 210px; overflow-y: auto;
                font-family: ui-monospace, Consolas, monospace; font-size: 11px; color: #cbd5e1;
                white-space: pre-wrap; word-break: break-word;
            }
            #yanzvnedu-hud {
                position: fixed; bottom: 12px; left: 10px; right: auto; z-index: 2147483647;
                width: min(380px, calc(100vw - 20px)); max-width: calc(100vw - 20px);
                background: rgba(11,17,32,0.96); backdrop-filter: blur(10px);
                border: 1.5px solid rgba(56,189,248,0.65); border-radius: 12px; padding: 10px 12px;
                color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                font-size: 12px; box-shadow: 0 12px 32px rgba(0,0,0,0.65); display: none; box-sizing: border-box;
            }
            @media (max-width: 640px) {
                #yanzvnedu-pill {
                    top: auto !important; bottom: 12px !important; right: 10px !important;
                    padding: 7px 11px !important; font-size: 11.5px !important;
                }
                #yanzvnedu-menu {
                    top: 10px !important; left: 10px !important; right: 10px !important;
                    width: auto !important; max-height: 76vh !important;
                }
                #yanzvnedu-hud {
                    left: 10px !important; right: 10px !important; bottom: 54px !important;
                    width: auto !important; max-width: none !important;
                }
            }
            #yanzvnedu-hud .yv-hud-ans { font-weight: 800; color: #38bdf8; font-size: 13px; margin-top: 3px; }
            #yanzvnedu-hud .yv-hud-reason { color: #cbd5e1; font-size: 11.5px; margin-top: 5px; max-height: 110px; overflow-y: auto; border-top: 1px solid rgba(148,163,184,0.18); padding-top: 5px; }
        `;
        (document.head || document.documentElement).appendChild(st);
    }

    function makeDraggable(panel, handle) {
        let dragging = false, startX = 0, startY = 0, origLeft = 0, origTop = 0;
        const begin = (clientX, clientY) => {
            dragging = true;
            const r = panel.getBoundingClientRect();
            startX = clientX; startY = clientY;
            origLeft = r.left; origTop = r.top;
            panel.style.right = 'auto';
            panel.style.left = origLeft + 'px';
            panel.style.top = origTop + 'px';
        };
        const move = (clientX, clientY) => {
            if (!dragging) return;
            const maxLeft = Math.max(4, win.innerWidth - Math.min(panel.offsetWidth || 300, win.innerWidth) - 4);
            const maxTop = Math.max(4, win.innerHeight - 56);
            panel.style.left = Math.min(maxLeft, Math.max(4, origLeft + (clientX - startX))) + 'px';
            panel.style.top = Math.min(maxTop, Math.max(4, origTop + (clientY - startY))) + 'px';
        };
        handle.addEventListener('mousedown', (e) => {
            if (e.target.tagName === 'BUTTON') return;
            begin(e.clientX, e.clientY);
        });
        win.addEventListener('mousemove', (e) => move(e.clientX, e.clientY));
        win.addEventListener('mouseup', () => { dragging = false; });

        handle.addEventListener('touchstart', (e) => {
            if (e.target.tagName === 'BUTTON' || !e.touches?.[0]) return;
            begin(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: true });
        win.addEventListener('touchmove', (e) => {
            if (!dragging || !e.touches?.[0]) return;
            move(e.touches[0].clientX, e.touches[0].clientY);
        }, { passive: true });
        win.addEventListener('touchend', () => { dragging = false; }, { passive: true });
    }

    function updateStatusBox() {
        const box = document.getElementById('yv-status-box');
        if (box) {
            const prov = VNEDU.featureConfigs.apiKey ? VNEDU.solver?.detectProvider?.(VNEDU.featureConfigs.apiKey).toUpperCase() : 'CHƯA CÓ KEY';
            const licSt = VNEDU.license?.getState?.() || {};
            const licLbl = VNEDU.license?.isLicensed?.() ? `VIP (${licSt.expiresAt || 'Active'})` : 'Chưa kích hoạt';
            box.innerHTML = `
                <div>Engine: <b style="color:#38bdf8">${VNEDU.escHtml(VNEDU.state.lastEngine)}</b></div>
                <div>Khóa học: <b>${VNEDU.escHtml(VNEDU.state.activeCourseName || 'Đang chờ nhận diện...')}</b></div>
                <div>AI Provider: <b style="color:#4ade80">${VNEDU.escHtml(prov)}</b> · Mod: <b>${VNEDU.escHtml(VNEDU.state.moduleId || '-')}</b></div>
                <div>Bản quyền: <b style="color:#fbbf24">${VNEDU.escHtml(licLbl)}</b></div>
            `;
        }
        const licInfo = document.getElementById('yv-lic-info');
        if (licInfo) {
            const ls = VNEDU.license?.getState?.() || {};
            licInfo.textContent = VNEDU.license?.isLicensed?.()
                ? `🔓 VIP Active • HSD: ${ls.expiresAt || 'VIP'} • HWID: ${ls.hwid || '-'}`
                : '🔒 Chưa kích hoạt Key YANZ-VNEDU';
        }
    }

    function refreshLogsBox() {
        const box = document.getElementById('yv-logs-box');
        if (!box) return;
        const list = VNEDU.getLogs();
        box.textContent = list.length ? list.join('\n') : 'Chưa có nhật ký giải bài.';
        box.scrollTop = box.scrollHeight;
    }

    function renderMenu() {
        injectStyles();
        if (document.getElementById('yanzvnedu-menu')) return;

        togglePill = document.createElement('div');
        togglePill.id = 'yanzvnedu-pill';
        togglePill.innerHTML = `<span class="yv-dot"></span><span>YANZVNEDU v${VNEDU.version}</span>`;
        togglePill.onclick = () => {
            if (VNEDU.license && !VNEDU.license.isLicensed()) {
                VNEDU.license.showLicenseModal?.();
                return;
            }
            menuEl.classList.toggle('open');
            updateStatusBox();
            refreshLogsBox();
        };
        document.body.appendChild(togglePill);

        hudEl = document.createElement('div');
        hudEl.id = 'yanzvnedu-hud';
        document.body.appendChild(hudEl);

        menuEl = document.createElement('div');
        menuEl.id = 'yanzvnedu-menu';
        menuEl.innerHTML = `
            <div class="yv-hdr" id="yv-drag-hdr">
                <div><span class="yv-brand">YANZVNEDU</span><span class="yv-ver">v${VNEDU.version}</span></div>
                <button id="yv-close-btn" style="background:none;border:none;color:#94a3b8;font-size:16px;cursor:pointer;">✕</button>
            </div>
            <div class="yv-tabs">
                <button class="yv-tab active" data-tab="solve">Giải Bài</button>
                <button class="yv-tab" data-tab="media">Video</button>
                <button class="yv-tab" data-tab="config">AI & Key</button>
                <button class="yv-tab" data-tab="logs">Logs</button>
            </div>
            <div class="yv-body">
                <div class="yv-sec active" data-sec="solve">
                    <div class="yv-status" id="yv-status-box">Đang quét vnEdu LMS...</div>
                    <button class="yv-btn" id="yv-btn-solve-one">⚡ Giải câu / slide hiện tại</button>
                    <button class="yv-btn green" id="yv-btn-solve-all">🚀 Giải toàn bộ bài (SCORM / Đề thi)</button>
                    <button class="yv-btn ghost" id="yv-btn-next-q">⏭️ Qua câu / trang tiếp theo</button>
                    <div class="yv-row"><span>Tự động giải khi mở câu</span><input type="checkbox" id="yv-tg-autosolve"></div>
                    <div class="yv-row"><span>Tự động điền đáp án</span><input type="checkbox" id="yv-tg-autofill"></div>
                    <div class="yv-row"><span>Tự kiểm 2 lượt (Chính xác 100%)</span><input type="checkbox" id="yv-tg-verify"></div>
                    <div class="yv-row"><span>Tự động qua câu / trang tiếp</span><input type="checkbox" id="yv-tg-autonext"></div>
                    <div class="yv-row"><span>Tự bấm Nộp bài (SCORM)</span><input type="checkbox" id="yv-tg-autosubmit"></div>
                    <div style="display:flex;flex-direction:column;gap:4px;">
                        <label style="font-size:11.5px;color:#94a3b8;">Ưu tiên môn học:</label>
                        <select class="yv-sel" id="yv-sel-subj">
                            <option value="auto">Tự động nhận diện (Toán / Lý / Hóa / Anh...)</option>
                            <option value="toan">Toán THPT (CTGDPT 2018)</option>
                            <option value="ly">Vật lí THPT</option>
                            <option value="hoa">Hóa học THPT</option>
                            <option value="anh">Tiếng Anh THPT</option>
                            <option value="sinh">Sinh học THPT</option>
                        </select>
                    </div>
                </div>

                <div class="yv-sec" data-sec="media">
                    <button class="yv-btn amber" id="yv-btn-skip-media">⏭️ Bỏ qua Video / Hoàn thành bài giảng 100%</button>
                    <button class="yv-btn ghost" id="yv-btn-speed-16">⏩ Tăng tốc phát Video/Audio 16x</button>
                    <button class="yv-btn ghost" id="yv-btn-next-unit">➡️ Chuyển sang bài học chưa xong tiếp theo</button>
                    <div class="yv-row"><span>Tự động bỏ qua Video khi mở bài</span><input type="checkbox" id="yv-tg-autoskip"></div>
                    <div class="yv-row"><span>Tự chuyển bài tiếp sau khi đạt 100%</span><input type="checkbox" id="yv-tg-nextlesson"></div>
                    <div class="yv-row"><span>Chống tạm dừng / chống mất focus</span><input type="checkbox" id="yv-tg-antifocus"></div>
                </div>

                <div class="yv-sec" data-sec="config">
                    <div class="yv-status" id="yv-lic-info" style="border-color:rgba(251,191,36,0.4);color:#fde68a;">🔐 YANZVNEDU VIP • YanzBn Shop</div>
                    <button class="yv-btn ghost" id="yv-btn-change-lic">🔑 Đổi Key Bản Quyền VIP (YanzBn)</button>
                    <div style="display:flex;flex-direction:column;gap:5px;">
                        <label style="font-size:11.5px;color:#94a3b8;">API Key AI (Gemini / Groq / OpenRouter / DeepSeek / Cerebras / NVIDIA):</label>
                        <input class="yv-inp" type="password" id="yv-inp-apikey" placeholder="Dán AIza... / gsk_... / sk-or-... (tự lưu ngay)">
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                        <button class="yv-btn" id="yv-btn-test-key">🧪 Test API Key</button>
                        <button class="yv-btn ghost" id="yv-btn-show-key">👁️ Hiện/Ẩn Key</button>
                    </div>
                    <div style="display:flex;flex-direction:column;gap:4px;">
                        <label style="font-size:11.5px;color:#94a3b8;">Chế độ giải AI:</label>
                        <select class="yv-sel" id="yv-sel-mode">
                            <option value="accurate">Chính xác tuyệt đối (2-Pass Verification)</option>
                            <option value="turbo">Tốc độ cao (1-Pass Turbo)</option>
                        </select>
                    </div>
                    <div class="yv-row"><span>Hiện HUD đáp án nổi</span><input type="checkbox" id="yv-tg-hud"></div>
                    <button class="yv-btn ghost" id="yv-btn-copy-mobile">📱 Copy Code Dán Điện Thoại (1 dòng)</button>
                    <div class="yv-status">Mẹo: Bài SCORM [BÀI HỌC SỐ] (Toán, Tiếng Anh) tự giải Tier 0 100% KHÔNG cần API Key. Trên điện thoại bấm nút trên để lấy code Bookmarklet dán vào thanh địa chỉ trình duyệt.</div>
                </div>

                <div class="yv-sec" data-sec="logs">
                    <div class="yv-logs" id="yv-logs-box"></div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                        <button class="yv-btn ghost" id="yv-btn-copy-logs">📋 Copy Logs</button>
                        <button class="yv-btn ghost" id="yv-btn-clear-logs">🗑️ Xóa Logs</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(menuEl);
        makeDraggable(menuEl, document.getElementById('yv-drag-hdr'));

        // Tab switching
        menuEl.querySelectorAll('.yv-tab').forEach(btn => {
            btn.onclick = () => {
                activeTab = btn.dataset.tab;
                menuEl.querySelectorAll('.yv-tab').forEach(b => b.classList.toggle('active', b === btn));
                menuEl.querySelectorAll('.yv-sec').forEach(s => s.classList.toggle('active', s.dataset.sec === activeTab));
                if (activeTab === 'logs') refreshLogsBox();
                updateStatusBox();
            };
        });

        document.getElementById('yv-close-btn').onclick = () => menuEl.classList.remove('open');

        // Action buttons
        document.getElementById('yv-btn-solve-one').onclick = () => VNEDU.exam?.solveVisibleQuestions?.(false);
        document.getElementById('yv-btn-solve-all').onclick = () => VNEDU.exam?.solveVisibleQuestions?.(true);
        document.getElementById('yv-btn-next-q').onclick = () => VNEDU.exam?.advanceCurrentQuestion?.();
        document.getElementById('yv-btn-skip-media').onclick = async () => {
            const ok = await VNEDU.media?.skipCurrentMediaUnit?.();
            if (ok && VNEDU.features.autoNextLesson) {
                await VNEDU.delay(1100);
                VNEDU.media?.clickNextIncompleteCourseUnit?.();
            }
        };
        document.getElementById('yv-btn-speed-16').onclick = () => VNEDU.media?.setVideoPlaybackSpeed?.(16);
        document.getElementById('yv-btn-next-unit').onclick = () => VNEDU.media?.clickNextIncompleteCourseUnit?.();

        // Bind checkboxes
        const bindToggle = (elId, key, onEnable) => {
            const el = document.getElementById(elId);
            if (!el) return;
            el.checked = !!VNEDU.features[key];
            el.onchange = () => {
                VNEDU.features[key] = el.checked;
                VNEDU.saveConfig();
                syncConfigToIframes();
                if (el.checked && typeof onEnable === 'function') onEnable();
            };
        };
        bindToggle('yv-tg-autosolve', 'autoSolve', () => {
            VNEDU.exam?.solveVisibleQuestions?.(false);
        });
        bindToggle('yv-tg-autofill', 'autoFill');
        bindToggle('yv-tg-verify', 'doubleCheck');
        bindToggle('yv-tg-autonext', 'autoNextQuestion');
        bindToggle('yv-tg-autosubmit', 'autoSubmit');
        bindToggle('yv-tg-autoskip', 'autoSkipVideo', () => {
            VNEDU.media?.skipCurrentMediaUnit?.();
        });
        bindToggle('yv-tg-nextlesson', 'autoNextLesson');
        bindToggle('yv-tg-antifocus', 'antiFocusGuard');
        bindToggle('yv-tg-hud', 'showHud');

        // Bind selects & API key instant auto-save
        const selSubj = document.getElementById('yv-sel-subj');
        selSubj.value = VNEDU.featureConfigs.subjectHint || 'auto';
        selSubj.onchange = () => { VNEDU.featureConfigs.subjectHint = selSubj.value; VNEDU.saveConfig(); syncConfigToIframes(); };

        const selMode = document.getElementById('yv-sel-mode');
        selMode.value = VNEDU.featureConfigs.questionMode || 'accurate';
        selMode.onchange = () => { VNEDU.featureConfigs.questionMode = selMode.value; VNEDU.saveConfig(); syncConfigToIframes(); };

        const inpKey = document.getElementById('yv-inp-apikey');
        inpKey.value = VNEDU.featureConfigs.apiKey || '';
        inpKey.oninput = () => {
            VNEDU.featureConfigs.apiKey = inpKey.value.trim();
            VNEDU.saveConfig();
            syncConfigToIframes();
            updateStatusBox();
        };

        document.getElementById('yv-btn-show-key').onclick = () => {
            inpKey.type = inpKey.type === 'password' ? 'text' : 'password';
        };
        document.getElementById('yv-btn-test-key').onclick = async () => {
            VNEDU.toast('🧪 Đang kiểm tra kết nối API Key...', 1500);
            const r = await VNEDU.solver?.testAiKey?.();
            if (r?.ok) VNEDU.toast(`✅ Key OK (${r.provider.toUpperCase()} · ${r.model || 'ready'})!`, 2600);
            else VNEDU.toast(`❌ Lỗi Key: ${r?.error || 'Không hợp lệ'}`, 3200);
        };
        document.getElementById('yv-btn-copy-mobile').onclick = () => {
            copyTextFallback(MOBILE_BOOKMARKLET);
            VNEDU.toast('📱 Đã copy code 1 dòng dán điện thoại!', 2200);
        };
        const btnChangeLic = document.getElementById('yv-btn-change-lic');
        if (btnChangeLic) {
            btnChangeLic.onclick = () => {
                menuEl.classList.remove('open');
                VNEDU.license?.clearKey?.();
            };
        }
        document.getElementById('yv-btn-copy-logs').onclick = () => {
            copyTextFallback(VNEDU.getLogs().join('\n'));
            VNEDU.toast('📋 Đã copy nhật ký!', 1500);
        };
        document.getElementById('yv-btn-clear-logs').onclick = () => { VNEDU.clearLogs(); refreshLogsBox(); };

        // Hotkeys: Alt+H or Insert toggles menu; Alt+S solves current; Alt+V skips video
        document.addEventListener('keydown', (e) => {
            if ((e.altKey && e.key.toLowerCase() === 'h') || e.key === 'Insert') {
                e.preventDefault();
                if (VNEDU.license && !VNEDU.license.isLicensed()) {
                    VNEDU.license.showLicenseModal?.();
                    return;
                }
                menuEl.classList.toggle('open');
                updateStatusBox();
            } else if (e.altKey && e.key.toLowerCase() === 's') {
                e.preventDefault();
                VNEDU.exam?.solveVisibleQuestions?.(false);
            } else if (e.altKey && e.key.toLowerCase() === 'v') {
                e.preventDefault();
                VNEDU.media?.skipCurrentMediaUnit?.();
            }
        });

        // Floating HUD updates
        VNEDU.events.on('questionSolved', (meta) => {
            updateStatusBox();
            if (!VNEDU.features.showHud || !hudEl) return;
            hudEl.style.display = 'block';
            hudEl.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <span style="font-size:11px;color:#94a3b8;font-weight:700;">${VNEDU.escHtml(meta.tier || 'Solved')}</span>
                    <button id="yv-hud-close" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:12px;">✕</button>
                </div>
                <div class="yv-hud-ans">➔ ${VNEDU.escHtml(String(meta.answer || ''))}</div>
                ${meta.reason ? `<div class="yv-hud-reason">${VNEDU.escHtml(meta.reason)}</div>` : ''}
            `;
            const closeBtn = document.getElementById('yv-hud-close');
            if (closeBtn) closeBtn.onclick = () => { hudEl.style.display = 'none'; };
        });

        // Mobile Top-Frame SCORM 100% Answer Sheet HUD (always above menu & auto-collapses menu on phone!)
        VNEDU.events.on('scormMobileLoading', () => {
            if (!hudEl) return;
            if (menuEl && win.innerWidth <= 768) menuEl.classList.remove('open');
            hudEl.style.display = 'block';
            hudEl.innerHTML = `<div style="font-size:12px;color:#38bdf8;font-weight:700;">⏳ Đang lấy bảng đáp án SCORM chuẩn 100%...</div>`;
        });

        VNEDU.events.on('scormAnswerSheet', (sheet) => {
            if (!hudEl || !sheet?.slides?.length) return;
            if (menuEl && win.innerWidth <= 768) menuEl.classList.remove('open');
            const idx = Math.max(0, Math.min(sheet.slides.length - 1, Number(sheet.activeIndex || 0)));
            sheet.activeIndex = idx;
            const cur = sheet.slides[idx];
            const listHtml = sheet.slides.map((s, i) => {
                const act = i === idx ? 'background:rgba(56,189,248,0.22);border-color:#38bdf8;color:#fff;' : 'background:rgba(15,23,42,0.55);border-color:rgba(148,163,184,0.18);color:#cbd5e1;';
                return `<div data-sidx="${i}" style="padding:4px 7px;border-radius:6px;border:1px solid;${act}margin-bottom:4px;cursor:pointer;font-size:11.5px;"><b>${VNEDU.escHtml(s.title)}</b>: <span style="color:#38bdf8;font-weight:800;">${VNEDU.escHtml(s.label)}</span></div>`;
            }).join('');
            const badge = sheet.graded
                ? `<span style="font-size:10.5px;color:#4ade80;font-weight:800;">✅ ĐÃ CHẤM 100% (10đ)</span>`
                : `<span style="font-size:11px;color:#38bdf8;font-weight:800;">📱 ĐÁP ÁN SCORM (${idx + 1}/${sheet.slides.length})</span>`;
            hudEl.style.display = 'block';
            hudEl.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                    ${badge}
                    <div style="display:flex;gap:6px;align-items:center;">
                        <button id="yv-hud-menu" style="background:rgba(30,41,59,0.9);border:1px solid rgba(148,163,184,0.3);color:#e2e8f0;border-radius:6px;padding:2px 7px;cursor:pointer;font-size:11px;">Menu</button>
                        <button id="yv-hud-close" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:13px;">✕</button>
                    </div>
                </div>
                <div class="yv-hud-ans">${VNEDU.escHtml(cur.title)} ➔ ${VNEDU.escHtml(cur.label)}</div>
                <div style="max-height:140px;overflow-y:auto;margin-top:6px;">${listHtml}</div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:6px;">
                    <button id="yv-sh-prev" class="yv-btn ghost" style="padding:5px 6px;font-size:11px;">◀ Câu trước</button>
                    <button id="yv-sh-next" class="yv-btn ghost" style="padding:5px 6px;font-size:11px;">Câu tiếp ▶</button>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:5px;">
                    <button id="yv-sh-done" class="yv-btn green" style="padding:6px 6px;font-size:11px;">✅ Chấm 100% (10đ)</button>
                    <button id="yv-sh-nextunit" class="yv-btn amber" style="padding:6px 6px;font-size:11px;">➡️ Bài tiếp theo</button>
                </div>
            `;
            const closeBtn = document.getElementById('yv-hud-close');
            if (closeBtn) closeBtn.onclick = () => { hudEl.style.display = 'none'; };
            const openMenuBtn = document.getElementById('yv-hud-menu');
            if (openMenuBtn) openMenuBtn.onclick = () => { menuEl?.classList.add('open'); };
            hudEl.querySelectorAll('[data-sidx]').forEach(el => {
                el.onclick = () => { sheet.activeIndex = Number(el.dataset.sidx); VNEDU.events.emit('scormAnswerSheet', sheet); };
            });
            const pBtn = document.getElementById('yv-sh-prev');
            const nBtn = document.getElementById('yv-sh-next');
            const dBtn = document.getElementById('yv-sh-done');
            const nuBtn = document.getElementById('yv-sh-nextunit');
            if (pBtn) pBtn.onclick = () => { sheet.activeIndex = Math.max(0, idx - 1); VNEDU.events.emit('scormAnswerSheet', sheet); };
            if (nBtn) nBtn.onclick = () => { sheet.activeIndex = Math.min(sheet.slides.length - 1, idx + 1); VNEDU.events.emit('scormAnswerSheet', sheet); };
            if (dBtn) dBtn.onclick = async () => {
                await VNEDU.media?.skipScormModule5?.(100);
                sheet.graded = true;
                VNEDU.events.emit('scormAnswerSheet', sheet);
            };
            if (nuBtn) nuBtn.onclick = () => VNEDU.media?.clickNextIncompleteCourseUnit?.();
        });

        // Auto-open menu immediately when injected via Mobile Bookmarklet / Console (ONLY after VIP license verified!)
        const isBookmarkletMode = VNEDU.isLiveOrigin && !VNEDU.net?.hasExtensionBridge?.() && typeof GM_info === 'undefined';
        if (isBookmarkletMode && (!VNEDU.license || VNEDU.license.isLicensed())) {
            menuEl.classList.add('open');
            VNEDU.toast(`⚡ YANZVNEDU v${VNEDU.version} đã bật trên trình duyệt!`, 2200);
        }

        VNEDU.events.on('licenseVerified', () => {
            updateStatusBox();
            if (isBookmarkletMode && menuEl) {
                menuEl.classList.add('open');
                VNEDU.toast(`🔓 YANZVNEDU VIP v${VNEDU.version} đã mở khóa!`, 2200);
            }
        });
        VNEDU.events.on('licenseRevoked', () => {
            if (menuEl) menuEl.classList.remove('open');
            if (hudEl) hudEl.style.display = 'none';
            updateStatusBox();
        });

        VNEDU.events.on('logAdded', () => { if (activeTab === 'logs') refreshLogsBox(); });
        VNEDU.events.on('configHydrated', () => {
            if (inpKey && VNEDU.featureConfigs.apiKey) inpKey.value = VNEDU.featureConfigs.apiKey;
            updateStatusBox();
        });

        updateStatusBox();
    }

    VNEDU.onBodyReady(renderMenu);
    VNEDU.ui = { renderMenu, updateStatusBox, syncConfigToIframes, MOBILE_BOOKMARKLET };
})(__yanz_vnedu_scope);

})();
