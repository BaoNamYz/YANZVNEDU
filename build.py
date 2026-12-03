import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PARENT_DIR = ROOT.parent
VERSION_FILE = ROOT / 'VERSION.txt'

VERSION = VERSION_FILE.read_text(encoding='utf-8').strip() if VERSION_FILE.exists() else '1.0.0'
print(f"=== Building YANZVNEDU v{VERSION} (vnEdu LMS: SCORM Storyline + COC Exam + Video Skip + Multi-AI) ===")

MODULES = [
    'utils/utils.js',
    'functions/mathCas.js',
    'functions/questionSolver.js',
    'functions/scormEngine.js',
    'functions/videoSkipEngine.js',
    'functions/examEngine.js',
    'visuals/mainMenu.js'
]

bundled_parts = []
for rel in MODULES:
    p = ROOT / rel
    if not p.exists():
        raise FileNotFoundError(f"Missing module: {rel}")
    bundled_parts.append(f"/* --- {rel} --- */\n" + p.read_text(encoding='utf-8'))

raw_bundle = "\n\n".join(bundled_parts).replace(
    "})(typeof window !== 'undefined' ? window : globalThis);",
    "})(__yanz_vnedu_scope);"
)

bundle_code = f"""/* YANZVNEDU v{VERSION} - VNPT vnEdu LMS Auto-Solver & Video Skip */
(function() {{
    const _w = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const _sym = Symbol.for('yanz.vnedu.core');
    if (_w[_sym]) return;
    _w[_sym] = 1;
    const __yanz_vnedu_scope = (typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || ''))
        ? (typeof window !== 'undefined' ? window : globalThis) : {{}};
{raw_bundle}
}})();
"""

# 1. Standalone JS bundle
dist_js = ROOT / 'YANZVNEDU.js'
dist_js.write_text(bundle_code, encoding='utf-8')
print(f"[OK] Generated {dist_js.name} ({len(bundle_code)} bytes)")

# 2. Tampermonkey / Violentmonkey Userscript
USERSCRIPT_HEADER = f"""// ==UserScript==
// @name         YANZVNEDU v{VERSION} - vnEdu LMS Auto-Solver & Video Skip
// @namespace    https://github.com/BaoNamYz/YANZVNEDU
// @version      {VERSION}
// @description  Hỗ trợ học tập & giải bài toàn diện trên *.lms.vnedu.vn (Toán THPT CTGDPT 2018, SCORM Articulate Storyline Tier 0 100%, COC Exam 9 dạng, Bỏ qua Video/Audio/Slide/PDF, Multi-AI Vision 2-Pass)
// @author       BaoNamYz
// @match        *://*.lms.vnedu.vn/*
// @match        *://*.vnedu.vn/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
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

"""
dist_user = ROOT / 'YANZVNEDU.user.js'
dist_user.write_text(USERSCRIPT_HEADER + bundle_code, encoding='utf-8')
print(f"[OK] Generated {dist_user.name}")

# 3. Chrome / Edge / CocCoc MV3 Extension (CSP-Free Proxy + Cross-Origin Storage + all_frames MAIN world)
BRIDGE_JS = """/* YANZVNEDU Extension Bridge (ISOLATED World) */
(function () {
    'use strict';
    const markReady = () => {
        try { if (document.documentElement) document.documentElement.dataset.vneduBridge = '1'; } catch (e) {}
    };
    markReady();
    if (!document.documentElement) document.addEventListener('DOMContentLoaded', markReady, { once: true });

    window.addEventListener('message', function (ev) {
        if (ev.source !== window || !ev.data) return;
        const d = ev.data;
        if (d.type === 'VNEDU_BRIDGE_FETCH_REQ') {
            chrome.runtime.sendMessage({ type: 'VNEDU_FETCH', payload: d.payload }, function (res) {
                const err = chrome.runtime.lastError ? chrome.runtime.lastError.message : null;
                window.postMessage({
                    type: 'VNEDU_BRIDGE_FETCH_RES',
                    id: d.id,
                    payload: err ? { ok: false, status: 0, error: err } : (res || { ok: false, status: 0, error: 'Empty bridge reply' })
                }, '*');
            });
        } else if (d.type === 'VNEDU_BRIDGE_STORAGE_GET') {
            chrome.runtime.sendMessage({ type: 'VNEDU_STORAGE_GET', key: d.key }, function (res) {
                window.postMessage({
                    type: 'VNEDU_BRIDGE_STORAGE_RES',
                    id: d.id,
                    value: res?.value ?? ''
                }, '*');
            });
        } else if (d.type === 'VNEDU_BRIDGE_STORAGE_SET') {
            chrome.runtime.sendMessage({ type: 'VNEDU_STORAGE_SET', key: d.key, value: d.value });
        }
    });
})();
"""

