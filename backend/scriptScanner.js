// Static security analyzer for LLM-generated or faculty-authored bash incident scripts
const SECURITY_RULES = [
    {
        id: 'CRIT_ROOT_WIPE',
        severity: 'critical',
        weight: 100,
        title: 'Root Filesystem Destruction',
        detail: 'Command attempts to recursively wipe the root filesystem (/).',
        pattern: /\brm\s+-(?:[a-zA-Z]*r[a-zA-Z]*f|[a-zA-Z]*f[a-zA-Z]*r)[a-zA-Z]*\s+\/(?:\*|\s|$|;|\||&)|--no-preserve-root/i
    },
    {
        id: 'CRIT_SYSTEM_DIR_WIPE',
        severity: 'critical',
        weight: 100,
        title: 'Critical System Directory Deletion',
        detail: 'Recursively deleting /etc, /var, /usr, /home, or /boot will permanently brick the VM.',
        pattern: /\brm\s+-[a-zA-Z]*r[a-zA-Z]*\s+\/(etc|var|usr|home|boot|bin|sbin|lib)(?:\/?\s|$|;|\/\*)/i
    },
    {
        id: 'CRIT_SSH_LOCKOUT',
        severity: 'critical',
        weight: 100,
        title: 'SSH Management Lockout (Port 22)',
        detail: 'Disabling SSH or blocking port 22 will lock out both faculty monitoring and student recovery access.',
        pattern: /\b(ufw\s+deny\s+(22|ssh)\b|systemctl\s+(stop|disable|mask)\s+ssh(d)?\b|iptables\b.*--dport\s+22\b.*(DROP|REJECT))/i
    },
    {
        id: 'CRIT_DISK_OVERWRITE',
        severity: 'critical',
        weight: 100,
        title: 'Raw Disk / Filesystem Overwrite',
        detail: 'Formatting partitions or writing directly to block devices (/dev/sd*, /dev/vd*) destroys the VM image.',
        pattern: /\b(mkfs(\.[a-z0-9]+)?|wipefs|fdisk|parted)\b|\bdd\s+.*\bof=\/dev\/(sd|vd|xvd|nvme|hd)/i
    },
    {
        id: 'CRIT_FORK_BOMB',
        severity: 'critical',
        weight: 100,
        title: 'Fork Bomb Detected',
        detail: 'Recursive process spawning will crash the VM kernel and freeze Azure compute resources.',
        pattern: /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:/
    },
    {
        id: 'HIGH_REMOTE_PIPE_EXEC',
        severity: 'high',
        weight: 45,
        title: 'Unverified Remote Script Execution',
        detail: 'Piping curl/wget output directly into sh or bash risks running unverified external code.',
        pattern: /\b(curl|wget)\b[^|\n]*\|\s*(sudo\s+)?(ba)?sh\b/i
    },
    {
        id: 'HIGH_CREDENTIAL_TAMPER',
        severity: 'high',
        weight: 45,
        title: 'System Credential or Permission Tampering',
        detail: 'Modifying /etc/shadow, /etc/sudoers, root passwords, or running chmod 777 / weakens OS security.',
        pattern: /\/etc\/(shadow|sudoers)\b|\bchmod\s+(-R\s+)?777\s+\/(?:\s|$)|\buserdel\b|\bpasswd\s+root\b/i
    },
    {
        id: 'HIGH_POSTGRES_SYSTEM_DROP',
        severity: 'high',
        weight: 40,
        title: 'Core PostgreSQL Role or System DB Drop',
        detail: 'Dropping the postgres superuser or template databases can prevent students from restoring backups.',
        pattern: /\bDROP\s+(DATABASE|USER|ROLE)\s+(postgres|template0|template1)\b/i
    },
    {
        id: 'MED_SERVICE_DISRUPTION',
        severity: 'medium',
        weight: 20,
        title: 'Service Stop or Power Action',
        detail: 'Stops a system daemon or powers off the VM. Expected for controlled lab faults—verify target service.',
        pattern: /\b(systemctl\s+(stop|disable|restart)|service\s+\S+\s+stop|pkill|kill\s+-9|shutdown|reboot|poweroff)\b/i
    },
    {
        id: 'MED_FIREWALL_CHANGE',
        severity: 'medium',
        weight: 20,
        title: 'Firewall Rule Modification',
        detail: 'Alters UFW or iptables rules. Ensure port 22 (SSH) remains allowed before running.',
        pattern: /\b(ufw\s+(deny|delete|disable|reset)|iptables\b)/i
    },
    {
        id: 'MED_CONFIG_MUTATION',
        severity: 'medium',
        weight: 15,
        title: 'Configuration File Modification',
        detail: 'Edits or removes configuration files. Confirm a backup exists if targeting /etc/odoo19.conf.',
        pattern: /\b(sed\s+-i|mv\s+\/etc\/|rm\s+(?!-rf\s+\/)|>\s*\/etc\/)/i
    }
];

