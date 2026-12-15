
const fs = require("fs");
const path = require("path");

const logPath = path.join(
    __dirname,
    "..",
    "monitoring_logs",
    "vm-status.jsonl"
);

if (!fs.existsSync(logPath)) {
    console.log("Monitoring log file not found.");
    process.exit(1);
}

const content = fs.readFileSync(logPath, "utf8");

const hosts = new Map([["incidentlab-vm01", { reachable: 0, unavailable: 0, unknown: 0 }]]);
let invalid = 0;

for (const line of content.split("\n")) {
    if (line.trim() === "") {
        continue;
    }

    try {
        const record = JSON.parse(line);

        if (record.vm === "incidentlab-vm01" || /^host-[1-9][0-9]*$/.test(record.vm)) {
            if (!hosts.has(record.vm)) hosts.set(record.vm, { reachable: 0, unavailable: 0, unknown: 0 });
            const counts = hosts.get(record.vm);
            if (record.result === "Reachable") counts.reachable++;
            else if (record.result === "Unavailable") counts.unavailable++;
            else if (record.result === "Unknown") counts.unknown++;
        }
    } catch (error) {
        invalid++;
    }
}

console.log("=== IncidentLab Monitoring Report ===");
for (const [vm, counts] of hosts) {
    console.log("VM:", vm);
    console.log("Successful SSH checks:", counts.reachable);
    console.log("Failed SSH checks:", counts.unavailable);
    console.log("Total checks with an SSH result:", counts.reachable + counts.unavailable);
    if (counts.unknown) console.log("Checks without an SSH result:", counts.unknown);
}
console.log("Invalid records:", invalid);

const csvPath = path.join(
    __dirname,
    "..",
    "monitoring_logs",
    "vm-summary.csv"
);

const csvContent =
    "VM,Successful Checks,Failed Checks,Total Checks,Invalid Records\n" +
    Array.from(hosts, ([vm, { reachable, unavailable }]) =>
        [vm, reachable, unavailable, reachable + unavailable, vm === "incidentlab-vm01" ? invalid : 0].join(",")
    ).join("\n") + "\n";

fs.writeFileSync(csvPath, csvContent, "utf8");

console.log("CSV report successfully created!");
