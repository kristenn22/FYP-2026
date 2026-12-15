const assert = require("node:assert/strict");
const test = require("node:test");
const childProcess = require("node:child_process");

test("SSH distinguishes a switched-off or unreachable VM from an inconclusive check", async (t) => {
    const exec = t.mock.method(childProcess, "execFile");
    const { probeSSH } = require("./vm-monitoring");
    const host = { labId: "1", address: "vm.example.test", sshUser: "labuser", keyRef: __filename };
    const originalConfig = process.env.VM_SSH_KEY_REFS;
    t.after(() => {
        if (originalConfig === undefined) delete process.env.VM_SSH_KEY_REFS;
        else process.env.VM_SSH_KEY_REFS = originalConfig;
    });
    process.env.VM_SSH_KEY_REFS = JSON.stringify({
        1: { [host.address]: { reference: __filename, sshUser: host.sshUser } }
    });

    const outcomes = [
        [null, "123.45 678.90\n", "", "reachable", 123],
        [{ code: 255 }, "", "ssh: connect to host vm.example.test port 22: Connection timed out", "unreachable", null],
        [{ code: 255 }, "", "Permission denied (publickey).", "unknown", null],
        [{ code: 255 }, "", "Host key verification failed.", "unknown", null],
        [{ code: "ENOENT" }, "", "", "unknown", null]
    ];
    for (const [error, stdout, stderr, state, uptimeSeconds] of outcomes) {
        exec.mock.mockImplementation((command, args, options, callback) => {
            assert.equal(command, "ssh");
            assert.ok(args.includes("StrictHostKeyChecking=yes"));
            assert.ok(args.includes("BatchMode=yes"));
            assert.equal(args.at(-1), "cat /proc/uptime");
            callback(error, stdout, stderr);
        });
        const result = await probeSSH(host);
        assert.equal(result.state, state);
        assert.equal(result.uptimeSeconds, uptimeSeconds);
    }
    const calls = exec.mock.callCount();
    assert.equal((await probeSSH({ ...host, sshUser: "different" })).reason, "configuration");
    assert.equal((await probeSSH({ ...host, address: "unapproved.example.test" })).reason, "configuration");
    assert.equal(exec.mock.callCount(), calls);
});

test("only adjacent, agreeing checks count towards uptime or downtime", () => {
    const { summarizeChecks } = require("./vm-monitoring");
    const sample = (checked, state, sequence, runId = "first", address = "vm.example.test") =>
        ({ checked, state, sequence, runId, address });
    const result = summarizeChecks([
        sample(90, "reachable", 0),
        sample(150, "reachable", 1),
        sample(210, "unreachable", 2),
        sample(270, "unreachable", 3),
        sample(330, "unreachable", 4),
        sample(450, "unreachable", 5),
        sample(490, "unreachable", 0, "restart"),
        sample(550, "unreachable", 2, "restart"),
        sample(610, "unreachable", 3, "restart", "changed.example.test"),
        sample(670, "unknown", 4, "restart", "changed.example.test")
    ], 100, 700);
    assert.equal(result.reachableSeconds, 50);
    assert.equal(result.downtimeSeconds, 120);
    assert.equal(result.unknownSeconds, 430);
    assert.equal(result.availability, 50 / 170);
    assert.deepEqual(result.outages, [{ start: 210, end: 330, address: "vm.example.test" }]);
    assert.equal(summarizeChecks([], 100, 700).availability, null);
});
