const express = require('express');
const cors = require('cors');
const { execFile } = require('child_process');
const db = require('./db');
const { scanBashScript } = require('./scriptScanner');
const { computeStudentGradebook, computeSessionTrends } = require('./gradingEngine');

const app = express();

app.use(cors());
app.use(express.json());

const RPO_TOLERANCE_MINUTES = 30;
const DOWNTIME_WARNING_MINUTES = 15;
const MONITORED_VM_ADDRESSES = new Set(['202.166.47.249', '70.153.146.236']);

// In-memory fallback dataset matching the team ERD (used when local MySQL is offline or unseeded)
const MOCK_RECORDS = [
    {
        id: 101,
        vmName: 'Student VM 01',
        ipAddress: '192.168.10.101',
        incidentTitle: 'Odoo Config Corruption (/etc/odoo19.conf)',
        category: 'Config File',
        status: 'recovered',
        impactStart: '2026-11-18T09:00:00Z',
        recoveredAt: '2026-11-18T09:14:00Z',
        downtimeMinutes: 14,
        dataLossMinutes: 10,
        withinLossTolerance: true,
        notes: 'Restored /etc/odoo19.conf from backup and restarted odoo19.service'
    },
    {
        id: 102,
        vmName: 'Student VM 02',
        ipAddress: '192.168.10.102',
        incidentTitle: 'PostgreSQL Database Dropped',
        category: 'Database',
        status: 'recovered',
        impactStart: '2026-11-18T09:05:00Z',
        recoveredAt: '2026-11-18T09:27:00Z',
        downtimeMinutes: 22,
        dataLossMinutes: 15,
        withinLossTolerance: true,
        notes: 'Restored latest pg_dump snapshot within 30-min RPO'
    },
    {
        id: 103,
        vmName: 'Student VM 03',
        ipAddress: '192.168.10.103',
        incidentTitle: 'Port 8069 Blocked via UFW',
        category: 'Network / Port',
        status: 'recovering',
        impactStart: '2026-11-18T09:10:00Z',
        recoveredAt: null,
        downtimeMinutes: 28,
        dataLossMinutes: 0,
        withinLossTolerance: true,
        notes: 'Student investigating firewall rules; HTTP 200 not yet restored'
    },
    {
        id: 104,
        vmName: 'Student VM 04',
        ipAddress: '192.168.10.104',
        incidentTitle: 'Odoo Config Corruption (/etc/odoo19.conf)',
        category: 'Config File',
        status: 'recovered',
        impactStart: '2026-11-18T09:15:00Z',
        recoveredAt: '2026-11-18T09:26:00Z',
        downtimeMinutes: 11,
        dataLossMinutes: 5,
        withinLossTolerance: true,
        notes: 'Fixed db_password mismatch and reloaded service'
    },
    {
        id: 105,
        vmName: 'Student VM 05',
        ipAddress: '192.168.10.105',
        incidentTitle: 'PostgreSQL Service & Data Files Corrupted',
        category: 'Database',
        status: 'recovered',
        impactStart: '2026-11-18T09:20:00Z',
        recoveredAt: '2026-11-18T10:02:00Z',
        downtimeMinutes: 42,
        dataLossMinutes: 45,
        withinLossTolerance: false,
        notes: 'Recovered using 24-hour backup; exceeded 30-min data-loss tolerance'
    },
    {
        id: 106,
        vmName: 'Student VM 06',
        ipAddress: '192.168.10.106',
        incidentTitle: 'Unexpected VM Shutdown',
        category: 'VM Shutdown',
        status: 'failed',
        impactStart: '2026-11-18T09:25:00Z',
        recoveredAt: null,
        downtimeMinutes: 60,
        dataLossMinutes: 60,
        withinLossTolerance: false,
        notes: 'VM remained unreachable via Ping and HTTP at end of exercise'
    },
    {
        id: 107,
        vmName: 'Student VM 07',
        ipAddress: '192.168.10.107',
        incidentTitle: 'Port 8069 Blocked via UFW',
        category: 'Network / Port',
        status: 'recovered',
        impactStart: '2026-11-18T09:30:00Z',
        recoveredAt: '2026-11-18T09:39:00Z',
        downtimeMinutes: 9,
        dataLossMinutes: 0,
        withinLossTolerance: true,
        notes: 'Re-opened TCP port 8069 and verified HTTP 200'
    },
    {
        id: 108,
        vmName: 'Student VM 01',
        ipAddress: '192.168.10.101',
        incidentTitle: 'PostgreSQL Database Dropped',
        category: 'Database',
        status: 'recovered',
        impactStart: '2026-11-25T10:00:00Z',
        recoveredAt: '2026-11-25T10:19:00Z',
        downtimeMinutes: 19,
        dataLossMinutes: 12,
        withinLossTolerance: true,
        notes: 'Fast recovery from scheduled automated dump'
    }
];

