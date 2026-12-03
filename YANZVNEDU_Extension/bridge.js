/* YANZVNEDU Extension Bridge (ISOLATED World) */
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
