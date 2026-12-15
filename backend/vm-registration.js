const express = require("express");
const { addressKey, validAddress, sshSettings } = require("./ssh-config");
const { readMonitoring, monitoringSummary } = require("./vm-monitoring");
const mountTabletopRuns = require("./tabletop-runs");
const mountRecovery = require("./recovery");

const normalizedAddress = "LOWER(TRIM(TRAILING '.' FROM TRIM(address)))";

function reject(status, message) {
    throw Object.assign(new Error(message), { status });
}

function validId(value) {
    return typeof value === "string" && /^[1-9][0-9]{0,18}$/.test(value) &&
        BigInt(value) <= 9223372036854775807n;
}

function readVm(body) {
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const rawAddress = typeof body?.address === "string" ? body.address.trim() : "";
    const address = addressKey(rawAddress);

    if (!name || name.length > 100 || /[\x00-\x1f\x7f]/.test(name)) {
        reject(400, "Enter a VM name of 1 to 100 characters.");
    }
    if (!validAddress(rawAddress)) {
        reject(400, "Enter a valid IPv4 address or hostname.");
    }
    return { name, address };
}

async function withOwnedLab(db, labId, userId, operation) {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();
        // The parent row serializes address checks and writes for this lab.
        const [labs] = await connection.execute(
            `SELECT s.id FROM lab_session AS s
             JOIN app_user AS u ON u.id = s.created_by AND u.is_active = 1
             WHERE s.id = ? AND s.created_by = ? FOR UPDATE OF s`,
            [labId, userId]
        );
        if (!labs.length) reject(404, "Lab session not found.");
        const result = await operation(connection);
        await connection.commit();
        return result;
    } catch (error) {
        try {
            await connection.rollback();
        } catch {
            connection.destroy();
        }
        throw error;
    } finally {
        connection.release();
    }
}

async function findAddress(connection, labId, address) {
    const [[vm]] = await connection.execute(
        `SELECT CAST(id AS CHAR) AS id, is_active FROM host
         WHERE session_id = ? AND ${normalizedAddress} = ?
         ORDER BY is_active DESC, id LIMIT 1`,
        [labId, address]
    );
    return vm;
}