function nextMockId() {
    return MOCK_RECORDS.reduce((max, r) => Math.max(max, Number(r.id) || 0), 100) + 1;
}

// Query MySQL if connected and populated; otherwise return fallback data
function fetchAnalyticsRecords(callback) {
    const sql = `
        SELECT
            ir.id AS id,
            COALESCE(h.group_label, CONCAT('Host #', ir.host_id)) AS vmName,
            COALESCE(h.address, 'N/A') AS ipAddress,
            COALESCE(il.title, CONCAT('Incident #', ir.incident_id)) AS incidentTitle,
            COALESCE(il.category, 'General') AS category,
            ir.status AS status,
            rr.impact_start AS impactStart,
            rr.recovered_at AS recoveredAt,
            ROUND(COALESCE(rr.recovery_seconds, TIMESTAMPDIFF(SECOND, rr.impact_start, COALESCE(rr.recovered_at, NOW()))) / 60, 1) AS downtimeMinutes,
            COALESCE(rr.data_loss_minutes, 0) AS dataLossMinutes,
            COALESCE(rr.within_loss_tolerance, 0) AS withinLossTolerance,
            COALESCE(rr.notes, '') AS notes
        FROM incident_run ir
        LEFT JOIN recovery_record rr ON rr.incident_run_id = ir.id
        LEFT JOIN host h ON h.id = ir.host_id
        LEFT JOIN incident i ON i.id = ir.incident_id
        LEFT JOIN incident_library il ON il.id = i.library_id
        ORDER BY ir.id DESC
    `;

    db.query(sql, (err, rows) => {
        if (err || !Array.isArray(rows) || rows.length === 0) {
            return callback(MOCK_RECORDS, 'mock');
        }
        const normalized = rows.map((row) => ({
            ...row,
            downtimeMinutes: Number(row.downtimeMinutes) || 0,
            dataLossMinutes: Number(row.dataLossMinutes) || 0,
            withinLossTolerance: Boolean(row.withinLossTolerance)
        }));
        return callback(normalized, 'mysql');
    });
}

function computeSummary(records) {
    const totalIncidents = records.length;
    const recoveredRecords = records.filter((r) => r.status === 'recovered');
    const recoveredCount = recoveredRecords.length;

    const recoverySuccessRate = totalIncidents
        ? Number(((recoveredCount / totalIncidents) * 100).toFixed(1))
        : 0;

    const totalDowntimeMinutes = Number(
        records.reduce((sum, r) => sum + (Number(r.downtimeMinutes) || 0), 0).toFixed(1)
    );

    const mttrMinutes = recoveredCount
        ? Number(
              (
                  recoveredRecords.reduce((sum, r) => sum + (Number(r.downtimeMinutes) || 0), 0) /
                  recoveredCount
              ).toFixed(1)
          )
        : 0;

    const withinToleranceCount = recoveredRecords.filter((r) => r.withinLossTolerance).length;
    const withinToleranceRate = recoveredCount
        ? Number(((withinToleranceCount / recoveredCount) * 100).toFixed(1))
        : 0;

    // Average downtime per VM (for Bar Chart)
    const vmMap = {};
    records.forEach((r) => {
        if (!vmMap[r.vmName]) {
            vmMap[r.vmName] = { totalMinutes: 0, count: 0 };
        }
        vmMap[r.vmName].totalMinutes += Number(r.downtimeMinutes) || 0;
        vmMap[r.vmName].count += 1;
    });

    const byVm = Object.entries(vmMap)
        .map(([vmName, stats]) => ({
            vmName,
            avgRecoveryMinutes: Number((stats.totalMinutes / stats.count).toFixed(1)),
            incidents: stats.count
        }))
        .sort((a, b) => a.vmName.localeCompare(b.vmName));

    // Incident breakdown by category (for Doughnut Chart)
    const categoryMap = {};
    records.forEach((r) => {
        categoryMap[r.category] = (categoryMap[r.category] || 0) + 1;
    });

    const byCategory = Object.entries(categoryMap).map(([category, count]) => ({
        category,
        count
    }));

    return {
        totalIncidents,
        recoveredCount,
        recoverySuccessRate,
        mttrMinutes,
        totalDowntimeMinutes,
        withinToleranceRate,
        byVm,
        byCategory
    };
}

