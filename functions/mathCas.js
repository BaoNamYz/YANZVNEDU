(function (global) {
    'use strict';
    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const VNEDU = global.VNEDU || win.VNEDU;
    if (!VNEDU) return;

    /* ================= LOCAL SYMBOLIC & NUMERIC MATH CAS (0ms, TOÁN THPT / CTGDPT 2018) ================= */
    function factorial(n) {
        const k = Math.round(Number(n));
        if (!Number.isFinite(k) || k < 0 || k > 170) return NaN;
        let r = 1;
        for (let i = 2; i <= k; i++) r *= i;
        return r;
    }

    function nCr(n, r) {
        n = Math.round(n); r = Math.round(r);
        if (r < 0 || n < 0 || r > n) return 0;
        r = Math.min(r, n - r);
        let res = 1;
        for (let i = 1; i <= r; i++) res = (res * (n - r + i)) / i;
        return Math.round(res);
    }

    function nPr(n, r) {
        n = Math.round(n); r = Math.round(r);
        if (r < 0 || n < 0 || r > n) return 0;
        let res = 1;
        for (let i = 0; i < r; i++) res *= (n - i);
        return Math.round(res);
    }

    function latexToJsExpr(raw) {
        let s = String(raw || '').trim();
        if (!s) return '';
        s = s
            .replace(/\\left|\\right|\\displaystyle|\\,|\\;|\\!|\\quad|\\qquad/g, '')
            .replace(/\\cdot|\\times|×|·/g, '*')
            .replace(/\\div|÷|:/g, '/')
            .replace(/−|–|—/g, '-')
            .replace(/\\pi\b|π/g, '(Math.PI)')
            .replace(/\b(\d+),(\d+)\b/g, '$1.$2');

        // Recursively expand \frac{a}{b} and \dfrac{a}{b}
        for (let pass = 0; pass < 8; pass++) {
            const next = s.replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, '(($1)/($2))');
            if (next === s) break;
            s = next;
        }
        // \sqrt[n]{x} and \sqrt{x}
        for (let pass = 0; pass < 6; pass++) {
            const next = s
                .replace(/\\sqrt\[([^{}\]]+)\]\{([^{}]+)\}/g, '(Math.pow(($2), 1/($1)))')
                .replace(/\\sqrt\{([^{}]+)\}/g, '(Math.sqrt($1))');
            if (next === s) break;
            s = next;
        }
        // \binom{n}{k}, C_n^k, A_n^k
        s = s.replace(/\\binom\{([^{}]+)\}\{([^{}]+)\}/g, 'nCr(($1),($2))');
        s = s.replace(/C_\{?(\d+)\}?\^\{?(\d+)\}?/g, 'nCr($1,$2)');
        s = s.replace(/A_\{?(\d+)\}?\^\{?(\d+)\}?/g, 'nPr($1,$2)');
        // Logarithms & trig
        s = s
            .replace(/\\log_\{?([^{}\s]+)\}?\s*\{([^{}]+)\}/g, '(Math.log($2)/Math.log($1))')
            .replace(/\\log_\{?([^{}\s]+)\}?\s*\(([^()]+)\)/g, '(Math.log($2)/Math.log($1))')
            .replace(/\\log_\{?(\d+)\}?\s*(\d+)/g, '(Math.log($2)/Math.log($1))')
            .replace(/\\ln\b/g, 'Math.log')
            .replace(/\\lg\b|\\log\b/g, 'Math.log10')
            .replace(/\\sin\b/g, 'Math.sin')
            .replace(/\\cos\b/g, 'Math.cos')
            .replace(/\\tan\b/g, 'Math.tan')
            .replace(/\\abs\{([^{}]+)\}/g, 'Math.abs($1)')
            .replace(/\|([^|]+)\|/g, 'Math.abs($1)')
            .replace(/(\d+)!/g, 'factorial($1)')
            .replace(/\^\{([^{}]+)\}/g, '**($1)')
            .replace(/\^(-?\d+(?:\.\d+)?)/g, '**($1)')
            .replace(/\{([^{}]+)\}/g, '($1)')
            .replace(/\be\*\*/g, '(Math.E)**')
            .replace(/(\d)([xyzt]\b|Math\.|\()/g, '$1*$2')
            .replace(/\)(\d|[xyzt]\b|\(|Math\.)/g, ')*$1');

        return s.trim();
    }

    function safeEvalNumeric(expr, vars = {}) {
        const js = latexToJsExpr(expr);
        if (!js || js.length > 260) return NaN;
        // Strict allowlist check: only math tokens, numbers, operators, and allowed identifiers
        const stripped = js
            .replace(/Math\.(PI|E|sqrt|pow|log|log10|sin|cos|tan|abs|exp|floor|ceil|round)/g, '')
            .replace(/\b(nCr|nPr|factorial)\b/g, '')
            .replace(/\b[xyzt]\b/g, '');
        if (/[^0-9+\-*/().,\s*]/.test(stripped)) return NaN;
        try {
            const fn = new Function('nCr', 'nPr', 'factorial', 'x', 'y', 'z', 't', `"use strict"; return (${js});`);
            const val = fn(nCr, nPr, factorial, vars.x ?? 0, vars.y ?? 0, vars.z ?? 0, vars.t ?? 0);
            return (typeof val === 'number' && Number.isFinite(val)) ? val : NaN;
        } catch (e) {
            return NaN;
        }
    }

    function integrateNumeric(expr, a, b, steps = 200) {
        if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
        const n = steps % 2 === 0 ? steps : steps + 1;
        const h = (b - a) / n;
        let sum = safeEvalNumeric(expr, { x: a }) + safeEvalNumeric(expr, { x: b });
        if (!Number.isFinite(sum)) return NaN;
        for (let i = 1; i < n; i++) {
            const fx = safeEvalNumeric(expr, { x: a + i * h });
            if (!Number.isFinite(fx)) return NaN;
            sum += (i % 2 === 0 ? 2 : 4) * fx;
        }
        return (h / 3) * sum;
    }

    function derivativeAt(expr, x0) {
        const h = 1e-5;
        const f1 = safeEvalNumeric(expr, { x: x0 + h });
        const f2 = safeEvalNumeric(expr, { x: x0 - h });
        if (!Number.isFinite(f1) || !Number.isFinite(f2)) return NaN;
        return (f1 - f2) / (2 * h);
    }

    function formatVnNumber(num, decimals = null, useComma = true) {
        if (!Number.isFinite(num)) return '';
        let rounded = Math.abs(num) < 1e-12 ? 0 : num;
        if (typeof decimals === 'number' && decimals >= 0) {
            rounded = Number(rounded.toFixed(decimals));
        } else {
            rounded = Number(rounded.toFixed(6));
        }
        let s = String(rounded);
        if (s.includes('.')) s = s.replace(/\.?0+$/, '');
        if (s === '-0') s = '0';
        return useComma ? s.replace('.', ',') : s;
    }

    function detectRoundingDecimals(questionText) {
        const t = String(questionText || '').toLowerCase();
        if (/hàng đơn vị|số nguyên gần nhất|làm tròn đến hàng đơn vị/i.test(t)) return 0;
        if (/hàng phần mười|chữ số thập phân thứ nhất|1 chữ số thập phân|một chữ số thập phân/i.test(t)) return 1;
        if (/hàng phần trăm|chữ số thập phân thứ hai|2 chữ số thập phân|hai chữ số thập phân/i.test(t)) return 2;
        if (/hàng phần nghìn|chữ số thập phân thứ ba|3 chữ số thập phân|ba chữ số thập phân/i.test(t)) return 3;
        return null;
    }

    function areMathEquivalent(a, b, tol = 1e-4) {
        const sa = String(a || '').trim();
        const sb = String(b || '').trim();
        if (!sa || !sb) return false;
        if (sa.toLowerCase() === sb.toLowerCase()) return true;
        const na = safeEvalNumeric(sa);
        const nb = safeEvalNumeric(sb);
        if (Number.isFinite(na) && Number.isFinite(nb)) {
            return Math.abs(na - nb) <= tol * Math.max(1, Math.abs(na), Math.abs(nb));
        }
        return false;
    }

    /* Try pure 0ms CAS on unambiguous direct numeric/calculus expressions (never guesses word problems!) */
    function trySolveLocalMath(questionText, options = []) {
        const raw = String(questionText || '').trim();
        if (!raw || raw.length > 260) return null;

        // 1. Direct definite integral: \int_{a}^{b} expr dx
        const intRx = /\\int_\{?([^{}\^]+?)\}?\^\{?([^{}\s]+?)\}?\s*\(?(.+?)\)?\s*\\?,?\s*d\s*x/i;
        const mInt = intRx.exec(raw);
        if (mInt && /^(tính|giá trị của|tích phân|kết quả)/i.test(raw.replace(/\$|\\\(|\\\)/g, '').trim())) {
            const a = safeEvalNumeric(mInt[1]);
            const b = safeEvalNumeric(mInt[2]);
            const val = integrateNumeric(mInt[3], a, b);
            if (Number.isFinite(val)) {
                const dec = detectRoundingDecimals(raw);
                const fmt = formatVnNumber(val, dec, true);
                if (options.length > 0) {
                    const hitIdx = options.findIndex(o => areMathEquivalent(o, val));
                    if (hitIdx >= 0) {
                        return { answer: options[hitIdx], index: hitIdx, tier: 'Tier 1 (Math CAS 0ms)', reason: `Tích phân số Simpson trên [${a}, ${b}] ≈ ${fmt} khớp phương án #${hitIdx + 1}` };
                    }
                } else {
                    return { answer: fmt, tier: 'Tier 1 (Math CAS 0ms)', reason: `Tích phân xác định trên [${a}, ${b}] = ${fmt}` };
                }
            }
        }

        // 2. Direct pure arithmetic expression: "Tính giá trị biểu thức P = <expr>" (no unknown variables!)
        const exprMatch = /(?:tính(?:\s+giá\s+trị)?(?:\s+biểu\s+thức)?|giá trị của)\s*(?:[A-Z]\s*=\s*)?[\$\\\[]*([^?.\n$]+)[\$\\\]]*/i.exec(raw);
        if (exprMatch && !/\b[xyzmnab]\b/i.test(exprMatch[1].replace(/\\(sin|cos|tan|log|ln|frac|dfrac|sqrt|pi|binom)/gi, ''))) {
            const val = safeEvalNumeric(exprMatch[1]);
            if (Number.isFinite(val)) {
                const dec = detectRoundingDecimals(raw);
                const fmt = formatVnNumber(val, dec, true);
                if (options.length > 0) {
                    const hitIdx = options.findIndex(o => areMathEquivalent(o, val));
                    if (hitIdx >= 0) {
                        return { answer: options[hitIdx], index: hitIdx, tier: 'Tier 1 (Math CAS 0ms)', reason: `Tính chính xác biểu thức = ${fmt} khớp phương án #${hitIdx + 1}` };
                    }
                } else {
                    return { answer: fmt, tier: 'Tier 1 (Math CAS 0ms)', reason: `Giá trị chính xác biểu thức = ${fmt}` };
                }
            }
        }

        return null;
    }

    VNEDU.mathCas = {
        factorial,
        nCr,
        nPr,
        latexToJsExpr,
        safeEvalNumeric,
        integrateNumeric,
        derivativeAt,
        formatVnNumber,
        detectRoundingDecimals,
        areMathEquivalent,
        trySolveLocalMath
    };
})(typeof window !== 'undefined' ? window : globalThis);
