const maxDuration = 2147483647;

function configuredRto() {
    const value = process.env.RECOVERY_RTO_MINUTES;
    if (!value || !/^\d+$/.test(value)) return null;
    const minutes = Number(value);
    return Number.isSafeInteger(minutes) && minutes <= Math.floor(maxDuration / 60) ? minutes : null;
}

function objective(targetMinutes, actual, scale = 1) {
    return {
        targetMinutes,
        status: targetMinutes === null || actual === null ? "Unknown" :
            actual <= targetMinutes * scale ? "Met" : "Exceeded"
    };
}

function readEvidence(body, now, reject) {
    const { impactStartedAt, recoveredAt = null, backupTimestamp = null, estimatedLossMinutes = null,
        notes = "" } = body ?? {};
    for (const [name, value] of [
        ["impact start", impactStartedAt], ["recovery confirmation", recoveredAt], ["restored backup", backupTimestamp]
    ]) {
        if (value === null && name !== "impact start") continue;
        if (!Number.isSafeInteger(value) || value < 1 || value > now) {
            reject(400, "Enter a valid " + name + " time that is not in the future.");
        }
    }
    const recoverySeconds = recoveredAt === null ? null : recoveredAt - impactStartedAt;
    if (recoverySeconds !== null && (recoverySeconds < 0 || recoverySeconds > maxDuration)) {
        reject(400, "Recovery must be at or after impact start and within the supported duration.");
    }
    if (estimatedLossMinutes !== null &&
        (!Number.isInteger(estimatedLossMinutes) || estimatedLossMinutes < 0 || estimatedLossMinutes > maxDuration)) {
        reject(400, "Estimated loss must be a nonnegative whole number of minutes.");
    }
    if (backupTimestamp !== null && (recoveredAt === null || backupTimestamp > impactStartedAt)) {
        reject(400, "A restored backup must be at or before impact start and requires a recovery confirmation time.");
    }
    if (backupTimestamp !== null && estimatedLossMinutes !== null) {
        reject(400, "Enter either a restored backup time or an estimated loss, not both.");
    }
    if (typeof notes !== "string" || notes.length > 4000) {
        reject(400, "Notes must contain at most 4000 characters.");
    }
    const dataLossMinutes = backupTimestamp === null ? estimatedLossMinutes :
        Math.ceil((impactStartedAt - backupTimestamp) / 60);
    return { impactStartedAt, recoveredAt, recoverySeconds, backupTimestamp, dataLossMinutes,
        notes: notes.trim() || null };
}

const runColumns = `CAST(r.id AS CHAR) AS runId, r.run_type AS type, r.status,
    CAST(h.id AS CHAR) AS hostId, COALESCE(NULLIF(h.group_label, ''), h.address) AS hostName,
    i.prompt_text AS promptText, s.acceptable_data_loss_minutes AS tolerance`;
const ownedRuns = `FROM lab_session s JOIN app_user u ON u.id = s.created_by AND u.is_active = 1
    JOIN incident i ON i.session_id = s.id
    JOIN incident_run r ON r.incident_id = i.id
    JOIN host h ON h.id = r.host_id AND h.session_id = s.id
    LEFT JOIN recovery_record rr ON rr.incident_run_id = r.id`;

function publicRun(row) {
    let name = "Run #" + row.runId;
    if (row.type === "tabletop") {
        try {
            const prompt = JSON.parse(row.promptText);
            if (typeof prompt?.name === "string" && prompt.name.trim()) name = prompt.name;
        } catch {
            // Older tabletop runs may have plain-text prompts.
        }
    }
    return { id: row.runId, name, type: row.type, status: row.status, hostId: row.hostId, hostName: row.hostName };
}