// Automated threshold & RPO alert evaluation (T15 / Spec #7)
function generateAlerts(records) {
    const alerts = [];

    records.forEach((r) => {
        const downtime = Number(r.downtimeMinutes) || 0;
        const dataLoss = Number(r.dataLossMinutes) || 0;

        if (r.status === 'failed') {
            alerts.push({
                id: `alert-failed-${r.id}`,
                runId: r.id,
                severity: 'critical',
                type: 'VM Offline / Recovery Failed',
                vmName: r.vmName,
                ipAddress: r.ipAddress,
                message: `${r.vmName} failed to recover from "${r.incidentTitle}" (${downtime} min downtime).`,
                timestamp: r.impactStart
            });
        }

        if (!r.withinLossTolerance || dataLoss > RPO_TOLERANCE_MINUTES) {
            alerts.push({
                id: `alert-rpo-${r.id}`,
                runId: r.id,
                severity: 'critical',
                type: '30-Min RPO Breached',
                vmName: r.vmName,
                ipAddress: r.ipAddress,
                message: `${r.vmName} recorded ${dataLoss} min of data loss on "${r.incidentTitle}" (exceeds ${RPO_TOLERANCE_MINUTES}-min tolerance).`,
                timestamp: r.recoveredAt || r.impactStart
            });
        }

        if (r.status === 'recovering' && downtime >= DOWNTIME_WARNING_MINUTES) {
            alerts.push({
                id: `alert-downtime-${r.id}`,
                runId: r.id,
                severity: 'warning',
                type: 'Downtime Threshold Exceeded',
                vmName: r.vmName,
                ipAddress: r.ipAddress,
                message: `${r.vmName} has been recovering from "${r.incidentTitle}" for ${downtime} min (threshold: ${DOWNTIME_WARNING_MINUTES} min).`,
                timestamp: r.impactStart
            });
        } else if (r.status === 'recovering') {
            alerts.push({
                id: `alert-active-${r.id}`,
                runId: r.id,
                severity: 'info',
                type: 'Active Incident In Progress',
                vmName: r.vmName,
                ipAddress: r.ipAddress,
                message: `${r.vmName} is currently recovering from "${r.incidentTitle}" (${downtime} min elapsed).`,
                timestamp: r.impactStart
            });
        }
    });

    const severityRank = { critical: 0, warning: 1, info: 2 };
    alerts.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

    return {
        count: alerts.length,
        criticalCount: alerts.filter((a) => a.severity === 'critical').length,
        warningCount: alerts.filter((a) => a.severity === 'warning').length,
        alerts
    };
}

// Test backend connection
app.get('/', (req, res) => {
    res.send('IncidentLab Backend is running!');
});

app.get('/api/vm-status', (req, res) => {
    const address = typeof req.query.address === 'string' ? req.query.address : '';
    if (!MONITORED_VM_ADDRESSES.has(address)) {
        return res.status(400).json({ error: 'This VM address is not configured for monitoring.' });
    }

    const pingArgs = process.platform === 'win32'
        ? ['-n', '1', '-w', '2500', address]
        : ['-c', '1', '-W', '2', address];

    res.set('Cache-Control', 'no-store');
    execFile('ping', pingArgs, { timeout: 3500, windowsHide: true }, (error) => {
        if (error && typeof error.code !== 'number' && error.code !== 'ETIMEDOUT') {
            console.error(`Could not run ping for monitored VM ${address}:`, error);
            return res.status(500).json({ error: 'The VM health check could not be run.' });
        }

        res.json({
            address,
            status: error ? 'unavailable' : 'up',
            checkedAt: new Date().toISOString()
        });
    });
});

