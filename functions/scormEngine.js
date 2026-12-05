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
})(typeof window !== 'undefined' ? window : globalThis);
