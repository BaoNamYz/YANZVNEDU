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
})(typeof window !== 'undefined' ? window : globalThis);
