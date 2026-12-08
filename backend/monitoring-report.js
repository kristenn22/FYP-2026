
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

let reachable = 0;
let unavailable = 0;
let invalid = 0;

for (const line of content.split("\n")) {
    if (line.trim() === "") {
        continue;
    }

    try {
        const record = JSON.parse(line);

        if (record.vm === "incidentlab-vm01") {
            if (record.result === "Reachable") {
                reachable++;
            } else if (record.result === "Unavailable") {
                unavailable++;
            }
        }
    } catch (error) {
        invalid++;
    }
}

console.log("=== IncidentLab Monitoring Report ===");
console.log("VM: incidentlab-vm01");
console.log("Successful SSH checks:", reachable);
console.log("Failed SSH checks:", unavailable);
console.log("Total checks:", reachable + unavailable);
console.log("Invalid records:", invalid);

const csvPath = path.join(
    __dirname,
    "..",
    "monitoring_logs",
    "vm-summary.csv"
);

const csvContent =
    "VM,Successful Checks,Failed Checks,Total Checks,Invalid Records\n" +
    "incidentlab-vm01," +
    reachable + "," +
    unavailable + "," +
    (reachable + unavailable) + "," +
    invalid + "\n";

fs.writeFileSync(csvPath, csvContent, "utf8");

console.log("CSV report successfully created!");
