import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PARENT_DIR = ROOT.parent
VERSION_FILE = ROOT / 'VERSION.txt'

VERSION = VERSION_FILE.read_text(encoding='utf-8').strip() if VERSION_FILE.exists() else '1.0.0'
print(f"=== Building YANZVNEDU v{VERSION} (vnEdu LMS: SCORM Storyline + COC Exam + Video Skip + Mobile Bookmarklet) ===")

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
    if (_w[_sym]) {{
        try {{
            const m = document.getElementById('yanzvnedu-menu');
            if (m) m.classList.add('open');
        }} catch (e) {{}}
        return;
    }}
    _w[_sym] = 1;
    const __yanz_vnedu_scope = (typeof location === 'undefined' || !/^https?:$/i.test(location.protocol || ''))
        ? (typeof window !== 'undefined' ? window : globalThis) : {{}};
{raw_bundle}
}})();
"""


def compact_js_safe(code: str) -> str:
    """Syntax-safe compactor: strips pure comment lines & indentation outside template literals."""
    out = []
    in_tpl = False
    for raw_line in code.splitlines():
        s = raw_line.strip()
        if not in_tpl:
            if not s or s.startswith('//') or (s.startswith('/*') and s.endswith('*/') and '*/' not in s[2:-2]):
                continue
            out.append(s)
        else:
            out.append(s if s else '')
        # Track unescaped backticks (outside single/double quoted strings on the line)
        in_sq = False
        in_dq = False
        esc = False
        for ch in raw_line:
            if esc:
                esc = False
                continue
            if ch == '\\':
                esc = True
                continue
            if not in_tpl:
                if ch == "'" and not in_dq:
                    in_sq = not in_sq
                elif ch == '"' and not in_sq:
                    in_dq = not in_dq
                elif ch == '`' and not in_sq and not in_dq:
                    in_tpl = True
            else:
                if ch == '`':
                    in_tpl = False
    return "\n".join(out) + "\n"


# 1. Standalone JS bundle + compact mobile JS (yanzvnedu.min.js)
dist_js = ROOT / 'YANZVNEDU.js'
dist_js.write_text(bundle_code, encoding='utf-8')
print(f"[OK] Generated {dist_js.name} ({len(bundle_code)} bytes)")

min_code = compact_js_safe(bundle_code)
dist_min = ROOT / 'yanzvnedu.min.js'
dist_min.write_text(min_code, encoding='utf-8')
node_bin = shutil.which('node')
if node_bin:
    chk = subprocess.run([node_bin, '--check', str(dist_min)], capture_output=True, text=True)
    if chk.returncode != 0:
        raise RuntimeError(f"Syntax check failed on {dist_min.name}:\n{chk.stderr}")
print(f"[OK] Generated {dist_min.name} ({len(min_code)} bytes)")

# 1B. Mobile Bookmarklet 1-line code file (like YANZKHAN)
MOBILE_GUIDE = f"""=========================================================
CODE JAVASCRIPT DAN TREN DIEN THOAI - YANZVNEDU v{VERSION}
(Dung cho Chrome / Safari / Coc Coc / Kiwi / Via Mobile & F12 PC)
=========================================================

[CODE 1 DONG - COPY DONG NAY DE DAN] (jsDelivr tag v{VERSION} nhanh o VN + tu dong du phong GitHub Raw, dung void() chuan Safari/Chrome DT):
javascript:void(fetch('https://cdn.jsdelivr.net/gh/BaoNamYz/YANZVNEDU@v{VERSION}/yanzvnedu.min.js').catch(()=>fetch('https://raw.githubusercontent.com/BaoNamYz/YANZVNEDU/main/yanzvnedu.min.js?t='+Date.now())).then(r=>r.text()).then(t=>(0,eval)(t)))

[CODE DU PHONG NGAN GON] (GitHub Raw):
javascript:void(fetch('https://raw.githubusercontent.com/BaoNamYz/YANZVNEDU/main/yanzvnedu.min.js?t='+Date.now()).then(r=>r.text()).then(t=>(0,eval)(t)))

---------------------------------------------------------
CACH DUNG TREN DIEN THOAI (ANDROID / IPHONE):

* Cach A — Luu Bookmark (KHUYEN DUNG, bam 1 phat la chay):
  1. Mo trinh duyet (Chrome / Safari / Coc Coc) -> tao dau trang (Bookmark) bat ky.
  2. Bam Sua (Edit) dau trang do:
     - Ten: YANZVNEDU
     - URL / Dia chi: Dan 1 dong code `javascript:fetch(...)` o tren -> bam Luu.
  3. Dang nhap vao https://thptduongdong.lms.vnedu.vn/ va mo bai hoc / de thi.
  4. Cham vao thanh dia chi web, go chu: YANZVNEDU -> bam vao dau trang hien ra ben duoi.
  5. Nut "YANZVNEDU v{VERSION}" se hien goc phai tren! (Keo tha bang ngon tay duoc).

* Cach B — Dan truc tiep vao thanh dia chi:
  1. Mo trang bai hoc vnEdu -> cham thanh dia chi web -> dan dong code o tren.
  2. Luu y: Chrome/Safari thuong tu xoa chu "javascript:" o dau khi dan -> go bo sung lai chu `javascript:` o dau dong roi bam Di / Enter.

* Cach C — Chay full SCORM ben trong iframe tren dien thoai Android:
  - Dung trinh duyet Kiwi Browser / Mises Browser / Lemur Browser -> cai thu muc `YANZVNEDU_Extension` hoac Tampermonkey + `YANZVNEDU.user.js` -> giai SCORM Tier 0 tung cau y nhu tren PC.
  - Neu dung Bookmarklet (Cach A/B): De thi COC + Video/Slide/PDF + bo qua SCORM 100% hoat dong ngay tren trang chinh!
=========================================================
"""
mobile_txt = ROOT / 'CODE_DAN_DIEN_THOAI.txt'
mobile_txt.write_text(MOBILE_GUIDE, encoding='utf-8')
print(f"[OK] Generated {mobile_txt.name}")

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

# 4. Unpacked release folder in parent directory (auto-clean old versions)
for old_rel in PARENT_DIR.glob("YANZVNEDU_v*"):
    if old_rel.is_dir() and old_rel.name != f"YANZVNEDU_v{VERSION}":
        shutil.rmtree(old_rel, ignore_errors=True)

rel_dir = PARENT_DIR / f"YANZVNEDU_v{VERSION}"
if rel_dir.exists():
    shutil.rmtree(rel_dir)
rel_dir.mkdir(parents=True, exist_ok=True)
shutil.copytree(ext_dir, rel_dir / 'YANZVNEDU_Extension')
shutil.copy2(dist_js, rel_dir / 'YANZVNEDU.js')
shutil.copy2(dist_min, rel_dir / 'yanzvnedu.min.js')
shutil.copy2(dist_user, rel_dir / 'YANZVNEDU.user.js')
shutil.copy2(mobile_txt, rel_dir / 'CODE_DAN_DIEN_THOAI.txt')
guide = ROOT / 'HUONG_DAN_CAI_DAT.txt'
if guide.exists():
    shutil.copy2(guide, rel_dir / 'HUONG_DAN_CAI_DAT.txt')
print(f"[OK] Packaged unpacked release folder: {rel_dir}")
print(f"🎉 Build completed successfully for YANZVNEDU v{VERSION}!")