module.exports = function mountRecovery(router, { db, withOwnedLab, reject }) {
    router.get("/:labId/recovery-runs", async (req, res) => {
        const [rows] = await db.execute(
            `SELECT ${runColumns}, rr.id IS NOT NULL AS hasRecovery
             ${ownedRuns} WHERE s.id = ? AND s.created_by = ? ORDER BY r.started_at DESC, r.id DESC`,
            [req.params.labId, req.session.userId]
        );
        if (!rows.length) {
            const [[lab]] = await db.execute(
                `SELECT s.id FROM lab_session s JOIN app_user u ON u.id = s.created_by AND u.is_active = 1
                 WHERE s.id = ? AND s.created_by = ?`, [req.params.labId, req.session.userId]
            );
            if (!lab) reject(404, "Lab session not found.");
        }
        res.json({ runs: rows.map((row) => ({ ...publicRun(row), hasRecovery: Boolean(row.hasRecovery) })) });
    });

    router.get("/:labId/runs/:runId/recovery", async (req, res) => {
        const [[row]] = await db.execute(
            `SELECT ${runColumns}, CAST(rr.id AS CHAR) AS recoveryId, CAST(rr.host_id AS CHAR) AS recoveryHostId,
                    UNIX_TIMESTAMP(rr.impact_started_at) AS impactStartedAt,
                    UNIX_TIMESTAMP(rr.recovered_at) AS recoveredAt,
                    UNIX_TIMESTAMP(rr.backup_timestamp) AS backupTimestamp,
                    rr.recovery_seconds AS recoverySeconds, rr.data_loss_minutes AS dataLossMinutes, rr.notes
             ${ownedRuns} WHERE s.id = ? AND s.created_by = ? AND r.id = ?`,
            [req.params.labId, req.session.userId, req.params.runId]
        );
        if (!row) reject(404, "Incident run not found.");
        if (row.recoveryId && row.recoveryHostId !== row.hostId) {
            reject(409, "The recovery record is linked to a different host.");
        }
        const { impactStartedAt, recoveredAt, recoverySeconds, backupTimestamp, dataLossMinutes, notes } = row;
        const recovery = row.recoveryId ? {
            id: row.recoveryId, impactStartedAt, recoveredAt, recoverySeconds, backupTimestamp, dataLossMinutes, notes
        } : null;
        res.json({
            run: publicRun(row), recovery,
            rto: objective(configuredRto(),
                recoveredAt !== null && Number.isInteger(recoverySeconds) && recoverySeconds >= 0 ? recoverySeconds : null, 60),
            rpo: objective(row.tolerance >= 0 ? row.tolerance : null,
                Number.isInteger(dataLossMinutes) && dataLossMinutes >= 0 ? dataLossMinutes : null)
        });
    });

    router.put("/:labId/runs/:runId/recovery", async (req, res) => {
        if (!req.is("application/json")) reject(415, "Expected application/json.");
        const evidence = readEvidence(req.body, Math.floor(Date.now() / 1000), reject);
        const { labId, runId } = req.params;
        const created = await withOwnedLab(db, labId, req.session.userId, async (connection) => {
            const [[run]] = await connection.execute(
                `SELECT ${runColumns}, CAST(rr.host_id AS CHAR) AS recoveryHostId
                 ${ownedRuns} WHERE s.id = ? AND s.created_by = ? AND r.id = ? FOR UPDATE OF r`,
                [labId, req.session.userId, runId]
            );
            if (!run) reject(404, "Incident run not found.");
            if (run.recoveryHostId && run.recoveryHostId !== run.hostId) {
                reject(409, "The recovery record is linked to a different host.");
            }
            const tolerance = run.tolerance;
            const withinTolerance = tolerance < 0 || evidence.dataLossMinutes === null ? null :
                Number(evidence.dataLossMinutes <= tolerance);
            const values = [
                evidence.impactStartedAt, evidence.recoveredAt, evidence.recoverySeconds, evidence.backupTimestamp,
                evidence.dataLossMinutes, withinTolerance, evidence.notes
            ];
            if (run.recoveryHostId) {
                await connection.execute(
                    `UPDATE recovery_record SET impact_started_at = FROM_UNIXTIME(?), recovered_at = FROM_UNIXTIME(?),
                         recovery_seconds = ?, backup_timestamp = FROM_UNIXTIME(?), data_loss_minutes = ?,
                         within_loss_tolerance = ?, notes = ? WHERE incident_run_id = ? AND host_id = ?`,
                    [...values, runId, run.hostId]
                );
                return false;
            }
            try {
                await connection.execute(
                    `INSERT INTO recovery_record
                        (incident_run_id, host_id, impact_started_at, recovered_at, recovery_seconds, backup_timestamp,
                         data_loss_minutes, within_loss_tolerance, notes)
                     VALUES (?, ?, FROM_UNIXTIME(?), FROM_UNIXTIME(?), ?, FROM_UNIXTIME(?), ?, ?, ?)`,
                    [runId, run.hostId, ...values]
                );
            } catch (error) {
                if (error.code === "ER_DUP_ENTRY") reject(409, "Recovery details already exist. Reload before editing.");
                throw error;
            }
            return true;
        });
        res.status(created ? 201 : 200).json({ saved: true });
    });
};