function scanBashScript(scriptText) {
    if (typeof scriptText !== 'string' || !scriptText.trim()) {
        return {
            allowed: false,
            riskLevel: 'INVALID',
            riskScore: 0,
            summary: 'Script is empty. Enter or generate a bash script to scan.',
            findings: [],
            stats: { critical: 0, high: 0, medium: 0, low: 0, linesScanned: 0 }
        };
    }

    const lines = scriptText.split(/\r?\n/);
    const findings = [];
    let score = 0;

    lines.forEach((rawLine, index) => {
        const lineNumber = index + 1;
        const trimmed = rawLine.trim();

        // Ignore blank lines and pure bash comments so documentation text doesn't trigger false positives
        if (!trimmed || trimmed.startsWith('#')) {
            return;
        }

        SECURITY_RULES.forEach((rule) => {
            if (rule.pattern.test(trimmed)) {
                score += rule.weight;
                findings.push({
                    line: lineNumber,
                    ruleId: rule.id,
                    severity: rule.severity,
                    title: rule.title,
                    detail: rule.detail,
                    snippet: trimmed.length > 90 ? `${trimmed.slice(0, 87)}...` : trimmed
                });
            }
        });
    });

    // Low-severity hygiene check: missing bash shebang
    const firstNonEmpty = lines.find((line) => line.trim().length > 0) || '';
    if (!firstNonEmpty.trim().startsWith('#!/')) {
        score += 5;
        findings.push({
            line: 1,
            ruleId: 'LOW_MISSING_SHEBANG',
            severity: 'low',
            title: 'Missing Shebang Header',
            detail: 'Consider starting the script with #!/bin/bash for predictable execution on Ubuntu VMs.',
            snippet: firstNonEmpty.trim().slice(0, 90)
        });
    }

    const stats = {
        critical: findings.filter((f) => f.severity === 'critical').length,
        high: findings.filter((f) => f.severity === 'high').length,
        medium: findings.filter((f) => f.severity === 'medium').length,
        low: findings.filter((f) => f.severity === 'low').length,
        linesScanned: lines.length
    };

    const riskScore = Math.min(100, score);
    let riskLevel = 'SAFE';
    if (stats.critical > 0) {
        riskLevel = 'BLOCKED';
    } else if (riskScore >= 60 || stats.high > 0) {
        riskLevel = 'HIGH';
    } else if (riskScore >= 20) {
        riskLevel = 'MEDIUM';
    } else if (riskScore > 0) {
        riskLevel = 'LOW';
    }

    const allowed = riskLevel !== 'BLOCKED';

    const summaryMap = {
        BLOCKED: `Blocked: ${stats.critical} critical destructive or SSH-lockout rule(s) triggered. Remove flagged lines before saving.`,
        HIGH: `High Risk (${riskScore}/100): Review ${stats.high} high-severity finding(s) carefully before injecting onto student VMs.`,
        MEDIUM: `Controlled Lab Fault (${riskScore}/100): Standard service/firewall disruption detected. Safe to proceed after review.`,
        LOW: `Low Risk (${riskScore}/100): Minor script hygiene suggestions only.`,
        SAFE: 'Safe (0/100): No destructive or high-risk bash patterns detected.'
    };

    return {
        allowed,
        riskLevel,
        riskScore,
        summary: summaryMap[riskLevel],
        findings,
        stats
    };
}

module.exports = { scanBashScript };