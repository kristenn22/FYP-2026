const { execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { addressKey, validAddress, validSshUser, sshSettings } = require("./ssh-config");

const intervalMs = 60000;
const maxGapSeconds = 90;
const marker = "incidentlab-ssh-v1:";
const markerPattern = marker + "%";
const logPath = path.join(__dirname, "..", "monitoring_logs", "vm-status.jsonl");

function unknown(reason) {
    return { state: "unknown", uptimeSeconds: null, reason };
}

async function probeSSH(host) {
    const address = host.address.trim();
    let approved;
    try {
        approved = sshSettings(host.labId, addressKey(address));
    } catch {
        return unknown("configuration");
    }
    const key = approved.reference;
    if (!validAddress(address) || !validSshUser(host.sshUser) || key !== host.keyRef ||
        (approved.sshUser && approved.sshUser !== host.sshUser) ||
        !path.isAbsolute(key) || /^(?:\\\\|\/\/)|[%~]/.test(key)) {
        return unknown("configuration");
    }
    try {
        if (!(await fs.stat(key)).isFile()) return unknown("identity_unavailable");
    } catch {
        return unknown("identity_unavailable");
    }

    return new Promise((resolve) => {
        execFile("ssh", [
            "-F", "none", "-nT", "-i", key,
            "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
            "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none",
            "-o", "ClearAllForwardings=yes", "-o", "ConnectTimeout=10",
            "--", host.sshUser + "@" + address, "cat /proc/uptime"
        ], { timeout: 15000, maxBuffer: 4096, windowsHide: true }, (error, stdout, stderr) => {
            if (!error) {
                const parsed = /^(\d+)(?:\.\d+)?\s+\d+(?:\.\d+)?$/.exec(stdout.trim());
                const uptime = parsed ? Number(parsed[1]) : null;
                return resolve({
                    state: "reachable",
                    uptimeSeconds: Number.isSafeInteger(uptime) ? uptime : null,
                    reason: null
                });
            }
            if (/host key verification failed|host identification has changed|no .*host key is known/i.test(stderr)) {
                return resolve(unknown("host_key"));
            }
            if (/permission denied|load key|identity file|invalid format/i.test(stderr)) {
                return resolve(unknown("authentication"));
            }
            if (error.code === 255 && /connect to host .* (timed out|connection refused|no route to host)/i.test(stderr)) {
                return resolve({ state: "unreachable", uptimeSeconds: null, reason: "connection" });
            }
            resolve(unknown("probe_failed"));
        });
    });
}

async function appendMonitoringLog(host, sample) {
    await fs.mkdir(path.dirname(logPath), { recursive: true });
    await fs.appendFile(logPath, JSON.stringify({
        timestamp: sample.timestamp,
        vm: "host-" + host.id,
        hostId: host.id,
        result: { reachable: "Reachable", unreachable: "Unavailable", unknown: "Unknown" }[sample.state],
        uptime: sample.uptimeSeconds === null ? null : sample.uptimeSeconds + " seconds"
    }) + "\n");
}

async function recordMonitoringCycle(db, probe = probeSSH, appendLog = appendMonitoringLog,
    cycle = { runId: randomUUID(), sequence: 0 }) {
    const [hosts] = await db.execute(
        `SELECT CAST(h.id AS CHAR) AS id, CAST(s.id AS CHAR) AS labId,
                h.address, h.ssh_user AS sshUser, h.ssh_key_ref AS keyRef
         FROM host h JOIN lab_session s ON s.id = h.session_id
         JOIN app_user u ON u.id = s.created_by AND u.is_active = 1
         WHERE h.is_active = 1 ORDER BY h.id`
    );
    for (let offset = 0; offset < hosts.length; offset += 4) {
        await Promise.all(hosts.slice(offset, offset + 4).map(async (host) => {
            let result;
            try {
                result = await probe(host);
            } catch {
                result = unknown("probe_failed");
            }
            const checked = Math.floor(Date.now() / 1000);
            const sample = {
                ...result, address: addressKey(host.address), ...cycle
            };

            // A host may have been edited or deactivated while SSH was running.
            try {
                const [write] = await db.execute(
                    `INSERT INTO vm_monitoring (host_id, ping_ok, http_status, http_ok, error, checked_at)
                     SELECT h.id, ?, NULL, 0, ?, FROM_UNIXTIME(?) FROM host h
                     JOIN lab_session s ON s.id = h.session_id
                     JOIN app_user u ON u.id = s.created_by AND u.is_active = 1
                     WHERE h.id = ? AND s.id = ? AND h.is_active = 1
                     AND BINARY h.address = BINARY ? AND BINARY h.ssh_user = BINARY ?
                     AND BINARY h.ssh_key_ref = BINARY ?`,
                    [sample.state === "reachable" ? 1 : 0, marker + JSON.stringify(sample), checked,
                        host.id, host.labId, host.address, host.sshUser, host.keyRef]
                );
                if (write.affectedRows === 0) return;
            } catch (error) {
                console.error("Could not record VM monitoring history:", error.code || error.name);
            }
            try {
                await appendLog(host, { ...sample, timestamp: new Date(checked * 1000).toISOString() });
            } catch (error) {
                console.error("Could not append VM monitoring log:", error.code || error.name);
            }
        }));
    }
}

function startMonitoring(db) {
    let running = false;
    const runId = randomUUID();
    let sequence = 0;
    async function run() {
        const cycle = { runId, sequence: sequence++ };
        if (running) return;
        running = true;
        try {
            await recordMonitoringCycle(db, probeSSH, appendMonitoringLog, cycle);
        } catch (error) {
            console.error("Registered VM monitoring cycle failed:", error.code || error.name);
        } finally {
            running = false;
        }
    }
    const timer = setInterval(run, intervalMs);
    timer.unref();
    run();
    return () => clearInterval(timer);
}

function decodeSample(row) {
    if (!row.sample) return null;
    let payload;
    try {
        payload = JSON.parse(row.sample.slice(marker.length));
    } catch {
        return null;
    }
    if (!payload || !["reachable", "unreachable", "unknown"].includes(payload.state) ||
        typeof payload.address !== "string" || !validAddress(payload.address) ||
        typeof payload.runId !== "string" || !Number.isSafeInteger(payload.sequence)) return null;
    const checked = Number(row.checked);
    if (!Number.isSafeInteger(checked) || checked <= 0) return null;
    return {
        checked, address: payload.address, state: payload.state, runId: payload.runId, sequence: payload.sequence,
        uptimeSeconds: Number.isSafeInteger(payload.uptimeSeconds) && payload.uptimeSeconds >= 0 ?
            payload.uptimeSeconds : null,
        reason: ["configuration", "identity_unavailable", "host_key", "authentication", "probe_failed", "connection"]
            .includes(payload.reason) ? payload.reason : null
    };
}

function summarizeChecks(checks, from, to) {
    let reachableSeconds = 0;
    let downtimeSeconds = 0;
    const outages = [];
    for (let i = 1; i < checks.length; i++) {
        const previous = checks[i - 1];
        const current = checks[i];
        const start = Math.max(previous.checked, from);
        const end = Math.min(current.checked, to);
        if (end <= start || current.checked - previous.checked > maxGapSeconds ||
            current.state !== previous.state || current.address !== previous.address ||
            current.runId !== previous.runId || current.sequence !== previous.sequence + 1) continue;
        if (current.state === "reachable") reachableSeconds += end - start;
        if (current.state === "unreachable") {
            downtimeSeconds += end - start;
            const last = outages.at(-1);
            if (last?.end === start && last.address === current.address) last.end = end;
            else outages.push({ start, end, address: current.address });
        }
    }
    const observedSeconds = reachableSeconds + downtimeSeconds;
    return {
        reachableSeconds, downtimeSeconds, unknownSeconds: to - from - observedSeconds,
        availability: observedSeconds ? reachableSeconds / observedSeconds : null,
        outages: outages.slice(-30).reverse()
    };
}

async function readMonitoring(db, userId, labId) {
    const [rows] = await db.execute(
        `SELECT CAST(h.id AS CHAR) AS id, h.group_label AS name, h.address, h.is_active AS active,
                UNIX_TIMESTAMP(m.checked_at) AS checked, m.error AS sample
         FROM lab_session s JOIN app_user u ON u.id = s.created_by AND u.is_active = 1
         LEFT JOIN host h ON h.session_id = s.id
         LEFT JOIN LATERAL (
             SELECT latest.checked_at, latest.error FROM vm_monitoring latest
             WHERE latest.host_id = h.id AND latest.error LIKE ?
             ORDER BY latest.checked_at DESC, latest.id DESC LIMIT 1
         ) AS m ON TRUE
         WHERE s.id = ? AND s.created_by = ? ORDER BY h.is_active DESC, h.group_label, h.id`,
        [markerPattern, labId, userId]
    );
    if (!rows.length) return null;
    return rows.filter((row) => row.id !== null).map((row) => {
        const latest = decodeSample(row);
        return { id: row.id, name: row.name, address: row.address, active: row.active === 1,
            latest, stale: !latest || latest.address !== addressKey(row.address) ||
                Math.floor(Date.now() / 1000) - latest.checked > maxGapSeconds };
    });
}

async function monitoringSummary(db, userId, labId, vmId, from, to) {
    const [rows] = await db.execute(
        `SELECT h.group_label AS name, h.address, h.is_active AS active,
                UNIX_TIMESTAMP(m.checked_at) AS checked, m.error AS sample
         FROM lab_session s JOIN app_user u ON u.id = s.created_by AND u.is_active = 1
         JOIN host h ON h.session_id = s.id AND h.id = ?
         LEFT JOIN vm_monitoring m ON m.host_id = h.id AND m.error LIKE ?
                AND m.checked_at BETWEEN FROM_UNIXTIME(?) AND FROM_UNIXTIME(?)
         WHERE s.id = ? AND s.created_by = ? ORDER BY m.checked_at, m.id`,
        [vmId, markerPattern, from - maxGapSeconds, to, labId, userId]
    );
    if (!rows.length) return null;
    const checks = rows.map(decodeSample).filter(Boolean);
    const { name, address, active } = rows[0];
    return {
        host: { id: vmId, name, address, active: active === 1 }, from, to,
        ...summarizeChecks(checks, from, to),
        checks: checks.filter((check) => check.checked >= from).slice(-30).reverse()
    };
}

module.exports = { startMonitoring, recordMonitoringCycle, probeSSH, summarizeChecks, readMonitoring, monitoringSummary };
