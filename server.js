const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const os = require("os");


const host = "127.0.0.1";
const port = Number(process.env.PORT || 4173);
const publicDirectory = __dirname;

const vmHost = "48.193.41.252";
const vmUsername = "azureuser";

const sshKeyPath = path.join(
    os.homedir(),
    ".ssh",
    "incidentlab-vm01_key.pem"
);

const monitoringLogPath = path.join(
    __dirname,
    "monitoring_logs",
    "vm-status.jsonl"
);



const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8"
};

function sendJson(response, statusCode, payload) {
    response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    response.end(JSON.stringify(payload));
}

async function generateScript(payload) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error("OPENAI_API_KEY is not configured");

    const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
    const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
    const systemPrompt =
        "You translate faculty incident descriptions into deterministic, safe student exercise scripts. " +
        "Return only a YAML-like incident script. Include incident, target_vm, duration_minutes, steps, " +
        "and source_description. Use defensive investigation tasks and never include destructive commands.";

    const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(30000),
        headers: {
            "Authorization": `Bearer ${apiKey}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            model,
            temperature: 0.2,
            messages: [
                { role: "system", content: systemPrompt },
                {
                    role: "user",
                    content:
                        `Incident name: ${payload.name}\n` +
                        `Target VM: ${payload.vm}\n` +
                        `Duration: ${payload.duration} minutes\n` +
                        `Plain-English description:\n${payload.description}`
                }
            ]
        })
    });

    if (!response.ok) {
        await response.body?.cancel();
        throw new Error("Incident generation provider failed");
    }

    const result = await response.json();
    let script = result.choices?.[0]?.message?.content?.trim();
    if (!script) throw new Error("The LLM returned no script");
    script = script.replace(/^```(?:yaml|text)?\s*/i, "").replace(/\s*```$/, "").trim();
    return script;
}

function checkFacultySession(cookie) {
    if (!cookie) return Promise.resolve(401);

    return new Promise((resolve) => {
        const check = http.get({
            hostname: "127.0.0.1",
            port: 3000,
            path: "/api/session",
            headers: { Cookie: cookie },
            signal: AbortSignal.timeout(3000)
        }, (sessionResponse) => {
            sessionResponse.resume();
            const status = sessionResponse.statusCode;
            resolve(status === 200 || status === 401 ? status : 503);
        });
        check.on("error", () => resolve(503));
    });
}

let activeVMCheck;

function checkVMStatus() {
    if (activeVMCheck) return activeVMCheck;

    activeVMCheck = new Promise((resolve) => {
        execFile(
            "ssh",
            [
                "-i", sshKeyPath,
                "-o", "BatchMode=yes",
                "-o", "StrictHostKeyChecking=yes",
                "-o", "ConnectTimeout=10",
                vmUsername + "@" + vmHost,
                "hostname && uptime -p"
            ],
            {
                timeout: 15000,
                maxBuffer: 4096,
                windowsHide: true
            },
            (error, stdout) => {
                const information = error ? null : stdout.trim();
                const logEntry = {
                    timestamp: new Date().toISOString(),
                    vm: "incidentlab-vm01",
                    result: error ? "Unavailable" : "Reachable",
                    uptime: information
                };

                try {
                    fs.mkdirSync(path.dirname(monitoringLogPath), { recursive: true });
                    fs.appendFileSync(monitoringLogPath, JSON.stringify(logEntry) + "\n");
                } catch (logError) {
                    console.error("Unable to write monitoring log:", logError.code);
                }

                if (error) console.error("VM SSH check failed:", error.code);
                resolve(information);
            }
        );
    }).finally(() => { activeVMCheck = undefined; });

    return activeVMCheck;
}

async function handleGeneration(request, response) {
    if (request.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
        sendJson(response, 415, { error: "Expected application/json" });
        return;
    }

    const chunks = [];
    let bytes = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length;
        if (bytes > 64 * 1024) {
            response.setHeader("Connection", "close");
            sendJson(response, 413, { error: "Incident request is too large" });
            return;
        }
        chunks.push(chunk);
    }

    let payload;
    try {
        payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
        sendJson(response, 400, { error: "Invalid JSON" });
        return;
    }

    if (typeof payload?.name !== "string" || !payload.name.trim() ||
        typeof payload.description !== "string" || !payload.description.trim()) {
        sendJson(response, 400, { error: "Name and description are required" });
        return;
    }

    try {
        const script = await generateScript(payload);
        sendJson(response, 200, { script });
    } catch {
        sendJson(response, 503, { error: "Incident generation is temporarily unavailable" });
    }
}

const server = http.createServer(async (request, response) => {
    const pathname = request.url.split("?")[0];
    const apiMethod = pathname === "/api/vm-status" ? "GET" :
        pathname === "/api/generate-script" ? "POST" : null;

    if (apiMethod) {
        if (request.method !== apiMethod) {
            response.setHeader("Allow", apiMethod);
            sendJson(response, 405, { error: "Method not allowed" });
            return;
        }

        const origin = request.headers.origin;
        if (origin && origin !== `http://${host}:${server.address().port}`) {
            sendJson(response, 403, { error: "Origin not allowed" });
            return;
        }

        const sessionStatus = await checkFacultySession(request.headers.cookie);
        if (sessionStatus !== 200) {
            sendJson(response, sessionStatus, {
                error: sessionStatus === 401 ? "Please log in first" : "Login is temporarily unavailable",
                code: sessionStatus === 401 ? "SESSION_REQUIRED" : "SESSION_UNAVAILABLE"
            });
            return;
        }

        if (pathname === "/api/generate-script") {
            try {
                await handleGeneration(request, response);
            } catch {
                if (!response.destroyed && !response.headersSent) {
                    sendJson(response, 400, { error: "Unable to read incident request" });
                }
            }
            return;
        }

        const information = await checkVMStatus();
        if (information === null) {
            sendJson(response, 503, { error: "Unable to retrieve VM status" });
        } else {
            sendJson(response, 200, { status: "Online", information });
        }
        return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
    }

    const requestPath = pathname === "/" ? "/index.html" : pathname;

    const allowedFiles = new Set([
        "/index.html",
        "/login.html",
        "/signup.html",
        "/style.css",
        "/script.js"
    ]);

    if (!allowedFiles.has(requestPath)) {
        sendJson(response, 404, { error: "Not found" });
        return;
    }

    const filePath = path.resolve(publicDirectory, `.${decodeURIComponent(requestPath)}`);
    if (!filePath.startsWith(publicDirectory)) {
        sendJson(response, 403, { error: "Forbidden" });
        return;
    }

    fs.readFile(filePath, (error, data) => {
        if (error) {
            sendJson(response, 404, { error: "Not found" });
            return;
        }
        const contentType = mimeTypes[path.extname(filePath)] || "application/octet-stream";
        response.writeHead(200, { "Content-Type": contentType });
        response.end(request.method === "HEAD" ? undefined : data);
    });
});


server.listen(port, host, () => {
    console.log("IncidentLab running at http://" + host + ":" + port);

    if (process.env.ENABLE_VM_MONITORING === "true") {
        console.log("Background VM monitoring enabled");

        setInterval(checkVMStatus, 60000);
    }
});

