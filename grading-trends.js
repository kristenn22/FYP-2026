(() => {
    const GRADING_API_BASE = window.location.port === '4173' ? 'http://localhost:3000' : '';
    const performanceView = document.getElementById('performanceView');

    if (!performanceView) {
        return;
    }

    let sessionTrendChart = null;
    let latestGradingData = null;

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    // Build and append the Grading & Session Trends section into the Performance tab
    const root = document.createElement('div');
    root.id = 'gradingTrendsRoot';
    root.style.marginTop = '20px';
    root.innerHTML = `
        <section class="panel" style="margin-bottom: 20px;">
            <div class="panel-heading" style="flex-wrap:wrap; gap:12px;">
                <div>
                    <h3>Automated Student Grading &amp; Session Trends</h3>
                    <p>Calculates 0–100 scores and letter grades from recovery speed, 30-min RPO compliance, and completion.</p>
                </div>
                <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
                    <span class="live-pill" id="gradingClassBadge">Class Avg: --</span>
                    <span class="live-pill" id="gradingDeltaBadge">Trend: --</span>
                    <button class="secondary-button" id="exportGradebookCsvBtn" type="button">Export Gradebook CSV</button>
                </div>
            </div>

            <form id="rubricWeightForm" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:12px; align-items:end; padding:12px; border-radius:10px; background:#f8fafc; border:1px solid #e2e8f0; margin-bottom:18px;">
                <div>
                    <label for="weightSpeedInput" style="display:block; font-size:12px; font-weight:600; margin-bottom:4px;">Recovery Speed (%)</label>
                    <input type="number" id="weightSpeedInput" min="0" max="100" value="40" style="width:100%; padding:7px 10px; border:1px solid #cbd5e1; border-radius:8px;">
                </div>
                <div>
                    <label for="weightRpoInput" style="display:block; font-size:12px; font-weight:600; margin-bottom:4px;">30-Min RPO (%)</label>
                    <input type="number" id="weightRpoInput" min="0" max="100" value="40" style="width:100%; padding:7px 10px; border:1px solid #cbd5e1; border-radius:8px;">
                </div>
                <div>
                    <label for="weightCompletionInput" style="display:block; font-size:12px; font-weight:600; margin-bottom:4px;">Full Recovery (%)</label>
                    <input type="number" id="weightCompletionInput" min="0" max="100" value="20" style="width:100%; padding:7px 10px; border:1px solid #cbd5e1; border-radius:8px;">
                </div>
                <div>
                    <button class="primary-button" type="submit" style="width:100%; justify-content:center;">Recalculate Grades</button>
                </div>
            </form>

            <div style="margin-bottom:22px;">
                <h4 style="margin:0 0 4px; font-size:15px;">Class Improvement Trend Across Lab Sessions</h4>
                <p style="margin:0 0 12px; font-size:13px; color:#64748b;">Tracks average class grade and average downtime (MTTR) from session to session.</p>
                <div style="position:relative; height:250px;">
                    <canvas id="sessionTrendChart"></canvas>
                </div>
            </div>

            <div style="overflow-x:auto;">
                <table style="width:100%; border-collapse:collapse; font-size:14px;">
                    <thead>
                        <tr style="text-align:left; border-bottom:1px solid #e5e7eb;">
                            <th style="padding:10px;">Rank</th>
                            <th style="padding:10px;">Student VM / IP</th>
                            <th style="padding:10px;">Runs</th>
                            <th style="padding:10px;">Avg Downtime</th>
                            <th style="padding:10px;">RPO Pass Rate</th>
                            <th style="padding:10px;">Score</th>
                            <th style="padding:10px;">Grade</th>
                            <th style="padding:10px;">Standing</th>
                        </tr>
                    </thead>
                    <tbody id="gradebookTableBody">
                        <tr><td colspan="8" style="padding:14px; text-align:center; color:#64748b;">Loading student gradebook...</td></tr>
                    </tbody>
                </table>
            </div>
        </section>
    `;
    performanceView.appendChild(root);

    const rubricWeightForm = document.getElementById('rubricWeightForm');
    const weightSpeedInput = document.getElementById('weightSpeedInput');
    const weightRpoInput = document.getElementById('weightRpoInput');
    const weightCompletionInput = document.getElementById('weightCompletionInput');
    const gradingClassBadge = document.getElementById('gradingClassBadge');
    const gradingDeltaBadge = document.getElementById('gradingDeltaBadge');
    const gradebookTableBody = document.getElementById('gradebookTableBody');
    const exportGradebookCsvBtn = document.getElementById('exportGradebookCsvBtn');

    function gradeBadgeStyle(grade) {
        const map = {
            A: 'background:#dcfce7; color:#166534;',
            B: 'background:#dbeafe; color:#1e40af;',
            C: 'background:#fef3c7; color:#92400e;',
            D: 'background:#ffedd5; color:#9a3412;',
            F: 'background:#fee2e2; color:#991b1b;'
        };
        return map[grade] || 'background:#f1f5f9; color:#334155;';
    }

    function renderTrendChart(sessions) {
        const canvas = document.getElementById('sessionTrendChart');
        if (!canvas || typeof Chart === 'undefined') return;

        if (sessionTrendChart) {
            sessionTrendChart.destroy();
        }

        const labels = sessions.map((s) => s.sessionLabel);
        const avgScores = sessions.map((s) => s.avgScore);
        const avgDowntimes = sessions.map((s) => s.avgDowntimeMinutes);

        sessionTrendChart = new Chart(canvas.getContext('2d'), {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Class Avg Score (/100)',
                        data: avgScores,
                        borderColor: '#2563eb',
                        backgroundColor: 'rgba(37, 99, 235, 0.12)',
                        tension: 0.3,
                        fill: true,
                        yAxisID: 'yScore'
                    },
                    {
                        label: 'Avg Downtime / MTTR (min)',
                        data: avgDowntimes,
                        borderColor: '#f59e0b',
                        backgroundColor: 'rgba(245, 158, 11, 0.1)',
                        borderDash: [6, 4],
                        tension: 0.3,
                        fill: false,
                        yAxisID: 'yMinutes'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    yScore: {
                        type: 'linear',
                        position: 'left',
                        min: 0,
                        max: 100,
                        title: { display: true, text: 'Score (/100)' }
                    },
                    yMinutes: {
                        type: 'linear',
                        position: 'right',
                        min: 0,
                        grid: { drawOnChartArea: false },
                        title: { display: true, text: 'Minutes' }
                    }
                }
            }
        });
    }

    function renderGradebook(data) {
        latestGradingData = data;

        // Sync inputs in case weights were auto-normalized to 100%
        weightSpeedInput.value = data.weights.speed;
        weightRpoInput.value = data.weights.rpo;
        weightCompletionInput.value = data.weights.completion;

        gradingClassBadge.textContent = `Class Avg: ${data.classAverageScore}/100 (${data.classGrade})`;

        const delta = data.trends.improvementDelta;
        const deltaPrefix = delta > 0 ? '+' : '';
        gradingDeltaBadge.textContent =
            data.trends.sessionCount >= 2
                ? `Trend: ${deltaPrefix}${delta} pts vs Session 1`
                : `${data.trends.sessionCount} Lab Session`;

        if (!data.gradebook.length) {
            gradebookTableBody.innerHTML =
                '<tr><td colspan="8" style="padding:14px; text-align:center; color:#64748b;">No incident runs recorded yet.</td></tr>';
        } else {
            gradebookTableBody.innerHTML = data.gradebook
                .map(
                    (row) => `
                    <tr style="border-bottom:1px solid #f1f5f9;">
                        <td style="padding:10px; font-weight:700;">#${row.rank}</td>
                        <td style="padding:10px;">
                            <strong>${escapeHtml(row.vmName)}</strong><br>
                            <small style="color:#64748b;">${escapeHtml(row.ipAddress)}</small>
                        </td>
                        <td style="padding:10px;">${row.runs}</td>
                        <td style="padding:10px;">${row.avgDowntimeMinutes} min</td>
                        <td style="padding:10px;">${row.rpoPassRate}%</td>
                        <td style="padding:10px; font-weight:700;">${row.score}/100</td>
                        <td style="padding:10px;">
                            <span style="display:inline-block; padding:2px 10px; border-radius:999px; font-size:12px; font-weight:700; ${gradeBadgeStyle(row.grade)}">
                                ${escapeHtml(row.grade)}
                            </span>
                        </td>
                        <td style="padding:10px; color:#334155;">${escapeHtml(row.standing)}</td>
                    </tr>
                `
                )
                .join('');
        }

        renderTrendChart(data.trends.sessions || []);
    }

    async function loadGradingData() {
        const params = new URLSearchParams({
            speedWeight: weightSpeedInput.value || 40,
            rpoWeight: weightRpoInput.value || 40,
            completionWeight: weightCompletionInput.value || 20
        });

        try {
            const res = await fetch(`${GRADING_API_BASE}/api/analytics/grading?${params.toString()}`);
            if (!res.ok) throw new Error('Grading API error');
            const data = await res.json();
            renderGradebook(data);
        } catch (err) {
            console.error('Grading load error:', err);
            gradebookTableBody.innerHTML =
                '<tr><td colspan="8" style="padding:14px; text-align:center; color:#dc2626;">Could not load grading API from http://localhost:3000.</td></tr>';
        }
    }

    rubricWeightForm.addEventListener('submit', (event) => {
        event.preventDefault();
        loadGradingData();
    });

    exportGradebookCsvBtn.addEventListener('click', () => {
        if (!latestGradingData || !latestGradingData.gradebook.length) return;

        const headers = [
            'Rank',
            'Student VM',
            'IP Address',
            'Runs',
            'Avg Downtime (min)',
            'RPO Pass Rate (%)',
            'Score (/100)',
            'Letter Grade',
            'Standing'
        ];
        const rows = latestGradingData.gradebook.map((r) => [
            r.rank,
            `"${r.vmName}"`,
            `"${r.ipAddress}"`,
            r.runs,
            r.avgDowntimeMinutes,
            r.rpoPassRate,
            r.score,
            r.grade,
            `"${r.standing}"`
        ]);

        const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `incidentlab-gradebook-${new Date().toISOString().slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    });

    // Auto-load whenever the Performance tab becomes visible
    const observer = new MutationObserver(() => {
        if (!performanceView.hidden) {
            loadGradingData();
        }
    });
    observer.observe(performanceView, { attributes: true, attributeFilter: ['hidden'] });

    // Also refresh grades after logging a test run or marking a VM recovered
    const logRunForm = document.getElementById('logRunForm');
    if (logRunForm) {
        logRunForm.addEventListener('submit', () => setTimeout(loadGradingData, 600));
    }
    const analyticsTableBody = document.getElementById('analyticsTableBody');
    if (analyticsTableBody) {
        analyticsTableBody.addEventListener('click', (e) => {
            if (e.target && e.target.closest('button')) {
                setTimeout(loadGradingData, 600);
            }
        });
    }

    if (!performanceView.hidden) {
        loadGradingData();
    }
})();