BACKGROUND_JS = """/* YANZVNEDU Extension Background Service Worker (CSP-Free Proxy + Cross-Origin Storage) */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === 'VNEDU_STORAGE_GET' && msg.key) {
        chrome.storage.local.get([msg.key], (items) => {
            sendResponse({ value: items?.[msg.key] || '' });
        });
        return true;
    }
    if (msg?.type === 'VNEDU_STORAGE_SET' && msg.key) {
        if (msg.value) chrome.storage.local.set({ [msg.key]: String(msg.value) });
        else chrome.storage.local.remove([msg.key]);
        return false;
    }
    if (msg?.type !== 'VNEDU_FETCH' || !msg.payload?.url) return false;

    const { url, method = 'GET', headers = {}, body, responseType = 'text', multipartAudioBase64 = '', whisperModel = 'whisper-large-v3', whisperLang = 'en' } = msg.payload;
    (async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 28000);
        try {
            const cleanHeaders = { ...headers };
            const init = { method, headers: cleanHeaders, signal: ctrl.signal };
            if (multipartAudioBase64) {
                const binStr = atob(multipartAudioBase64);
                const bytes = new Uint8Array(binStr.length);
                for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
                const fd = new FormData();
                fd.append('file', new Blob([bytes], { type: 'audio/mpeg' }), 'question.mp3');
                fd.append('model', whisperModel || 'whisper-large-v3');
                if (whisperLang) fd.append('language', whisperLang);
                init.method = 'POST';
                init.body = fd;
                delete cleanHeaders['Content-Type'];
            } else if (body !== undefined && method.toUpperCase() !== 'GET' && method.toUpperCase() !== 'HEAD') {
                init.body = body;
            }
            const resp = await fetch(url, init);
            const contentType = resp.headers.get('content-type') || '';
            if (responseType === 'base64') {
                const buf = await resp.arrayBuffer();
                const bytes = new Uint8Array(buf);
                let bin = '';
                for (let i = 0; i < bytes.length; i += 8192) {
                    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
                }
                sendResponse({ ok: resp.ok, status: resp.status, text: '', base64: btoa(bin), contentType });
            } else {
                const text = await resp.text();
                sendResponse({ ok: resp.ok, status: resp.status, text, base64: '', contentType });
            }
        } catch (err) {
            sendResponse({ ok: false, status: 0, error: err?.message || String(err) });
        } finally {
            clearTimeout(timer);
        }
    })();
    return true;
});
"""

ext_dir = ROOT / 'YANZVNEDU_Extension'
ext_dir.mkdir(parents=True, exist_ok=True)
manifest = {
    "manifest_version": 3,
    "name": f"YANZVNEDU v{VERSION} - vnEdu LMS Tool",
    "version": VERSION,
    "description": "Giải bài Toán/Lý/Hóa/Anh trên *.lms.vnedu.vn (SCORM Storyline Tier 0 100%, COC Exam 9 dạng, Bỏ qua Video/Slide/PDF, Multi-AI 2-Pass)",
    "permissions": ["storage"],
    "background": {"service_worker": "background.js"},
    "content_scripts": [
        {
            "matches": ["*://*.lms.vnedu.vn/*", "*://*.vnedu.vn/*"],
            "js": ["bridge.js"],
            "run_at": "document_start",
            "world": "ISOLATED",
            "all_frames": True
        },
        {
            "matches": ["*://*.lms.vnedu.vn/*", "*://*.vnedu.vn/*"],
            "js": ["content.js"],
            "run_at": "document_start",
            "world": "MAIN",
            "all_frames": True
        }
    ],
    "host_permissions": [
        "*://*.lms.vnedu.vn/*",
        "*://*.vnedu.vn/*",
        "https://generativelanguage.googleapis.com/*",
        "https://api.groq.com/*",
        "https://openrouter.ai/*",
        "https://api.deepseek.com/*",
        "https://api.cerebras.ai/*",
        "https://integrate.api.nvidia.com/*",
        "https://*/*"
    ]
}
(ext_dir / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding='utf-8')
(ext_dir / 'bridge.js').write_text(BRIDGE_JS, encoding='utf-8')
(ext_dir / 'background.js').write_text(BACKGROUND_JS, encoding='utf-8')
(ext_dir / 'content.js').write_text(bundle_code, encoding='utf-8')
print(f"[OK] Generated MV3 Extension in {ext_dir.name}/")

# 4. Unpacked release folder in parent directory
rel_dir = PARENT_DIR / f"YANZVNEDU_v{VERSION}"
if rel_dir.exists():
    shutil.rmtree(rel_dir)
rel_dir.mkdir(parents=True, exist_ok=True)
shutil.copytree(ext_dir, rel_dir / 'YANZVNEDU_Extension')
shutil.copy2(dist_js, rel_dir / 'YANZVNEDU.js')
shutil.copy2(dist_user, rel_dir / 'YANZVNEDU.user.js')
guide = ROOT / 'HUONG_DAN_CAI_DAT.txt'
if guide.exists():
    shutil.copy2(guide, rel_dir / 'HUONG_DAN_CAI_DAT.txt')
print(f"[OK] Packaged unpacked release folder: {rel_dir}")
print(f"🎉 Build completed successfully for YANZVNEDU v{VERSION}!")