// Test database connection
app.get('/test-db', (req, res) => {
    db.query('SHOW TABLES', (err, results) => {
        if (err) {
            return res.status(500).json({ error: err.message });
        }
        res.json(results);
    });
});

// Task 1: Analytics metrics summary
app.get('/api/analytics/summary', (req, res) => {
    fetchAnalyticsRecords((records, dataSource) => {
        res.json({
            dataSource,
            summary: computeSummary(records)
        });
    });
});

// Task 2 & 3: Detailed incident & recovery records (supports status and search filters)
app.get('/api/analytics/records', (req, res) => {
    const statusFilter = (req.query.status || 'all').toLowerCase();
    const searchQuery = (req.query.search || '').trim().toLowerCase();

    fetchAnalyticsRecords((records, dataSource) => {
        const filtered = records.filter((r) => {
            const matchesStatus = statusFilter === 'all' || r.status.toLowerCase() === statusFilter;
            const matchesSearch =
                !searchQuery ||
                r.vmName.toLowerCase().includes(searchQuery) ||
                r.incidentTitle.toLowerCase().includes(searchQuery) ||
                r.category.toLowerCase().includes(searchQuery) ||
                r.ipAddress.toLowerCase().includes(searchQuery);
            return matchesStatus && matchesSearch;
        });

        res.json({
            dataSource,
            count: filtered.length,
            records: filtered
        });
    });
});

// T15: Automated incident & RPO alerts feed
app.get('/api/analytics/alerts', (req, res) => {
    fetchAnalyticsRecords((records, dataSource) => {
        res.json({
            dataSource,
            ...generateAlerts(records)
        });
    });
});

// T15 Write API #1: Log a newly injected incident run (called when script injection fires)
app.post('/api/analytics/runs', (req, res) => {
    const {
        vmName,
        ipAddress = '192.168.10.100',
        incidentTitle,
        category = 'Config File',
        hostId = 1,
        incidentId = 1,
        runBy = 'faculty',
        notes = 'Incident injected via IncidentLab'
    } = req.body || {};

    if (!vmName || !incidentTitle) {
        return res.status(400).json({
            error: 'Both vmName and incidentTitle are required to log an incident run.'
        });
    }

    const impactStartIso = new Date().toISOString();

    const insertRunSql = `
        INSERT INTO incident_run (incident_id, host_id, run_by, status, started_at)
        VALUES (?, ?, ?, 'recovering', NOW())
    `;

    db.query(insertRunSql, [incidentId, hostId, runBy], (runErr, runResult) => {
        if (!runErr && runResult && runResult.insertId) {
            const newRunId = runResult.insertId;
            const insertRecoverySql = `
                INSERT INTO recovery_record (incident_run_id, impact_start, data_loss_minutes, within_loss_tolerance, notes)
                VALUES (?, NOW(), 0, 1, ?)
            `;
            return db.query(insertRecoverySql, [newRunId, notes], (recErr) => {
                if (!recErr) {
                    return res.status(201).json({
                        dataSource: 'mysql',
                        message: 'Incident run logged to MySQL.',
                        record: {
                            id: newRunId,
                            vmName,
                            ipAddress,
                            incidentTitle,
                            category,
                            status: 'recovering',
                            impactStart: impactStartIso,
                            recoveredAt: null,
                            downtimeMinutes: 0,
                            dataLossMinutes: 0,
                            withinLossTolerance: true,
                            notes
                        }
                    });
                }

                // Fallback to in-memory record if recovery_record insert fails
                const fallbackRecord = {
                    id: nextMockId(),
                    vmName,
                    ipAddress,
                    incidentTitle,
                    category,
                    status: 'recovering',
                    impactStart: impactStartIso,
                    recoveredAt: null,
                    downtimeMinutes: 0,
                    dataLossMinutes: 0,
                    withinLossTolerance: true,
                    notes
                };
                MOCK_RECORDS.unshift(fallbackRecord);
                return res.status(201).json({
                    dataSource: 'mock',
                    message: 'Incident run logged to local demo store.',
                    record: fallbackRecord
                });
            });
        }

        // Fallback when MySQL is offline
        const newRecord = {
            id: nextMockId(),
            vmName,
            ipAddress,
            incidentTitle,
            category,
            status: 'recovering',
            impactStart: impactStartIso,
            recoveredAt: null,
            downtimeMinutes: 0,
            dataLossMinutes: 0,
            withinLossTolerance: true,
            notes
        };
        MOCK_RECORDS.unshift(newRecord);
        return res.status(201).json({
            dataSource: 'mock',
            message: 'Incident run logged to local demo store.',
            record: newRecord
        });
    });
});

