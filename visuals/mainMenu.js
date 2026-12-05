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
})(typeof window !== 'undefined' ? window : globalThis);
