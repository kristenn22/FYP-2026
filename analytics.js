(() => {
    const ANALYTICS_API_BASE = window.location.port === '4173' ? 'http://localhost:3000' : '';

    let currentSummary = null;
    let currentRecords = [];
    let vmRecoveryChartInstance = null;
    let categoryChartInstance = null;

    const overviewView = document.getElementById('overviewView');
    const scenariosView = document.getElementById('scenariosView');
    const analyticsView = document.getElementById('analyticsView');
    const navItems = document.querySelectorAll('.sidebar .nav-item');

    const searchInput = document.getElementById('analyticsSearchInput');
    const statusFilter = document.getElementById('analyticsStatusFilter');
    const exportCsvButton = document.getElementById('exportCsvButton');
    const exportPdfButton = document.getElementById('exportPdfButton');

    const toggleLogRunButton = document.getElementById('toggleLogRunButton');
    const logRunPanel = document.getElementById('logRunPanel');
    const logRunForm = document.getElementById('logRunForm');
    const tableBody = document.getElementById('analyticsTableBody');

    function showToastMessage(msg) {
        const toast = document.getElementById('toast');
        if (!toast) return;
        toast.textContent = msg;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2800);
    }

    function openAnalyticsView() {
        if (overviewView) overviewView.hidden = true;
        if (scenariosView) scenariosView.hidden = true;
        if (analyticsView) analyticsView.hidden = false;
        document.title = 'IncidentLab | Analytics';

        navItems.forEach((item) => {
            item.classList.toggle('active', item.getAttribute('href') === '#analytics');
        });

        loadAnalyticsData();
    }

    // Wire up sidebar navigation cleanly alongside script.js
    navItems.forEach((item) => {
        item.addEventListener(
            'click',
            (event) => {
                const target = item.getAttribute('href');
                if (target === '#analytics') {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    openAnalyticsView();
                } else if (analyticsView) {
                    analyticsView.hidden = true;
                }
            },
            true
        );
    });

    const dashboardHome = document.getElementById('dashboardHome');
    if (dashboardHome) {
        dashboardHome.addEventListener('click', () => {
            if (analyticsView) analyticsView.hidden = true;
        });
    }

    async function loadAnalyticsData() {
        const search = encodeURIComponent(searchInput ? searchInput.value.trim() : '');
        const status = encodeURIComponent(statusFilter ? statusFilter.value : 'all');

        try {
            const [summaryRes, recordsRes, alertsRes] = await Promise.all([
                fetch(`${ANALYTICS_API_BASE}/api/analytics/summary`),
                fetch(`${ANALYTICS_API_BASE}/api/analytics/records?status=${status}&search=${search}`),
                fetch(`${ANALYTICS_API_BASE}/api/analytics/alerts`)
            ]);

            if (!summaryRes.ok || !recordsRes.ok || !alertsRes.ok) {
                throw new Error('Backend returned an error');
            }

            const summaryPayload = await summaryRes.json();
            const recordsPayload = await recordsRes.json();
            const alertsPayload = await alertsRes.json();

            currentSummary = summaryPayload.summary;
            currentRecords = recordsPayload.records || [];

            updateSourceBadge(summaryPayload.dataSource);
            renderAlerts(alertsPayload);
            renderKpis(currentSummary);
            renderCharts(currentSummary);
            renderTable(currentRecords);
        } catch (err) {
            console.error('Analytics fetch error:', err);
            if (tableBody) {
                tableBody.innerHTML =
                    '<tr><td colspan="8" style="padding:16px; text-align:center; color:#dc2626;">Could not reach backend on http://localhost:3000. Make sure <code>npm start</code> is running.</td></tr>';
            }
        }
    }

    function updateSourceBadge(source) {
        const badge = document.getElementById('analyticsSourceBadge');
        if (!badge) return;
        badge.textContent = source === 'mysql' ? 'Live MySQL Data' : 'Demo Dataset (MySQL Offline)';
    }

    function renderAlerts(alertsPayload) {
        const listEl = document.getElementById('alertsList');
        const badgeEl = document.getElementById('alertsSummaryBadge');
        if (!listEl || !alertsPayload) return;

        const alerts = alertsPayload.alerts || [];
        if (badgeEl) {
            badgeEl.textContent = `${alertsPayload.criticalCount || 0} Critical • ${alertsPayload.warningCount || 0} Warning`;
        }

        if (!alerts.length) {
            listEl.innerHTML =
                '<div style="padding:12px 14px; border-radius:8px; background:#f0fdf4; border:1px solid #bbf7d0; color:#166534; font-size:14px;">All monitored VMs are operating within downtime and 30-minute RPO limits.</div>';
            return;
        }

        const styles = {
            critical: { bg: '#fef2f2', border: '#fecaca', text: '#991b1b', tagBg: '#dc2626' },
            warning: { bg: '#fffbeb', border: '#fde68a', text: '#92400e', tagBg: '#d97706' },
            info: { bg: '#eff6ff', border: '#bfdbfe', text: '#1e40af', tagBg: '#2563eb' }
        };

        listEl.innerHTML = alerts
            .map((alert) => {
                const s = styles[alert.severity] || styles.info;
                return `
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; padding:12px 14px; border-radius:8px; background:${s.bg}; border:1px solid ${s.border}; color:${s.text}; font-size:14px;">
                        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                            <span style="background:${s.tagBg}; color:#fff; font-size:11px; font-weight:700; text-transform:uppercase; padding:3px 8px; border-radius:999px;">${escapeHtml(alert.severity)}</span>
                            <strong>${escapeHtml(alert.type)}:</strong>
                            <span>${escapeHtml(alert.message)}</span>
                        </div>
                        <small style="opacity:0.85;">Run #${escapeHtml(alert.runId)} • ${escapeHtml(alert.ipAddress)}</small>
                    </div>
                `;
            })
            .join('');
    }

    function renderKpis(summary) {
        if (!summary) return;
        document.getElementById('kpiTotalIncidents').textContent = summary.totalIncidents;
        document.getElementById('kpiTotalDowntime').textContent = `${summary.totalDowntimeMinutes} min total downtime`;
        document.getElementById('kpiMttr').innerHTML = `${summary.mttrMinutes} <small>min</small>`;
        document.getElementById('kpiSuccessRate').textContent = `${summary.recoverySuccessRate}%`;
        document.getElementById('kpiRecoveredCount').textContent = `${summary.recoveredCount}/${summary.totalIncidents} recovered`;
        document.getElementById('kpiToleranceRate').textContent = `${summary.withinToleranceRate}%`;
    }

    function renderCharts(summary) {
        if (typeof Chart === 'undefined' || !summary) return;

        const vmCanvas = document.getElementById('vmRecoveryChart');
        if (vmCanvas) {
            if (vmRecoveryChartInstance) vmRecoveryChartInstance.destroy();
            vmRecoveryChartInstance = new Chart(vmCanvas, {
                type: 'bar',
                data: {
                    labels: summary.byVm.map((item) => item.vmName),
                    datasets: [
                        {
                            label: 'Avg Downtime (min)',
                            data: summary.byVm.map((item) => item.avgRecoveryMinutes),
                            backgroundColor: '#2563eb',
                            borderRadius: 6
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        y: { beginAtZero: true, title: { display: true, text: 'Minutes' } }
                    }
                }
            });
        }

        const catCanvas = document.getElementById('categoryChart');
        if (catCanvas) {
            if (categoryChartInstance) categoryChartInstance.destroy();
            categoryChartInstance = new Chart(catCanvas, {
                type: 'doughnut',
                data: {
                    labels: summary.byCategory.map((item) => item.category),
                    datasets: [
                        {
                            data: summary.byCategory.map((item) => item.count),
                            backgroundColor: ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed']
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'bottom' } }
                }
            });
        }
    }

    function renderTable(records) {
        if (!tableBody) return;

        if (!records.length) {
            tableBody.innerHTML =
                '<tr><td colspan="8" style="padding:16px; text-align:center;">No matching incident records found.</td></tr>';
            return;
        }

        tableBody.innerHTML = records
            .map((r) => {
                const statusColor =
                    r.status === 'recovered' ? '#16a34a' : r.status === 'recovering' ? '#d97706' : '#dc2626';
                const rpoLabel = r.withinLossTolerance ? 'Yes' : 'Exceeded';
                const rpoColor = r.withinLossTolerance ? '#16a34a' : '#dc2626';

                const actionCell =
                    r.status !== 'recovered'
                        ? `<button type="button" class="recover-run-btn" data-run-id="${r.id}" style="padding:6px 10px; border:none; border-radius:6px; background:#16a34a; color:#fff; font-size:12px; font-weight:600; cursor:pointer;">Mark Recovered</button>`
                        : '<span style="color:#64748b; font-size:12px;">Completed</span>';

                return `
                    <tr style="border-bottom:1px solid #f1f5f9;">
                        <td style="padding:10px;"><strong>${escapeHtml(r.vmName)}</strong><br><small>${escapeHtml(r.ipAddress)}</small></td>
                        <td style="padding:10px;">${escapeHtml(r.incidentTitle)}</td>
                        <td style="padding:10px;">${escapeHtml(r.category)}</td>
                        <td style="padding:10px; font-weight:600; color:${statusColor}; text-transform:capitalize;">${escapeHtml(r.status)}</td>
                        <td style="padding:10px;">${r.downtimeMinutes} min</td>
                        <td style="padding:10px; font-weight:600; color:${rpoColor};">${rpoLabel}</td>
                        <td style="padding:10px;"><small>${escapeHtml(r.notes)}</small></td>
                        <td style="padding:10px;">${actionCell}</td>
                    </tr>
                `;
            })
            .join('');
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    // Trigger POST /api/analytics/runs from the test form
    if (toggleLogRunButton && logRunPanel) {
        toggleLogRunButton.addEventListener('click', () => {
            logRunPanel.hidden = !logRunPanel.hidden;
        });
    }

    if (logRunForm) {
        logRunForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const [vmName, ipAddress] = document.getElementById('runVmSelect').value.split('|');
            const incidentTitle = document.getElementById('runIncidentTitle').value.trim();
            const category = document.getElementById('runCategory').value;

            try {
                const res = await fetch(`${ANALYTICS_API_BASE}/api/analytics/runs`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ vmName, ipAddress, incidentTitle, category })
                });

                if (!res.ok) throw new Error('Failed to log incident run');

                showToastMessage(`Logged new incident run on ${vmName}.`);
                if (logRunPanel) logRunPanel.hidden = true;
                loadAnalyticsData();
            } catch (err) {
                console.error(err);
                showToastMessage('Could not log incident run. Check backend terminal.');
            }
        });
    }

    // Trigger PATCH /api/analytics/runs/:id/recover from the table Action button
    if (tableBody) {
        tableBody.addEventListener('click', async (event) => {
            const btn = event.target.closest('.recover-run-btn');
            if (!btn) return;

            const runId = btn.dataset.runId;
            const lossInput = window.prompt(
                'Enter estimated data loss in minutes (enter > 30 to trigger an RPO breach alert):',
                '10'
            );
            if (lossInput === null) return;

            const dataLossMinutes = Number(lossInput);
            if (Number.isNaN(dataLossMinutes) || dataLossMinutes < 0) {
                showToastMessage('Please enter a valid non-negative number.');
                return;
            }

            try {
                const res = await fetch(`${ANALYTICS_API_BASE}/api/analytics/runs/${runId}/recover`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        dataLossMinutes,
                        notes:
                            dataLossMinutes > 30
                                ? `Recovered with ${dataLossMinutes} min data loss (exceeded 30-min RPO)`
                                : `Service restored (HTTP 200 OK verified, ${dataLossMinutes} min data loss)`
                    })
                });

                if (!res.ok) throw new Error('Failed to mark run as recovered');

                showToastMessage(`Run #${runId} marked as recovered.`);
                loadAnalyticsData();
            } catch (err) {
                console.error(err);
                showToastMessage('Could not update recovery status.');
            }
        });
    }

    // Export CSV
    function exportCsv() {
        if (!currentRecords.length) {
            showToastMessage('No records to export.');
            return;
        }

        const headers = [
            'ID',
            'VM Name',
            'IP Address',
            'Incident',
            'Category',
            'Status',
            'Impact Start',
            'Recovered At',
            'Downtime (min)',
            'Data Loss (min)',
            'Within 30-Min RPO',
            'Notes'
        ];

        const rows = currentRecords.map((r) => [
            r.id,
            r.vmName,
            r.ipAddress,
            r.incidentTitle,
            r.category,
            r.status,
            r.impactStart || '',
            r.recoveredAt || '',
            r.downtimeMinutes,
            r.dataLossMinutes,
            r.withinLossTolerance ? 'Yes' : 'No',
            r.notes || ''
        ]);

        const csvContent = [headers, ...rows]
            .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
            .join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `incidentlab-analytics-report-${new Date().toISOString().slice(0, 10)}.csv`;
        link.click();
        URL.revokeObjectURL(url);
        showToastMessage('CSV analytics report downloaded.');
    }

    // Export PDF
    function exportPdf() {
        if (!currentSummary || typeof window.jspdf === 'undefined') {
            showToastMessage('PDF library or analytics data not ready.');
            return;
        }

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        const dateStr = new Date().toLocaleString();

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(18);
        doc.text('IncidentLab — Analytics & Recovery Report', 14, 18);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.text(`Generated: ${dateStr}`, 14, 25);

        doc.setDrawColor(200);
        doc.rect(14, 30, 182, 24);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.text(`Total Incidents: ${currentSummary.totalIncidents}`, 18, 39);
        doc.text(`MTTR: ${currentSummary.mttrMinutes} min`, 75, 39);
        doc.text(`Success Rate: ${currentSummary.recoverySuccessRate}%`, 132, 39);
        doc.text(`Total Downtime: ${currentSummary.totalDowntimeMinutes} min`, 18, 49);
        doc.text(`Within 30-Min RPO: ${currentSummary.withinToleranceRate}%`, 105, 49);

        let y = 65;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.text('Incident & Recovery Records', 14, y);
        y += 8;

        doc.setFontSize(9);
        doc.text('VM', 14, y);
        doc.text('Incident', 48, y);
        doc.text('Status', 124, y);
        doc.text('Downtime', 150, y);
        doc.text('30m RPO', 175, y);
        y += 3;
        doc.line(14, y, 196, y);
        y += 6;

        doc.setFont('helvetica', 'normal');
        currentRecords.forEach((r) => {
            if (y > 275) {
                doc.addPage();
                y = 20;
            }
            const shortTitle = r.incidentTitle.length > 38 ? `${r.incidentTitle.slice(0, 35)}...` : r.incidentTitle;
            doc.text(r.vmName, 14, y);
            doc.text(shortTitle, 48, y);
            doc.text(r.status, 124, y);
            doc.text(`${r.downtimeMinutes} min`, 150, y);
            doc.text(r.withinLossTolerance ? 'Yes' : 'Exceeded', 175, y);
            y += 7;
        });

        doc.save(`incidentlab-analytics-report-${new Date().toISOString().slice(0, 10)}.pdf`);
        showToastMessage('PDF analytics report downloaded.');
    }

    if (searchInput) searchInput.addEventListener('input', loadAnalyticsData);
    if (statusFilter) statusFilter.addEventListener('change', loadAnalyticsData);
    if (exportCsvButton) exportCsvButton.addEventListener('click', exportCsv);
    if (exportPdfButton) exportPdfButton.addEventListener('click', exportPdf);
})();