module.exports = function createVmRouter(db, dashboardOrigin) {
    const router = express.Router();

    router.use((req, res, next) => {
        res.set("Cache-Control", "no-store");
        if (!validId(req.session.userId)) reject(403, "A faculty session is required.");
        if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
            req.headers.origin && req.headers.origin !== dashboardOrigin) {
            reject(403, "Origin not allowed.");
        }
        next();
    });

    for (const param of ["labId", "vmId", "runId"]) {
        router.param(param, (req, res, next, value) => {
            if (!validId(value)) reject(400, "Invalid record ID.");
            next();
        });
    }

    router.get("/", async (req, res) => {
        const [labs] = await db.execute(
            `SELECT CAST(s.id AS CHAR) AS id, s.name
             FROM lab_session AS s JOIN app_user AS u ON u.id = s.created_by AND u.is_active = 1
             WHERE s.created_by = ? ORDER BY s.name, s.id`,
            [req.session.userId]
        );
        res.json({ labs });
    });

    router.get("/:labId/vms", async (req, res) => {
        const [rows] = await db.execute(
            `SELECT CAST(h.id AS CHAR) AS id, h.group_label AS name, h.address
             FROM lab_session AS s JOIN app_user AS u ON u.id = s.created_by AND u.is_active = 1
             LEFT JOIN host AS h ON h.session_id = s.id AND h.is_active = 1
             WHERE s.id = ? AND s.created_by = ? ORDER BY h.group_label, h.id`,
            [req.params.labId, req.session.userId]
        );
        if (!rows.length) reject(404, "Lab session not found.");
        res.json({ vms: rows.filter((row) => row.id !== null) });
    });

    router.get("/:labId/monitoring", async (req, res) => {
        const hosts = await readMonitoring(db, req.session.userId, req.params.labId);
        if (!hosts) reject(404, "Lab session not found.");
        res.json({ hosts });
    });

    router.get("/:labId/vms/:vmId/monitoring", async (req, res) => {
        const to = Math.floor(Date.now() / 1000);
        const from = to - 86400;
        const history = await monitoringSummary(db, req.session.userId, req.params.labId, req.params.vmId, from, to);
        if (!history) reject(404, "VM not found.");
        res.json(history);
    });

    router.post("/:labId/vms", async (req, res) => {
        if (!req.is("application/json")) reject(415, "Expected application/json.");
        const { name, address } = readVm(req.body);
        const { labId } = req.params;

        const reactivated = await withOwnedLab(db, labId, req.session.userId, async (connection) => {
            const existing = await findAddress(connection, labId, address);
            if (existing?.is_active === 1) reject(409, "This address is already registered in this lab.");
            const { reference, sshUser } = sshSettings(labId, address);
            if (existing) {
                await connection.execute(
                    `UPDATE host SET group_label = ?, address = ?, ssh_key_ref = ?,
                         ssh_user = COALESCE(?, ssh_user), is_active = 1
                     WHERE id = ? AND session_id = ?`,
                    [name, address, reference, sshUser, existing.id, labId]
                );
                return true;
            }
            await connection.execute(
                `INSERT INTO host (session_id, group_label, address, ssh_key_ref, ssh_user)
                 VALUES (?, ?, ?, ?, COALESCE(?, DEFAULT(ssh_user)))`,
                [labId, name, address, reference, sshUser]
            );
            return false;
        });

        res.status(reactivated ? 200 : 201).json({ reactivated });
    });

    router.patch("/:labId/vms/:vmId", async (req, res) => {
        if (!req.is("application/json")) reject(415, "Expected application/json.");
        const { name, address } = readVm(req.body);
        const { labId, vmId } = req.params;

        await withOwnedLab(db, labId, req.session.userId, async (connection) => {
            const [[vm]] = await connection.execute(
                "SELECT address FROM host WHERE id = ? AND session_id = ? AND is_active = 1 FOR UPDATE",
                [vmId, labId]
            );
            if (!vm) reject(404, "VM not found.");
            if (addressKey(vm.address) === address) {
                await connection.execute(
                    "UPDATE host SET group_label = ? WHERE id = ? AND session_id = ?",
                    [name, vmId, labId]
                );
                return;
            }
            if (await findAddress(connection, labId, address)) {
                reject(409, "This address already has a VM record in this lab.");
            }
            const { reference, sshUser } = sshSettings(labId, address);
            await connection.execute(
                `UPDATE host SET group_label = ?, address = ?, ssh_key_ref = ?, ssh_user = COALESCE(?, ssh_user)
                 WHERE id = ? AND session_id = ?`,
                [name, address, reference, sshUser, vmId, labId]
            );
        });

        res.sendStatus(204);
    });

    router.delete("/:labId/vms/:vmId", async (req, res) => {
        const { labId, vmId } = req.params;
        await withOwnedLab(db, labId, req.session.userId, async (connection) => {
            const [result] = await connection.execute(
                "UPDATE host SET is_active = 0 WHERE id = ? AND session_id = ? AND is_active = 1",
                [vmId, labId]
            );
            if (!result.affectedRows) reject(404, "VM not found.");
        });
        res.sendStatus(204);
    });

    mountTabletopRuns(router, { db, withOwnedLab, validId, reject });
    mountRecovery(router, { db, withOwnedLab, reject });

    router.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        if (error.status >= 400 && error.status < 500) {
            return res.status(error.status).json({ error: error.message });
        }
        console.error("Lab request failed:", error.code || error.name);
        res.status(503).json({ error: "Lab service is temporarily unavailable." });
    });

    return router;
};
