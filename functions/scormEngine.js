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
                if (varName && !seenInput.has(`${o.id}:${varName}`)) {
                    seenInput.add(`${o.id}:${varName}`);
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

    function clickStorylineModel(modelId) {
        const target =
            document.querySelector(`[data-model-id="${modelId}"]`) ||
            document.getElementById(`acc-${modelId}`) ||
            document.querySelector(`[data-dv_ref="${modelId}"]`);
        if (!target) return false;

        try {
            const rect = target.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const opts = { bubbles: true, cancelable: true, clientX: cx, clientY: cy, view: win };
            target.dispatchEvent(new PointerEvent('pointerdown', opts));
            target.dispatchEvent(new MouseEvent('mousedown', opts));
            target.dispatchEvent(new PointerEvent('pointerup', opts));
            target.dispatchEvent(new MouseEvent('mouseup', opts));
            target.dispatchEvent(new MouseEvent('click', opts));
            // Also check accessible radio/checkbox shadow control if present
            const acc = document.getElementById(`acc-${modelId}`);
            if (acc && acc !== target && (acc.type === 'radio' || acc.type === 'checkbox') && !acc.checked) {
                acc.checked = true;
                acc.dispatchEvent(new Event('change', { bubbles: true }));
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    function setStorylineInput(modelId, varName, value) {
        const valStr = String(value ?? '').trim();
        let filled = false;
        try {
            // 1. Set Storyline internal variable via GetPlayer().SetVar()
            if (typeof win.GetPlayer === 'function' && varName) {
                const p = win.GetPlayer();
                if (p && typeof p.SetVar === 'function') {
                    p.SetVar(varName, valStr);
                    filled = true;
                }
            }
        } catch (e) {}

        // 2. Populate visible DOM input (#acc-<modelId> or .acc-textinput)
        const inp =
            document.getElementById(`acc-${modelId}`) ||
            document.querySelector(`[data-model-id="${modelId}"] input, [data-model-id="${modelId}"] textarea`) ||
            document.querySelector('input.acc-textinput, input.acc-shadow-el[type="text"]');
        if (inp) {
            try {
                inp.focus();
                const proto = inp.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
                const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
                if (setter) setter.call(inp, valStr);
                else inp.value = valStr;
                inp.dispatchEvent(new Event('input', { bubbles: true }));
                inp.dispatchEvent(new Event('change', { bubbles: true }));
                inp.dispatchEvent(new Event('blur', { bubbles: true }));
                filled = true;
            } catch (e) {}
        }
        return filled;
    }

    async function solveCurrentStorylineSlide() {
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
            for (const mid of plan.clickModelIds) {
                if (clickStorylineModel(mid)) {
                    acted++;
                    summary.push(`Click[${mid}]`);
                    await VNEDU.delay(140);
                }
            }
            for (const ti of plan.textInputs) {
                const ans = ti.answer ?? shortAnswerKeyMap.get(ti.varName);
                if (ans !== null && ans !== undefined && ans !== '') {
                    if (setStorylineInput(ti.modelId, ti.varName, ans)) {
                        acted++;
                        summary.push(`${ti.varName}="${ans}"`);
                        await VNEDU.delay(140);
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
        let ok = false;
        const api = findScorm2004Api(win);
        if (api) {
            try {
                if (typeof api.SetValue === 'function') {
                    api.SetValue('cmi.score.min', '0');
                    api.SetValue('cmi.score.max', '100');
                    api.SetValue('cmi.score.raw', String(scoreRaw));
                    api.SetValue('cmi.score.scaled', String(scoreRaw / 100));
                    api.SetValue('cmi.progress_measure', '1');
                    api.SetValue('cmi.completion_status', 'completed');
                    api.SetValue('cmi.success_status', 'passed');
                    if (typeof api.Commit === 'function') api.Commit('');
                    ok = true;
                } else if (typeof api.LMSSetValue === 'function') {
                    api.LMSSetValue('cmi.core.score.min', '0');
                    api.LMSSetValue('cmi.core.score.max', '100');
                    api.LMSSetValue('cmi.core.score.raw', String(scoreRaw));
                    api.LMSSetValue('cmi.core.lesson_status', 'completed');
                    if (typeof api.LMSCommit === 'function') api.LMSCommit('');
                    ok = true;
                }
            } catch (e) {}
        }
        // Also fire vnEdu ThamGiaNhiemVuModule5_V2 direct parent postMessage handler!
        try {
            win.top.postMessage({ action: 'autoSaveInteractive', scoreRaw: Number(scoreRaw) }, '*');
            ok = true;
        } catch (e) {}
        if (typeof win.SendResult === 'function') {
            try { win.SendResult(); ok = true; } catch (e) {}
        }
        VNEDU.appendLog(`[SCORM 100%] Đã gửi trạng thái hoàn thành 100% (score=${scoreRaw}) lên hệ thống vnEdu.`);
        VNEDU.toast('✅ Đã hoàn thành bài giảng SCORM 100%!', 2200);
        return ok;
    }

    async function runFullScormAutoSolve(autoSubmit = false) {
        if (isAutoRunningScorm) return false;
        isAutoRunningScorm = true;
        let solvedSlides = 0;
        try {
            await ensureScoringSlidesLoaded();
            const outlineItems = Array.from(document.querySelectorAll('[role="treeitem"]'));
            if (outlineItems.length > 0) {
                for (const item of outlineItems) {
                    const txt = String(item.innerText || item.textContent || '').trim();
                    if (/nộp bài|submit|kết quả/i.test(txt)) {
                        if (autoSubmit) {
                            item.click();
                            await VNEDU.delay(600);
                            const submitShape = document.querySelector('[data-acc-text*="Nộp"], [data-acc-text*="NỘP"], [aria-label*="Nộp"]');
                            if (submitShape) submitShape.click();
                        }
                        continue;
                    }
                    if (/^phần\s+[ivx]+/i.test(txt)) continue;
                    item.click();
                    await VNEDU.delay(550);
                    const res = await solveCurrentStorylineSlide();
                    if (res.solved) solvedSlides++;
                }
            } else {
                // Linear #next walk fallback
                for (let step = 0; step < 30; step++) {
                    const prevId = getActiveStorylineSlideId();
                    const res = await solveCurrentStorylineSlide();
                    if (res.solved) solvedSlides++;
                    const nextBtn = document.getElementById('next');
                    if (!nextBtn || nextBtn.disabled || nextBtn.getAttribute('aria-disabled') === 'true') break;
                    nextBtn.click();
                    await VNEDU.delay(650);
                    if (getActiveStorylineSlideId() === prevId) break;
                }
            }
            VNEDU.toast(`🎉 [SCORM] Đã giải chuẩn 100% ${solvedSlides} slide câu hỏi!`, 2400);
            return solvedSlides > 0;
        } finally {
            isAutoRunningScorm = false;
        }
    }

    /* 6. Cross-frame command listener (Parent HUD -> Outer SCORM wrapper -> Inner Storyline iframe) */
    function relayToChildFrames(msg) {
        try {
            document.querySelectorAll('iframe').forEach(fr => {
                try { fr.contentWindow?.postMessage(msg, '*'); } catch (e) {}
            });
        } catch (e) {}
    }

    if (typeof win.addEventListener === 'function') {
        win.addEventListener('message', (ev) => {
            const d = ev.data;
            if (!d || typeof d !== 'object') return;
            if (d.type === 'VNEDU_SCORM_CMD') {
                const hasChildFrames = document.querySelectorAll('iframe').length > 0;
                if (hasChildFrames) relayToChildFrames(d);
                if (d.cmd === 'complete_100') {
                    completeScorm100(d.scoreRaw ?? 100);
                } else if (getActiveStorylineSlideId() || document.querySelector('[role="treeitem"], #slide-window')) {
                    if (d.cmd === 'solve_current') solveCurrentStorylineSlide();
                    else if (d.cmd === 'solve_all') runFullScormAutoSolve(!!d.autoSubmit);
                }
            } else if (d.type === 'VNEDU_SYNC_CONFIG' && d.config) {
                if (d.config.features) Object.assign(VNEDU.features, d.config.features);
                if (d.config.featureConfigs) Object.assign(VNEDU.featureConfigs, d.config.featureConfigs);
                relayToChildFrames(d);
            }
        });
    }

    VNEDU.scorm = {
        captureStorylineData,
        extractScoringAnswersFromSlide,
        extractSlideTier0Plan,
        ensureScoringSlidesLoaded,
        getShortAnswerKeyMap: () => shortAnswerKeyMap,
        getSlideDataCache: () => slideDataCache,
        solveCurrentStorylineSlide,
        runFullScormAutoSolve,
        completeScorm100,
        clickStorylineModel,
        setStorylineInput
    };
})(typeof window !== 'undefined' ? window : globalThis);
