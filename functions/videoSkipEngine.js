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
        let userId = VNEDU.state.userId || '';

        // Fallback parse from URL: /app/vao-hoc/:courseId/bai-hoc/:lessonId
        try {
            const m = /\/vao-hoc\/([^/?#]+)\/bai-hoc\/([^/?#]+)/i.exec(location.pathname || '');
            if (m) {
                if (!courseId) courseId = m[1];
                if (!courseModuleId && m[2] !== 'thong-tin' && m[2] !== 'tong-ket') courseModuleId = m[2];
            }
        } catch (e) {}

        return { courseId, courseModuleId, itemId, userId };
    }

    /* Module 6: Native Video (handles backend is_abnormal anti-seek cleanly!) */
    async function skipNativeVideoModule6() {
        unlockVideoControls();
        const { courseId, courseModuleId, itemId, userId } = resolveContextIds();
        const videoEl = document.querySelector('video');
        const duration = Number(videoEl?.duration || VNEDU.state.activeVideoMeta?.duration || 120);
        const lessonVideoId = VNEDU.state.activeVideoMeta?.lessonVideoId || itemId;

        if (!lessonVideoId || !courseId || !courseModuleId) {
            // Fallback DOM fast-playback if metadata hasn't arrived yet
            if (videoEl && Number.isFinite(videoEl.duration) && videoEl.duration > 1) {
                videoEl.muted = true;
                videoEl.playbackRate = 16;
                videoEl.play?.().catch(() => {});
                VNEDU.toast('⏩ Chưa bắt đủ ID video — đang tua nhanh 16x tự động!', 2200);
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
            VNEDU.appendLog(`[Video Mod 6] Hoàn thành trực tiếp 100% (progress=${directRes.data.data?.progress ?? 100}%).`);
            VNEDU.toast('✅ Đã bỏ qua Video (Module 6) -> 100%!', 2200);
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
                VNEDU.appendLog(`[Video Mod 6] Hoàn thành an toàn 100% tại t=${curT.toFixed(1)}s.`);
                VNEDU.toast('✅ Đã hoàn thành Video 100% (chế độ an toàn)!', 2200);
                return true;
            }
            if (r?.data?.data?.is_abnormal === 1) {
                // Backend requires real wall-clock delta; boost playbackRate to max allowed while staying muted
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
            VNEDU.appendLog(`[Video Embed Mod 12] Hoàn thành 100% (progress=${r.data.data?.progress ?? 100}%).`);
            VNEDU.toast('✅ Đã bỏ qua Video Embed / YouTube -> 100%!', 2200);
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
            VNEDU.appendLog('[Document Mod 7] Hoàn thành tài liệu 100%.');
            VNEDU.toast('✅ Đã hoàn thành Tài liệu -> 100%!', 2000);
            return true;
        }
        return false;
    }

    /* Module 5: SCORM Lesson (Theory/Video/Interactive) */
    async function skipScormModule5(scoreRaw = 100) {
        // 1. Trigger inside child SCORM iframe (edu-lms.lms.vnedu.vn)
        broadcastToIframes({ type: 'VNEDU_SCORM_CMD', cmd: 'complete_100', scoreRaw });
        // 2. Also fire ThamGiaNhiemVuModule5_V2 window message listener directly on top window
        try {
            win.postMessage({ action: 'autoSaveInteractive', scoreRaw: Number(scoreRaw) }, '*');
        } catch (e) {}
        // 3. Also call saveUserInteractive directly if we already have scormIdActive
        const { courseId, courseModuleId } = resolveContextIds();
        const scormId = VNEDU.state.activeScormMeta?.scormIdActive;
        if (scormId && courseId && courseModuleId) {
            const r = await VNEDU.net.callVneduApi('/module/lms/service/lessonScormInteractive/saveUserInteractive', {
                data: {
                    suspend_data: '',
                    score_raw: Number(scoreRaw),
                    course_id: courseId,
                    lesson_scorm_id: scormId,
                    course_module_id: courseModuleId
                }
            });
            if (r?.data?.success) {
                VNEDU.appendLog(`[SCORM Mod 5] Hoàn thành trực tiếp 100% (progress=${r.data.data?.progress ?? 100}%).`);
                VNEDU.toast('✅ Đã bỏ qua/hoàn thành bài SCORM -> 100%!', 2200);
                return true;
            }
        }
        VNEDU.toast('✅ Đã gửi lệnh hoàn thành SCORM 100%!', 2000);
        return true;
    }

    /* Late-injection hydration (e.g. Mobile Bookmarklet pasted AFTER opening a lesson!) */
    async function hydrateUnitMetaIfMissing() {
        const { courseId, courseModuleId } = resolveContextIds();
        if (!courseModuleId || (VNEDU.state.moduleId && VNEDU.state.itemId)) return;
        try {
            const info = await VNEDU.net.callVneduApi('/service/study/getNhiemVuStudyInformation', { nhiemVuId: courseModuleId });
            const d = info?.data?.data || info?.data;
            if (d?.courseModule) {
                VNEDU.state.courseId = String(d.courseModule.course_id || courseId || '');
                VNEDU.state.courseModuleId = String(d.courseModule.id || courseModuleId);
                VNEDU.state.moduleId = String(d.courseModule.module_id || '');
                if (d.hocLieu?.id) VNEDU.state.itemId = String(d.hocLieu.id);
            }
            if (VNEDU.state.moduleId === '5' && VNEDU.state.itemId && !VNEDU.state.activeScormMeta?.scormIdActive) {
                const sc = await VNEDU.net.callVneduApi('/module/lms/service/lessonScorm/study', {
                    id: VNEDU.state.itemId, cid: VNEDU.state.courseId, cMId: VNEDU.state.courseModuleId, reset: 0
                });
                const sd = sc?.data?.data;
                if (sd?.scormIdActive) {
                    VNEDU.state.activeScormMeta = { scormIdActive: String(sd.scormIdActive), scormVersion: String(sd.scormVersion || '2004') };
                }
            }
        } catch (e) {}
    }

    /* Unified Smart Skip dispatcher */
    async function skipCurrentMediaUnit() {
        await hydrateUnitMetaIfMissing();
        const mod = String(VNEDU.state.moduleId || '');
        if (mod === '6' || document.querySelector('video[id^="video-"]')) return await skipNativeVideoModule6();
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

    /* ================= 5. SIDEBAR AUTO-NEXT INCOMPLETE UNIT (VaoHoc.js) ================= */
    function clickNextIncompleteCourseUnit() {
        const unitBtns = Array.from(document.querySelectorAll('button[id^="hocLieu-"]'));
        if (unitBtns.length === 0) return false;
        const curIdx = unitBtns.findIndex(b =>
            b.className.includes('bg-xanh') ||
            b.className.includes('active') ||
            (VNEDU.state.courseModuleId && b.id.includes(VNEDU.state.courseModuleId))
        );
        for (let i = Math.max(0, curIdx + 1); i < unitBtns.length; i++) {
            const btn = unitBtns[i];
            const txt = String(btn.innerText || '').toLowerCase();
            // Skip already-100% green checkmark units if possible
            const hasDoneIcon = !!btn.querySelector('svg.text-green-500, .text-check-ok, [class*="complete"]');
            if (!hasDoneIcon && !txt.includes('100%')) {
                btn.click();
                VNEDU.toast(`➡️ Chuyển bài tiếp: ${txt.split('\n')[0].slice(0, 40)}`, 1600);
                return true;
            }
        }
        return false;
    }

    // Auto-skip listener when a media unit loads and user enabled autoSkipVideo
    VNEDU.events.on('mediaUnitLoaded', () => {
        if (VNEDU.features.autoSkipVideo) {
            VNEDU.timers.setTimeout(async () => {
                const ok = await skipCurrentMediaUnit();
                if (ok && VNEDU.features.autoNextLesson) {
                    await VNEDU.delay(1400);
                    clickNextIncompleteCourseUnit();
                }
            }, 900);
        }
    });

    VNEDU.media = {
        unlockVideoControls,
        setVideoPlaybackSpeed,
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
