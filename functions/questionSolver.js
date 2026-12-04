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
})(typeof window !== 'undefined' ? window : globalThis);
