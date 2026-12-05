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
})(typeof window !== 'undefined' ? window : globalThis);
