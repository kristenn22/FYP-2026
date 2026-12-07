
const express = require('express');
const cors = require('cors');
const db = require('./db');

const app = express();

app.use(cors());
app.use(express.json());

// Fallback dataset matching the team ERD (used when local MySQL is offline or unseeded)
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

// Test backend connection
app.get('/', (req, res) => {
    res.send('IncidentLab Backend is running!');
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

// Task 1: Performance measurement & metrics summary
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

const PORT = 3000;

app.listen(PORT, () => {
    console.log(`IncidentLab server running on port ${PORT}`);
});