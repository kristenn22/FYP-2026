const runType = "tabletop";

function readSnapshot(promptText) {
    const snapshot = JSON.parse(promptText);
    return {
        name: snapshot.name,
        description: snapshot.description,
        durationMinutes: snapshot.durationMinutes
    };
}

module.exports = function mountTabletopRuns(router, { db, withOwnedLab, validId, reject }) {
    router.get("/:labId/tabletop-runs", async (req, res) => {
        const [rows] = await db.execute(
            `SELECT CAST(r.id AS CHAR) AS id, r.status, i.prompt_text AS promptText,
                    COALESCE(NULLIF(h.group_label, ''), h.address) AS hostName,
                    UNIX_TIMESTAMP(r.started_at) AS started, UNIX_TIMESTAMP(r.finished_at) AS finished
             FROM lab_session s JOIN app_user u ON u.id = s.created_by AND u.is_active = 1
             LEFT JOIN (incident i JOIN incident_run r ON r.incident_id = i.id AND r.run_type = ?
                JOIN host h ON h.id = r.host_id AND h.session_id = i.session_id) ON i.session_id = s.id
             WHERE s.id = ? AND s.created_by = ?
             ORDER BY (r.status = 'running') DESC, r.started_at DESC, r.id DESC`,
            [runType, req.params.labId, req.session.userId]
        );
        if (!rows.length) reject(404, "Lab session not found.");
        const runs = rows.filter((row) => row.id !== null).map(({ promptText, ...row }) => ({
            ...row, ...readSnapshot(promptText)
        }));
        res.json({ runs });
    });

    router.post("/:labId/tabletop-runs", async (req, res) => {
        if (!req.is("application/json")) reject(415, "Expected application/json.");
        const { hostId, requestId, durationMinutes } = req.body ?? {};
        const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        const description = typeof req.body?.description === "string" ? req.body.description.trim() : "";
        if (!validId(hostId) || typeof requestId !== "string" ||
            !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId) ||
            !name || name.length > 255 || !description || description.length > 8000 ||
            !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
            reject(400, "Enter a valid registered VM, incident name, description and duration.");
        }

        const { labId } = req.params;
        const userId = req.session.userId;
        const snapshot = { requestId, name, description, durationMinutes };
        const result = await withOwnedLab(db, labId, userId, async (connection) => {
            const [[previous]] = await connection.execute(
                `SELECT CAST(r.id AS CHAR) AS id, CAST(r.host_id AS CHAR) AS hostId,
                        r.status, i.prompt_text AS promptText
                 FROM incident i JOIN incident_run r ON r.incident_id = i.id
                 WHERE i.session_id = ? AND r.run_type = ? AND
                    JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(i.prompt_text), i.prompt_text, '{}'), '$.requestId')) = ?
                 LIMIT 1`,
                [labId, runType, requestId]
            );
            if (previous) {
                const saved = readSnapshot(previous.promptText);
                if (previous.hostId !== hostId || saved.name !== name ||
                    saved.description !== description || saved.durationMinutes !== durationMinutes) {
                    reject(409, "This exercise request was already used for different details.");
                }
                return { id: previous.id, status: previous.status, replayed: true };
            }

            const [[host]] = await connection.execute(
                "SELECT id FROM host WHERE id = ? AND session_id = ? AND is_active = 1 FOR UPDATE",
                [hostId, labId]
            );
            if (!host) reject(404, "Active registered VM not found in this lab.");

            await connection.execute(
                "INSERT INTO incident (session_id, prompt_text, created_by) VALUES (?, ?, ?)",
                [labId, JSON.stringify(snapshot), userId]
            );
            await connection.execute(
                `INSERT INTO incident_run (incident_id, host_id, run_type, status, started_at)
                 VALUES (LAST_INSERT_ID(), ?, ?, 'running', CURRENT_TIMESTAMP)`,
                [hostId, runType]
            );
            const [[run]] = await connection.query("SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id");
            return { id: run.id, status: "running", replayed: false };
        });
        res.status(result.replayed ? 200 : 201).json(result);
    });

    router.patch("/:labId/tabletop-runs/:runId/complete", async (req, res) => {
        const { labId, runId } = req.params;
        await withOwnedLab(db, labId, req.session.userId, async (connection) => {
            const [[run]] = await connection.execute(
                `SELECT r.status FROM incident_run r JOIN incident i ON i.id = r.incident_id
                 JOIN host h ON h.id = r.host_id AND h.session_id = i.session_id
                 WHERE r.id = ? AND i.session_id = ? AND r.run_type = ? FOR UPDATE OF r`,
                [runId, labId, runType]
            );
            if (!run) reject(404, "Tabletop exercise not found.");
            if (run.status === "completed") return;
            if (run.status !== "running") reject(409, "Only running tabletop exercises can be completed.");
            await connection.execute(
                "UPDATE incident_run SET status = 'completed', finished_at = CURRENT_TIMESTAMP WHERE id = ?",
                [runId]
            );
        });
        res.sendStatus(204);
    });
};
