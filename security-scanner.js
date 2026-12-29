(() => {
    window.location.port === '4173' ? 'http://localhost:3000' : ''

    const scenarioForm = document.getElementById('scenarioForm');
    const scenarioScript = document.getElementById('scenarioScript');
    const generatedScriptField = document.getElementById('generatedScriptField');
    const generateScriptButton = document.getElementById('generateScriptButton');
    const scenarioSubmit = document.getElementById('scenarioSubmit');

    if (!scenarioForm || !scenarioScript || !generatedScriptField) {
        return;
    }

    let lastScanText = '';
    let lastScanReport = null;
    let scanDebounceTimer = null;
    let allowVerifiedSubmit = false;

    // 1. Add a manual toggle so faculty can open & test scripts even without calling the LLM
    const manualToggleBtn = document.createElement('button');
    manualToggleBtn.type = 'button';
    manualToggleBtn.textContent = 'Paste or edit bash script manually';
    manualToggleBtn.style.cssText =
        'margin-top:6px; background:none; border:none; padding:0; color:#2563eb; font-size:13px; font-weight:600; cursor:pointer; text-align:left;';

    if (generateScriptButton && generateScriptButton.parentNode) {
        generateScriptButton.parentNode.insertBefore(manualToggleBtn, generateScriptButton.nextSibling);
    }

    manualToggleBtn.addEventListener('click', () => {
        generatedScriptField.hidden = false;
        scenarioScript.focus();
    });

    // 2. Inject the Pre-Execution Script Safety Scanner panel directly inside the modal
    const scannerBox = document.createElement('div');
    scannerBox.id = 'scriptSafetyPanel';
    scannerBox.style.cssText =
        'margin-top:12px; padding:12px 14px; border-radius:10px; border:1px solid #e2e8f0; background:#f8fafc; font-size:13px;';
    scannerBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
            <div>
                <strong style="color:#0f172a;">Pre-Execution Script Safety Scanner</strong>
                <div style="font-size:12px; color:#64748b;">Checks for root wipes, disk overwrites, fork bombs, and SSH port 22 lockouts.</div>
            </div>
            <button type="button" id="runSafetyScanBtn" style="padding:6px 12px; border:1px solid #cbd5e1; border-radius:8px; background:#fff; color:#0f172a; font-size:12px; font-weight:600; cursor:pointer;">
                Run Safety Scan
            </button>
        </div>
        <div id="safetyScanResult" style="margin-top:10px; color:#64748b; font-size:12px;">
            Enter or generate a bash script to run an automated security check.
        </div>
    `;
    generatedScriptField.appendChild(scannerBox);

    const runSafetyScanBtn = document.getElementById('runSafetyScanBtn');
    const safetyScanResult = document.getElementById('safetyScanResult');

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function resetSubmitButton() {
        if (!scenarioSubmit) return;
        scenarioSubmit.disabled = false;
        scenarioSubmit.style.opacity = '';
        scenarioSubmit.style.cursor = '';
        scenarioSubmit.title = '';
    }

    function renderScanReport(report) {
        if (!safetyScanResult) return;

        const palette = {
            BLOCKED: { bg: '#fef2f2', border: '#fecaca', text: '#991b1b', badge: '#dc2626' },
            HIGH: { bg: '#fff7ed', border: '#fed7aa', text: '#9a3412', badge: '#ea580c' },
            MEDIUM: { bg: '#fffbeb', border: '#fde68a', text: '#92400e', badge: '#d97706' },
            LOW: { bg: '#eff6ff', border: '#bfdbfe', text: '#1e40af', badge: '#2563eb' },
            SAFE: { bg: '#f0fdf4', border: '#bbf7d0', text: '#166534', badge: '#16a34a' }
        };

        const style = palette[report.riskLevel] || palette.LOW;

        const findingsHtml = report.findings.length
            ? `<ul style="margin:8px 0 0; padding-left:18px; display:flex; flex-direction:column; gap:6px;">
                ${report.findings
                    .map(
                        (f) => `
                        <li>
                            <strong>Line ${f.line} [${escapeHtml(f.severity.toUpperCase())}] ${escapeHtml(f.title)}:</strong>
                            ${escapeHtml(f.detail)}
                            <br><code style="display:inline-block; margin-top:2px; padding:2px 6px; border-radius:4px; background:rgba(15,23,42,0.06); font-size:11px;">${escapeHtml(f.snippet)}</code>
                        </li>
                    `
                    )
                    .join('')}
               </ul>`
            : '';

        safetyScanResult.innerHTML = `
            <div style="padding:10px 12px; border-radius:8px; background:${style.bg}; border:1px solid ${style.border}; color:${style.text};">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span style="background:${style.badge}; color:#fff; font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px;">
                        ${escapeHtml(report.riskLevel)} • Score ${report.riskScore}/100
                    </span>
                    <span style="font-size:11px; opacity:0.85;">${report.stats.linesScanned} line(s) scanned</span>
                </div>
                <p style="margin:8px 0 0; font-weight:600; font-size:12px;">${escapeHtml(report.summary)}</p>
                ${findingsHtml}
            </div>
        `;

        if (scenarioSubmit) {
            if (!report.allowed) {
                scenarioSubmit.disabled = true;
                scenarioSubmit.style.opacity = '0.5';
                scenarioSubmit.style.cursor = 'not-allowed';
                scenarioSubmit.title = 'Remove blocked critical commands before saving this incident.';
            } else {
                resetSubmitButton();
            }
        }
    }

    async function executeScan() {
        const script = scenarioScript.value;
        if (!script.trim()) {
            lastScanText = '';
            lastScanReport = null;
            resetSubmitButton();
            safetyScanResult.innerHTML = 'Enter or generate a bash script to run an automated security check.';
            return null;
        }

        safetyScanResult.innerHTML = '<span style="color:#2563eb;">Scanning script for security risks...</span>';

        try {
            const res = await fetch(`${SECURITY_API_BASE}/api/security/scan-script`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ script })
            });

            if (!res.ok) throw new Error('Safety scanner API returned an error');

            const report = await res.json();
            lastScanText = script;
            lastScanReport = report;
            renderScanReport(report);
            return report;
        } catch (err) {
            console.error('Safety scan error:', err);
            safetyScanResult.innerHTML =
                '<span style="color:#dc2626;">Could not reach safety scanner API on http://localhost:3000. Make sure <code>npm start</code> is running.</span>';
            return null;
        }
    }

    if (runSafetyScanBtn) {
        runSafetyScanBtn.addEventListener('click', executeScan);
    }

    // Auto-scan after typing stops
    scenarioScript.addEventListener('input', () => {
        clearTimeout(scanDebounceTimer);
        scanDebounceTimer = setTimeout(executeScan, 400);
    });

    // Guardrail: prevent saving if a script contains BLOCKED critical commands
    scenarioForm.addEventListener(
        'submit',
        async (event) => {
            if (allowVerifiedSubmit) {
                allowVerifiedSubmit = false;
                return;
            }

            const currentScript = scenarioScript.value;
            if (!currentScript.trim()) {
                return;
            }

            if (lastScanText === currentScript && lastScanReport) {
                if (!lastScanReport.allowed) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    renderScanReport(lastScanReport);
                }
                return;
            }

            // Script was edited but not scanned yet—scan before allowing submit
            event.preventDefault();
            event.stopImmediatePropagation();
            const report = await executeScan();
            if (report && report.allowed) {
                allowVerifiedSubmit = true;
                scenarioForm.requestSubmit();
            }
        },
        true
    );
})();