// T15 Write API #2: Mark an incident run as recovered (called when HTTP 200 OK returns)
app.patch('/api/analytics/runs/:id/recover', (req, res) => {
    const runId = Number(req.params.id);
    if (!Number.isInteger(runId) || runId <= 0) {
        return res.status(400).json({ error: 'Invalid incident run ID.' });
    }

    const dataLossMinutes = Number(req.body?.dataLossMinutes ?? 0);
    const notes = req.body?.notes || 'Service restored (HTTP 200 OK verified)';
    const overrideDowntime = req.body?.downtimeMinutes !== undefined ? Number(req.body.downtimeMinutes) : null;
    const withinLossTolerance = dataLossMinutes <= RPO_TOLERANCE_MINUTES;
    const recoveredAtIso = new Date().toISOString();

    const updateRunSql = `
        UPDATE incident_run
        SET status = 'recovered', finished_at = NOW()
        WHERE id = ?
    `;

    db.query(updateRunSql, [runId], (runErr, runResult) => {
        if (!runErr && runResult && runResult.affectedRows > 0) {
            const updateRecoverySql = `
                UPDATE recovery_record
                SET
                    recovered_at = NOW(),
                    recovery_seconds = TIMESTAMPDIFF(SECOND, impact_start, NOW()),
                    data_loss_minutes = ?,
                    within_loss_tolerance = ?,
                    notes = ?
                WHERE incident_run_id = ?
            `;
            return db.query(
                updateRecoverySql,
                [dataLossMinutes, withinLossTolerance ? 1 : 0, notes, runId],
                () => {
                    return res.json({
                        dataSource: 'mysql',
                        message: `Incident run #${runId} marked as recovered.`,
                        runId,
                        withinLossTolerance
                    });
                }
            );
        }

        // Fallback: update local in-memory dataset
        const target = MOCK_RECORDS.find((r) => Number(r.id) === runId);
        if (!target) {
            return res.status(404).json({ error: `Incident run #${runId} not found.` });
        }

        const elapsedMinutes = Math.max(
            1,
            Number(((Date.now() - new Date(target.impactStart).getTime()) / 60000).toFixed(1))
        );

        target.status = 'recovered';
        target.recoveredAt = recoveredAtIso;
        target.downtimeMinutes =
            overrideDowntime !== null && !Number.isNaN(overrideDowntime)
                ? overrideDowntime
                : target.downtimeMinutes > 0
                  ? target.downtimeMinutes
                  : elapsedMinutes;
        target.dataLossMinutes = Number.isNaN(dataLossMinutes) ? 0 : dataLossMinutes;
        target.withinLossTolerance = target.dataLossMinutes <= RPO_TOLERANCE_MINUTES;
        target.notes = notes;

        return res.json({
            dataSource: 'mock',
            message: `Incident run #${runId} marked as recovered.`,
            record: target
        });
    });
});

// Feature 1: LLM Script Safety Scanner API
app.post('/api/security/scan-script', (req, res) => {
    const { script } = req.body || {};
    if (typeof script !== 'string' || !script.trim()) {
        return res.status(400).json({
            error: 'A non-empty bash script string is required for safety scanning.'
        });
    }

    const report = scanBashScript(script);
    return res.json({
        ...report,
        scannedAt: new Date().toISOString()
    });
});

// Feature 2: Automated Student Grading & Session Trend Engine API
app.get('/api/analytics/grading', (req, res) => {
    const weights = {
        speed: req.query.speedWeight ?? 40,
        rpo: req.query.rpoWeight ?? 40,
        completion: req.query.completionWeight ?? 20
    };

    fetchAnalyticsRecords((records, dataSource) => {
        const grading = computeStudentGradebook(records, weights);
        const trends = computeSessionTrends(records, weights);

        res.json({
            dataSource,
            ...grading,
            trends
        });
    });
});

const PORT = 3000;

app.listen(PORT, () => {
    console.log(`IncidentLab server running on port ${PORT}`);
});