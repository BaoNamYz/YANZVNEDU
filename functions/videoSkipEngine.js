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
})(typeof window !== 'undefined' ? window : globalThis);
