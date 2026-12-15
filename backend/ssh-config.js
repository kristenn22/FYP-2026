const { isIPv4 } = require("node:net");

function addressKey(address) {
    return address.trim().toLowerCase().replace(/\.$/, "");
}

function validAddress(address) {
    const normalized = addressKey(address);
    const labels = normalized.split(".");
    return normalized.length <= 253 && (isIPv4(address) ||
        (!/^[0-9]+$/.test(labels.at(-1)) &&
            labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))));
}

function validSshUser(user) {
    return typeof user === "string" && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/.test(user);
}

function sshSettings(labId, address) {
    const configured = JSON.parse(process.env.VM_SSH_KEY_REFS || "{}");
    const entry = configured?.[labId]?.[address];
    const reference = typeof entry === "string" ? entry : entry?.reference;
    if (typeof reference !== "string" || !reference.trim() || reference.length > 500 ||
        /[\x00-\x1f\x7f]/.test(reference) || reference.trimStart().startsWith("-----BEGIN ")) {
        throw Object.assign(new Error("An administrator must configure an SSH key reference for this VM in this lab."), { status: 409 });
    }
    if (typeof entry === "string") return { reference, sshUser: null };
    if (!validSshUser(entry.sshUser)) {
        throw Object.assign(new Error("The configured SSH username for this VM is invalid."), { status: 409 });
    }
    return { reference, sshUser: entry.sshUser };
}

module.exports = { addressKey, validAddress, validSshUser, sshSettings };
