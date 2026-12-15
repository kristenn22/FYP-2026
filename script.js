
const loginForm = document.getElementById("loginForm");
const loginView = document.getElementById("loginView");
const dashboardView = document.getElementById("dashboardView");
const message = document.getElementById("message");
let sessionVersion = 0;
let facultyEmail;
let draftOwnerEmail;

function showDashboard(email) {
    sessionVersion++;
    facultyEmail = email;
    loginView.hidden = true;
    dashboardView.hidden = false;
    document.title = "IncidentLab | Overview";
    if (draftOwnerEmail) {
        if (draftOwnerEmail === email) {
            scenarioDialog.showModal();
        } else {
            closeScenarioDialog();
        }
        draftOwnerEmail = undefined;
    }
    loadVmLabs();
}

function showExpiredSession() {
    if (scenarioDialog.open) {
        draftOwnerEmail = facultyEmail;
        if (generateScriptButton.disabled) generationStatus.textContent = "";
        scenarioDialog.close();
    }
    showLogin();
    message.textContent = "Your session expired. Please log in again.";
    message.className = "error-message";
}

function showLogin() {
    sessionVersion++;
    facultyEmail = undefined;
    dashboardView.hidden = true;
    loginView.hidden = false;
    document.title = "IncidentLab | Faculty Console";
    resetVmRegistration();
}

loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;

    if (!email || !password) {
        message.textContent = "Please enter your email and password.";
        message.className = "error-message";
        return;
    }


message.textContent = "Checking login...";
message.className = "";

try {
    const response = await fetch("http://127.0.0.1:3000/api/login", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        credentials: "include",
        body: JSON.stringify({ email, password })
    });

    const data = await response.json();

    if (!response.ok) {
        message.textContent = data.error || "Login failed.";
        message.className = "error-message";
        return;
    }

    message.textContent = "";
    message.className = "";
    showDashboard(data.email);

} catch (error) {
    message.textContent = "Cannot connect to login server.";
    message.className = "error-message";
}

});


document.getElementById("logoutButton").addEventListener("click", async () => {
    try {
        const response = await fetch("http://127.0.0.1:3000/api/logout", {
            method: "POST",
            credentials: "include"
        });

        if (!response.ok) {
            alert("Logout failed. Please try again.");
            return;
        }

        showLogin();

    } catch (error) {
        alert("Cannot connect to logout server.");
    }
});


document.getElementById("profileButton").addEventListener("click", () => {
    document.getElementById("logoutButton").click();
});

document.getElementById("dashboardHome").addEventListener("click", (event) => {
    event.preventDefault();
    window.scrollTo({ top: 0, behavior: "smooth" });
});

document.getElementById("forgotPassword").addEventListener("click", (event) => {
    event.preventDefault();
    message.textContent = "Please contact your administrator to reset your password.";
    message.className = "info-message";
});

document.getElementById("requestAccess").addEventListener("click", (event) => {
    event.preventDefault();
    message.textContent = "Access requests are handled by your IncidentLab administrator.";
    message.className = "info-message";
});

const scenarioDialog = document.getElementById("scenarioDialog");
const scenarioForm = document.getElementById("scenarioForm");
const scenarioId = document.getElementById("scenarioId");
const scenarioName = document.getElementById("scenarioName");
const scenarioDescription = document.getElementById("scenarioDescription");
const scenarioVm = document.getElementById("scenarioVm");
const scenarioHost = document.getElementById("scenarioHost");
const scenarioSubmit = document.getElementById("scenarioSubmit");
const scenarioRunStatus = document.getElementById("scenarioRunStatus");
const saveScenarioEdits = document.getElementById("saveScenarioEdits");
const tabletopLab = document.getElementById("tabletopLab");
const tabletopStatus = document.getElementById("tabletopStatus");
const tabletopRuns = document.getElementById("tabletopRuns");
const activeExerciseCount = document.getElementById("activeExerciseCount");
const recoveryRun = document.getElementById("recoveryRun");
const recoveryForm = document.getElementById("recoveryForm");
const recoveryFields = document.getElementById("recoveryFields");
const recoveryStatus = document.getElementById("recoveryStatus");
const scenarioDuration = document.getElementById("scenarioDuration");
const scenarioScript = document.getElementById("scenarioScript");
const generatedScriptField = document.getElementById("generatedScriptField");
const generateScriptButton = document.getElementById("generateScriptButton");
const generationStatus = document.getElementById("generationStatus");
const scenarioGrid = document.getElementById("scenarioGrid");
const overviewView = document.getElementById("overviewView");
const scenariosView = document.getElementById("scenariosView");
const toast = document.getElementById("toast");

let scenarios = JSON.parse(localStorage.getItem("incidentLabScenarios") || "[]");
let activeScenarioMode = "create";
let scenarioDialogVersion = 0;
let tabletopListVersion = 0;
let recoveryListVersion = 0;
let recoveryDetailsVersion = 0;
let tabletopRequest;

function showToast(messageText) {
    toast.textContent = messageText;
    toast.classList.add("visible");
    window.setTimeout(() => toast.classList.remove("visible"), 2600);
}

function saveScenarios() {
    localStorage.setItem("incidentLabScenarios", JSON.stringify(scenarios));
}

function deleteIncident(scenario) {
    const confirmed = window.confirm(
        `Delete "${scenario.name}"? This will also remove its saved script.`
    );
    if (!confirmed) return;

    scenarios = scenarios.filter((item) => item.id !== scenario.id);
    saveScenarios();
    renderSavedScenarios();
    showToast(`"${scenario.name}" deleted`);
}

function renderSavedScenarios() {
    scenarioGrid.replaceChildren();

    if (scenarios.length === 0) {
        const empty = document.createElement("div");
        empty.className = "scenario-empty";
        empty.innerHTML = "<span>⚠</span><h3>No saved incidents</h3><p>Create an incident to build your reusable library.</p>";
        scenarioGrid.appendChild(empty);
        return;
    }

    scenarios.forEach((scenario) => {
        const card = document.createElement("article");
        card.className = "scenario-card";

        const icon = document.createElement("div");
        icon.className = "scenario-card-icon";
        icon.textContent = "◈";

        const content = document.createElement("div");
        content.className = "scenario-card-content";
        const title = document.createElement("h3");
        title.textContent = scenario.name;
        const description = document.createElement("p");
        description.textContent = scenario.description;
        const meta = document.createElement("div");
        meta.className = "scenario-meta";
        meta.textContent = `${scenario.vm} • ${scenario.duration} minutes`;
        content.append(title, description, meta);

        if (scenario.script) {
            const scriptBadge = document.createElement("span");
            scriptBadge.className = "scenario-script-badge";
            scriptBadge.textContent = "✓ Script saved";
            content.appendChild(scriptBadge);
        }

        const reuseButton = document.createElement("button");
        reuseButton.type = "button";
        reuseButton.className = "scenario-reuse";
        reuseButton.textContent = "Reuse incident";
        reuseButton.addEventListener("click", () => openScenario("reuse", scenario));

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "scenario-delete";
        deleteButton.textContent = "Delete";
        deleteButton.addEventListener("click", () => deleteIncident(scenario));

        const cardActions = document.createElement("div");
        cardActions.className = "scenario-card-actions";
        cardActions.append(reuseButton, deleteButton);

        card.append(icon, content, cardActions);
        scenarioGrid.appendChild(card);
    });
}

function openScenario(mode, scenario = null) {
    activeScenarioMode = mode;
    const reuse = mode === "reuse";
    scenarioDialogVersion++;
    document.getElementById("scenarioDialogEyebrow").textContent =
        mode === "reuse" ? "SAVED INCIDENT" : "NEW INCIDENT";
    document.getElementById("scenarioDialogTitle").textContent =
        mode === "reuse" ? "Reuse incident" : "Create an incident";
    scenarioSubmit.textContent = reuse ? "Start tabletop exercise" : "Save incident";
    scenarioSubmit.disabled = reuse;
    saveScenarioEdits.hidden = !reuse;
    saveScenarioEdits.disabled = false;
    document.getElementById("scenarioTemplateTarget").hidden = reuse;
    document.getElementById("scenarioTabletopTarget").hidden = !reuse;
    scenarioHost.replaceChildren();
    scenarioHost.disabled = true;
    scenarioRunStatus.textContent = "";

    scenarioId.value = scenario?.id || "";
    scenarioName.value = scenario?.name || "";
    scenarioDescription.value = scenario?.description || "";
    scenarioVm.value = scenario?.vm || "Student VM 01";
    scenarioDuration.value = scenario?.duration || "60";
    scenarioScript.value = scenario?.script || "";
    generatedScriptField.hidden = !scenario?.script;
    generationStatus.textContent = "";
    generationStatus.className = "generation-status";
    scenarioDialog.showModal();
    if (reuse) loadScenarioHosts();
}

function closeScenarioDialog() {
    scenarioDialogVersion++;
    scenarioDialog.close();
    scenarioForm.reset();
    scenarioScript.value = "";
    generatedScriptField.hidden = true;
    generationStatus.textContent = "";
    generationStatus.className = "generation-status";
}

document.getElementById("newScenarioButton").addEventListener("click", () => openScenario("create"));
document.getElementById("quickStartButton").addEventListener("click", () => openScenario("create"));
document.getElementById("scenariosNewButton").addEventListener("click", () => openScenario("create"));
document.getElementById("closeScenarioDialog").addEventListener("click", closeScenarioDialog);
document.getElementById("cancelScenario").addEventListener("click", closeScenarioDialog);

scenarioDialog.addEventListener("click", (event) => {
    if (event.target === scenarioDialog) closeScenarioDialog();
});

function createLocalIncidentScript(name, description, vm, duration) {
    const text = description.toLowerCase();
    const tasks = [];

    if (/login|account|password|authentication/.test(text)) {
        tasks.push("Review authentication and sign-in logs");
        tasks.push("Identify unusual account or IP activity");
    }
    if (/malware|ransom|virus|suspicious file/.test(text)) {
        tasks.push("Inspect running processes and recently changed files");
        tasks.push("Quarantine the suspicious artifact");
    }
    if (/network|traffic|port|firewall|dns/.test(text)) {
        tasks.push("Inspect network connections and firewall records");
        tasks.push("Trace suspicious traffic to its source");
    }
    if (tasks.length === 0) {
        tasks.push("Inspect relevant system logs");
        tasks.push("Collect evidence and document findings");
    }

    return [
        `incident: "${name}"`,
        `target_vm: "${vm}"`,
        `duration_minutes: ${duration}`,
        "steps:",
        ...tasks.map((task, index) => `  - step_${index + 1}: "${task}"`),
        '  - step_' + (tasks.length + 1) + ': "Submit findings and mitigation actions"',
        "",
        `source_description: |`,
        ...description.split("\n").map((line) => `  ${line}`)
    ].join("\n");
}

async function generateIncidentScript() {
    const name = scenarioName.value.trim();
    const description = scenarioDescription.value.trim();
    const target = activeScenarioMode === "reuse" ?
        (scenarioHost.selectedOptions[0]?.textContent || scenarioVm.value) : scenarioVm.value;
    if (!name || !description) {
        generationStatus.className = "generation-status error";
        generationStatus.textContent = "Enter an incident name and description first.";
        return;
    }

    generateScriptButton.disabled = true;
    generateScriptButton.textContent = "Generating script...";
    generationStatus.className = "generation-status";
    generationStatus.textContent = "Translating the plain-English description...";
    const requestSession = sessionVersion;

    try {
        const response = await fetch("/api/generate-script", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name,
                description,
                vm: target,
                duration: scenarioDuration.value
            })
        });

        if (requestSession !== sessionVersion) return;
        if (response.status === 401) {
            showExpiredSession();
            return;
        }
        if (!response.ok) {
            const result = await response.json();
            if (requestSession !== sessionVersion) return;
            if (response.status !== 503 || result.code === "SESSION_UNAVAILABLE") {
                generationStatus.textContent = result.error;
                return;
            }
            throw new Error("LLM endpoint unavailable");
        }
        const result = await response.json();
        if (requestSession !== sessionVersion) return;
        if (!result.script) throw new Error("No script returned");

        scenarioScript.value = result.script;
        generatedScriptField.hidden = false;
        generationStatus.textContent = "Script generated. Review and edit it below.";
    } catch (error) {
        if (requestSession !== sessionVersion) return;
        scenarioScript.value = createLocalIncidentScript(
            name,
            description,
            target,
            scenarioDuration.value
        );
        generationStatus.textContent =
            "LLM service unavailable; a local starter script was generated.";
        generatedScriptField.hidden = false;
    } finally {
        generateScriptButton.disabled = false;
        generateScriptButton.innerHTML = '<span aria-hidden="true">✦</span> Regenerate script';
    }
}

generateScriptButton.addEventListener("click", generateIncidentScript);

function readScenarioForm() {
    return {
        id: scenarioId.value || `scenario-${Date.now()}`,
        name: scenarioName.value.trim(),
        description: scenarioDescription.value.trim(),
        vm: scenarioVm.value,
        duration: scenarioDuration.value,
        script: scenarioScript.value.trim()
    };
}

function saveScenarioForm(scenario) {
    const index = scenarios.findIndex((item) => item.id === scenario.id);
    if (index < 0) scenarios.unshift(scenario);
    else scenarios[index] = scenario;
    saveScenarios();
    renderSavedScenarios();
    closeScenarioDialog();
    overviewView.hidden = true;
    scenariosView.hidden = false;
    document.querySelectorAll(".nav-item").forEach((item) => {
        item.classList.toggle("active", item.getAttribute("href") === "#incidents");
    });
    document.title = "IncidentLab | Incident Management";
    showToast(`"${scenario.name}" saved to Incident Management`);
}

saveScenarioEdits.addEventListener("click", () => {
    if (scenarioForm.reportValidity()) saveScenarioForm(readScenarioForm());
});

scenarioForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const scenario = readScenarioForm();
    if (!scenario.name || !scenario.description) return;
    if (activeScenarioMode === "create") {
        saveScenarioForm(scenario);
        return;
    }

    const lab = tabletopLab.value;
    const hostId = scenarioHost.value;
    if (!lab || !hostId || scenarioSubmit.disabled) return;
    const version = scenarioDialogVersion;
    const session = sessionVersion;
    const details = { hostId, name: scenario.name, description: scenario.description,
        durationMinutes: Number(scenario.duration) };
    const signature = JSON.stringify([lab, details]);
    if (tabletopRequest?.signature !== signature) {
        tabletopRequest = { signature, requestId: crypto.randomUUID() };
    }
    const request = tabletopRequest;

    scenarioSubmit.disabled = true;
    saveScenarioEdits.disabled = true;
    scenarioHost.disabled = true;
    scenarioRunStatus.textContent = "Starting tabletop exercise...";
    try {
        const result = await vmRequest("/" + lab + "/tabletop-runs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...details, requestId: request.requestId })
        });
        if (!result || session !== sessionVersion) return;
        if (tabletopRequest === request) tabletopRequest = undefined;
        if (tabletopLab.value === lab) {
            refreshTabletopRuns();
            loadRecoveryRuns();
        }
        if (version !== scenarioDialogVersion) return;
        closeScenarioDialog();
        showToast(result.status === "completed" ? "This tabletop exercise was already completed." : "Tabletop exercise started.");
    } catch (error) {
        if (version === scenarioDialogVersion && session === sessionVersion) {
            scenarioRunStatus.textContent = error.message || "Could not start the tabletop exercise.";
        }
    } finally {
        if (version === scenarioDialogVersion && session === sessionVersion) {
            scenarioSubmit.disabled = false;
            saveScenarioEdits.disabled = false;
            scenarioHost.disabled = false;
        }
    }
});

async function loadScenarioHosts() {
    const version = scenarioDialogVersion;
    const session = sessionVersion;
    const lab = tabletopLab.value;
    scenarioHost.replaceChildren();
    scenarioHost.disabled = true;
    scenarioSubmit.disabled = true;
    if (!lab) {
        scenarioRunStatus.textContent = "Choose a lab in Tabletop exercise runs before starting.";
        return;
    }

    scenarioRunStatus.textContent = "Loading registered VMs...";
    try {
        const result = await vmRequest("/" + lab + "/vms");
        if (!result || version !== scenarioDialogVersion || session !== sessionVersion || lab !== tabletopLab.value) return;
        const options = result.vms.map((host) => new Option(host.name || host.address, host.id));
        scenarioHost.replaceChildren(...options);
        scenarioHost.disabled = !options.length;
        scenarioSubmit.disabled = !options.length;
        scenarioRunStatus.textContent = options.length ?
            "Students follow the exercise instructions manually." : "This lab has no active registered VMs.";
    } catch (error) {
        if (version === scenarioDialogVersion && session === sessionVersion) {
            scenarioRunStatus.textContent = error.message || "Could not load registered VMs.";
        }
    }
}

function resetTabletopRuns(labs = []) {
    tabletopListVersion++;
    tabletopLab.replaceChildren(new Option("Select a lab session", ""), ...labs.map((lab) => new Option(lab.name, lab.id)));
    tabletopLab.disabled = !labs.length;
    if (labs.length === 1) tabletopLab.value = labs[0].id;
    tabletopRuns.replaceChildren();
    activeExerciseCount.textContent = "?";
    tabletopStatus.textContent = labs.length ? "Select a lab session to view runs." : "No lab sessions available.";
    if (tabletopLab.value) refreshTabletopRuns();
    loadRecoveryRuns(true);
    if (scenarioDialog.open && activeScenarioMode === "reuse") loadScenarioHosts();
}

async function refreshTabletopRuns() {
    const version = ++tabletopListVersion;
    const lab = tabletopLab.value;
    if (!lab) {
        tabletopRuns.replaceChildren();
        activeExerciseCount.textContent = "?";
        tabletopStatus.textContent = "Select a lab session to view runs.";
        return;
    }
    tabletopStatus.textContent = "Loading tabletop exercises...";
    try {
        const result = await vmRequest("/" + lab + "/tabletop-runs");
        if (!result || version !== tabletopListVersion) return;
        tabletopRuns.replaceChildren(...result.runs.map((run) => createTabletopRow(run, lab)));
        activeExerciseCount.textContent = String(result.runs.filter((run) => run.status === "running").length);
        tabletopStatus.textContent = result.runs.length ? "" : "No tabletop exercises recorded in this lab.";
    } catch (error) {
        if (version === tabletopListVersion) tabletopStatus.textContent = error.message || "Could not load tabletop exercises.";
    }
}

function createTabletopRow(run, lab) {
    const row = document.createElement("li");
    const details = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = run.name;
    const status = document.createElement("span");
    const timing = run.finished ? "Completed " + new Date(run.finished * 1000).toLocaleString() :
        "Started " + new Date(run.started * 1000).toLocaleString();
    status.textContent = run.hostName + ", " + run.durationMinutes + " min planned, " + timing;
    const instructions = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Exercise instructions";
    const description = document.createElement("p");
    description.textContent = run.description;
    instructions.append(summary, description);
    details.append(name, status, instructions);
    row.appendChild(details);
    if (run.status === "running") {
        const complete = document.createElement("button");
        complete.type = "button";
        complete.className = "dialog-cancel";
        complete.textContent = "Mark complete";
        complete.addEventListener("click", async () => {
            const session = sessionVersion;
            complete.disabled = true;
            try {
                const result = await vmRequest("/" + lab + "/tabletop-runs/" + run.id + "/complete", { method: "PATCH" });
                if (result && session === sessionVersion && tabletopLab.value === lab) {
                    refreshTabletopRuns();
                    loadRecoveryRuns();
                }
            } catch (error) {
                if (session === sessionVersion && tabletopLab.value === lab) tabletopStatus.textContent = error.message;
            } finally {
                complete.disabled = false;
            }
        });
        row.appendChild(complete);
    }
    return row;
}

tabletopLab.addEventListener("change", () => {
    tabletopRuns.replaceChildren();
    activeExerciseCount.textContent = "?";
    refreshTabletopRuns();
    loadRecoveryRuns(true);
});

async function loadRecoveryRuns(reset = false) {
    const version = ++recoveryListVersion;
    const lab = tabletopLab.value;
    const previous = reset ? "" : recoveryRun.value;
    if (reset || !lab) {
        recoveryDetailsVersion++;
        recoveryRun.replaceChildren();
        recoveryRun.disabled = true;
        recoveryForm.hidden = true;
    }
    if (!lab) {
        recoveryStatus.textContent = "Select a lab session above to view recovery records.";
        return;
    }
    if (!previous) recoveryStatus.textContent = "Loading incident runs...";
    try {
        const result = await vmRequest("/" + lab + "/recovery-runs");
        if (!result || version !== recoveryListVersion) return;
        const current = reset ? "" : recoveryRun.value;
        const options = result.runs.map((run) => new Option(
            run.name + " (" + run.type + ", " + run.hostName + ")" + (run.hasRecovery ? " - recovery saved" : ""),
            run.id
        ));
        recoveryRun.replaceChildren(new Option("Select an incident run", ""), ...options);
        recoveryRun.disabled = !options.length;
        const selected = result.runs.some((run) => run.id === current) ? current :
            (options.length === 1 ? options[0].value : "");
        recoveryRun.value = selected;
        if (selected && selected !== current) {
            loadRecoveryDetails();
        } else if (!selected) {
            recoveryForm.hidden = true;
            recoveryStatus.textContent = options.length ? "Choose an incident run." : "No incident runs in this lab.";
        }
    } catch (error) {
        if (version === recoveryListVersion) recoveryStatus.textContent = error.message || "Could not load incident runs.";
    }
}

function recoveryUrl() {
    return "/" + tabletopLab.value + "/runs/" + recoveryRun.value + "/recovery";
}

function recoveryLocalTime(seconds) {
    if (seconds === null || seconds === undefined) return "";
    const date = new Date(Number(seconds) * 1000);
    const pad = (part) => String(part).padStart(2, "0");
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
        "T" + pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
}

function enteredRecoveryTime(id) {
    const value = document.getElementById(id).value;
    if (!value) return null;
    const seconds = new Date(value).getTime() / 1000;
    if (!Number.isInteger(seconds) || recoveryLocalTime(seconds) !== (value.length === 16 ? value + ":00" : value)) {
        throw new Error("Enter valid recovery times in your local time zone.");
    }
    return seconds;
}

function renderRecovery(details, saved) {
    const record = details.recovery;
    document.getElementById("recoveryImpact").value = recoveryLocalTime(record?.impactStartedAt);
    document.getElementById("recoveryConfirmed").value = recoveryLocalTime(record?.recoveredAt);
    document.getElementById("recoveryBackup").value = recoveryLocalTime(record?.backupTimestamp);
    document.getElementById("recoveryEstimate").value = record?.backupTimestamp == null ?
        (record?.dataLossMinutes ?? "") : "";
    document.getElementById("recoveryNotes").value = record?.notes ?? "";
    document.getElementById("recoveryDuration").textContent = record?.recoverySeconds == null ?
        "Unknown" : formatVmDuration(record.recoverySeconds);
    document.getElementById("recoveryLoss").textContent = record?.dataLossMinutes == null ?
        "Unknown" : record.dataLossMinutes + " min (" + (record.backupTimestamp === null ? "estimate" : "restored backup") + ")";
    for (const [id, objective] of [["recoveryRto", details.rto], ["recoveryRpo", details.rpo]]) {
        document.getElementById(id).textContent = objective.status +
            (objective.targetMinutes === null ? " (target not configured)" : " (target " + objective.targetMinutes + " min)");
    }
    recoveryFields.disabled = false;
    recoveryForm.hidden = false;
    recoveryStatus.textContent = saved ? "Recovery details saved." : record ? "" : "No recovery details have been recorded for this run.";
}

async function loadRecoveryDetails(saved = false) {
    const version = ++recoveryDetailsVersion;
    if (!recoveryRun.value) {
        recoveryForm.hidden = true;
        recoveryStatus.textContent = "Choose an incident run.";
        return;
    }
    if (!saved) recoveryForm.hidden = true;
    recoveryStatus.textContent = "Loading recovery details...";
    try {
        const details = await vmRequest(recoveryUrl());
        if (details && version === recoveryDetailsVersion) renderRecovery(details, saved);
    } catch (error) {
        if (version === recoveryDetailsVersion) {
            if (saved) recoveryFields.disabled = false;
            recoveryStatus.textContent = saved ? "Recovery details saved. Reselect this run to reload the assessment." :
                error.message || "Could not load recovery details.";
        }
    }
}

recoveryRun.addEventListener("change", () => loadRecoveryDetails());
recoveryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (recoveryFields.disabled || !recoveryRun.value) return;
    const version = recoveryDetailsVersion;
    recoveryFields.disabled = true;
    recoveryStatus.textContent = "Saving recovery details...";
    try {
        const estimate = document.getElementById("recoveryEstimate").value;
        const evidence = {
            impactStartedAt: enteredRecoveryTime("recoveryImpact"),
            recoveredAt: enteredRecoveryTime("recoveryConfirmed"),
            backupTimestamp: enteredRecoveryTime("recoveryBackup"),
            estimatedLossMinutes: estimate === "" ? null : Number(estimate),
            notes: document.getElementById("recoveryNotes").value
        };
        const result = await vmRequest(recoveryUrl(), {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(evidence)
        });
        if (!result || version !== recoveryDetailsVersion) return;
        await loadRecoveryDetails(true);
        loadRecoveryRuns();
    } catch (error) {
        if (version === recoveryDetailsVersion) recoveryStatus.textContent = error.message || "Could not save recovery details.";
    } finally {
        if (version === recoveryDetailsVersion) recoveryFields.disabled = false;
    }
});

document.querySelectorAll(".nav-item").forEach((navItem) => {
    navItem.addEventListener("click", (event) => {
        event.preventDefault();
        document.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("active"));
        navItem.classList.add("active");

        const target = navItem.getAttribute("href");
        overviewView.hidden = target !== "#overview";
        scenariosView.hidden = target !== "#incidents";
        document.title = target === "#incidents"
            ? "IncidentLab | Incident Management"
            : "IncidentLab | Overview";

        if (target === "#incidents") {
            document.getElementById("incidents")?.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (target === "#overview") {
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    });
});


const vmForm = document.getElementById("vmRegistrationForm");
const vmList = document.querySelector(".vm-list");
const browserVmList = document.getElementById("browserVmList");
const browserVmSection = document.getElementById("browserVmSection");
const vmCount = document.querySelector(".summary-card strong").firstChild;
const vmLab = document.getElementById("vmLab");
const vmName = document.getElementById("vmName");
const vmAddress = document.getElementById("vmAddress");
const vmSave = document.getElementById("vmSave");
const vmRemove = document.getElementById("vmRemove");
const vmCancel = document.getElementById("vmCancel");
const vmRegistrationStatus = document.getElementById("vmRegistrationStatus");
const vmHistory = document.getElementById("vmHistory");
const vmHistoryToggle = document.getElementById("vmHistoryToggle");
const vmHistoryHost = document.getElementById("vmHistoryHost");
const vmHistoryStatus = document.getElementById("vmHistoryStatus");
const vmHistoryDetails = document.getElementById("vmHistoryDetails");
const vmHistoryChecks = document.getElementById("vmHistoryChecks");
const vmOutages = document.getElementById("vmOutages");
const vmApiBase = "http://127.0.0.1:3000/api/vm-labs";
const vmStorageKey = "incidentlabVMs";
const legacyVMStorageKey = "incidentlabVMRows";
const demoVMRows = Array.from(vmList.querySelectorAll(".vm-row"));
let browserVMs = [];
let labVMs = [];
let editingVmId = null;
let vmBusy = false;
let vmReadVersion = 0;
let monitoringVersion = 0;
let historyVersion = 0;

function vmAddressKey(address) {
    // DNS names are case-insensitive and may end with a dot.
    return address.trim().toLowerCase().replace(/\.$/, "");
}

function isValidVMAddress(address) {
    if (!/^[a-zA-Z0-9.-]+$/.test(address)) {
        return false;
    }

    if (/^[0-9.]+$/.test(address)) {
        // A numeric address must be four decimal numbers from 0 to 255.
        const parts = address.split(".");
        return parts.length === 4 && parts.every((part) =>
            /^(0|[1-9][0-9]{0,2})$/.test(part) && Number(part) <= 255
        );
    }

    const hostname = vmAddressKey(address);
    const labels = hostname.split(".");
    const lastLabel = labels[labels.length - 1];
    // Each DNS label uses letters, digits or hyphens and must start and end with a letter or digit.
    const validLabel = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
    return hostname.length <= 253 && !/^[0-9]+$/.test(lastLabel) &&
        labels.every((label) => validLabel.test(label));
}

function loadBrowserVMs() {
    const savedVMs = localStorage.getItem(vmStorageKey);
    if (savedVMs !== null) {
        const vms = JSON.parse(savedVMs);
        if (!Array.isArray(vms) || vms.some((vm) =>
            !vm || typeof vm.id !== "string" || !vm.id ||
            typeof vm.name !== "string" || typeof vm.address !== "string" ||
            typeof vm.os !== "string"
        ) || new Set(vms.map((vm) => vm.id)).size !== vms.length) {
            throw new Error("Invalid saved VM records.");
        }
        return vms;
    }

    const legacyRows = localStorage.getItem(legacyVMStorageKey);
    if (!legacyRows) {
        return [];
    }

    // Read data from the old rows without adding any of their HTML to the page.
    const template = document.createElement("template");
    template.innerHTML = legacyRows;
    const rows = Array.from(template.content.children);
    if (rows.length === 0) {
        throw new Error("No VM rows found in legacy storage.");
    }

    return rows.map((row, index) => {
        const name = row.querySelector(".vm-name strong")?.textContent;
        const details = row.querySelector(".vm-name small")?.textContent;
        const separator = details?.indexOf(" | ") ?? -1;
        if (!row.classList.contains("vm-row") || !name || separator < 1 ||
            separator + 3 === details.length) {
            throw new Error("Could not read a legacy VM row.");
        }

        return {
            id: String(index),
            name,
            address: details.slice(0, separator),
            os: details.slice(separator + 3)
        };
    });
}

function createVMRow(vm, actionLabel, action, browserCopy = false) {
    const row = document.createElement("div");
    row.className = "vm-row";
    row.dataset.vmId = vm.id;

    const details = document.createElement("div");
    details.className = "vm-name";
    const icon = document.createElement("span");
    icon.className = "vm-icon";
    icon.textContent = "VM";

    const nameText = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = vm.name || vm.address;
    const address = document.createElement("small");
    address.textContent = vm.os ? vm.address + " | " + vm.os : vm.address;
    const monitoringInfo = document.createElement("small");
    monitoringInfo.className = "vm-monitoring-info";
    nameText.append(name, address, monitoringInfo);
    details.append(icon, nameText);

    const status = document.createElement("div");
    status.className = "vm-state";
    status.textContent = "Not checked";
    const lastCheck = document.createElement("span");
    lastCheck.className = "vm-time";
    lastCheck.textContent = "Pending";

    const actionButton = document.createElement("button");
    actionButton.type = "button";
    actionButton.className = "vm-row-action";
    actionButton.textContent = actionLabel;
    actionButton.setAttribute("aria-label", actionLabel + " " + (vm.name || vm.address));
    actionButton.addEventListener("click", action);
    row.append(details, status, lastCheck, actionButton);

    if (browserCopy && vmAddressKey(vm.address) === "48.193.41.252") {
        row.dataset.monitoredVm = "true";
        status.textContent = "Checking...";
        lastCheck.textContent = "Connecting to VM";
    }

    return row;
}

function selectVmForForm(vm, edit) {
    if (vmBusy) return;
    if (!vmLab.value) {
        vmRegistrationStatus.textContent = "Select a lab session first.";
        vmLab.focus();
        return;
    }
    editingVmId = edit ? vm.id : null;
    vmName.value = vm.name || vm.address;
    vmAddress.value = vm.address.trim();
    vmSave.textContent = edit ? "Save changes" : "Register VM";
    vmCancel.hidden = false;
    vmRemove.hidden = !edit;
    vmRegistrationStatus.textContent = edit ? "" : "Review the VM details, then select Register VM to copy it into this lab.";
    vmName.focus();
}

function renderVmLists() {
    const registeredAddresses = new Set(labVMs.map((vm) => vmAddressKey(vm.address)));
    for (const row of demoVMRows) {
        row.hidden = registeredAddresses.has(vmAddressKey(row.querySelector(".vm-name small").textContent));
    }
    const registeredRows = labVMs.map((vm) => createVMRow(vm, "Edit", () => selectVmForForm(vm, true)));
    vmList.replaceChildren(...demoVMRows, ...registeredRows);

    const browserCopies = browserVMs.filter((vm) => !registeredAddresses.has(vmAddressKey(vm.address)));
    browserVmList.replaceChildren(...browserCopies.map((vm) => createVMRow(vm, "Import", () => selectVmForForm(vm, false), true)));
    browserVmSection.hidden = browserCopies.length === 0;
    vmCount.textContent = (demoVMRows.filter((row) => !row.hidden).length + labVMs.length) + " ";
    refreshVMStatus();
}

function clearVmForm() {
    editingVmId = null;
    vmName.value = "";
    vmAddress.value = "";
    vmSave.textContent = "Register VM";
    vmCancel.hidden = true;
    vmRemove.hidden = true;
}

function updateVmControls() {
    vmLab.disabled = vmBusy || vmLab.options.length <= 1;
    vmSave.disabled = vmBusy || !vmLab.value;
    vmRemove.disabled = vmBusy;
    vmCancel.disabled = vmBusy;
    vmName.disabled = vmBusy;
    vmAddress.disabled = vmBusy;
}

function resetVmRegistration() {
    vmReadVersion++;
    vmBusy = false;
    vmLab.replaceChildren(new Option("Select a lab session", ""));
    clearVmForm();
    labVMs = [];
    vmRegistrationStatus.textContent = "";
    vmHistory.hidden = true;
    vmHistoryToggle.setAttribute("aria-expanded", "false");
    resetVmHistory();
    resetTabletopRuns();
    updateVmControls();
    renderVmLists();
}

async function vmRequest(path, options = {}) {
    const currentSession = sessionVersion;
    const response = await fetch(vmApiBase + path, { ...options, credentials: "include" });
    if (currentSession !== sessionVersion) return;
    if (response.status === 401) {
        showExpiredSession();
        return;
    }
    if (response.status === 204) return {};
    if (!response.ok && !response.headers.get("content-type")?.includes("application/json")) {
        if (response.status === 404 && path.endsWith("/monitoring")) {
            throw new Error("Monitoring routes are missing on port 3000. Restart the IncidentLab backend, then sign in again.");
        }
        throw new Error("VM request failed (HTTP " + response.status + ").");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "VM registration request failed.");
    return result;
}

async function loadVmLabs() {
    const currentSession = sessionVersion;
    resetVmRegistration();
    vmRegistrationStatus.textContent = "Loading lab sessions...";
    try {
        const result = await vmRequest("");
        if (!result || currentSession !== sessionVersion) return;
        resetTabletopRuns(result.labs);
        for (const lab of result.labs) vmLab.add(new Option(lab.name, lab.id));
        if (result.labs.length === 1) vmLab.value = result.labs[0].id;
        updateVmControls();
        vmRegistrationStatus.textContent = result.labs.length ?
            "Select a lab session to view or register VMs." : "No lab sessions are assigned to this account.";
        if (vmLab.value) await loadLabVMs();
    } catch (error) {
        if (currentSession === sessionVersion) vmRegistrationStatus.textContent = error.message;
    }
}

async function loadLabVMs(successMessage = "") {
    const request = ++vmReadVersion;
    const labId = vmLab.value;
    if (!labId) return;
    vmRegistrationStatus.textContent = "Loading lab VMs...";
    try {
        const result = await vmRequest("/" + labId + "/vms");
        if (!result || request !== vmReadVersion) return;
        labVMs = result.vms;
        renderVmLists();
        refreshLabMonitoring();
        vmRegistrationStatus.textContent = successMessage ||
            (labVMs.length ? "" : "This lab has no registered VMs.");
    } catch (error) {
        if (request === vmReadVersion) {
            vmRegistrationStatus.textContent = successMessage ?
                successMessage + " Reload the page to refresh the VM list." : error.message;
        }
    }
}

vmLab.addEventListener("change", () => {
    clearVmForm();
    labVMs = [];
    vmRegistrationStatus.textContent = "";
    updateVmControls();
    resetVmHistory();
    renderVmLists();
    loadLabVMs();
});

async function saveVm(method, body) {
    if (vmBusy || !vmLab.value) return;
    const currentSession = sessionVersion;
    const path = "/" + vmLab.value + "/vms" + (editingVmId ? "/" + editingVmId : "");
    const options = body ? {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    } : { method };
    vmBusy = true;
    updateVmControls();
    vmRegistrationStatus.textContent = method === "DELETE" ? "Removing VM..." : "Saving VM...";
    try {
        const result = await vmRequest(path, options);
        if (!result || currentSession !== sessionVersion) return;
        clearVmForm();
        const message = method === "DELETE" ? "VM removed." : "VM saved.";
        await loadLabVMs(message);
    } catch (error) {
        if (currentSession === sessionVersion) vmRegistrationStatus.textContent = error.message;
    } finally {
        if (currentSession === sessionVersion) {
            vmBusy = false;
            updateVmControls();
        }
    }
}

vmForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!isValidVMAddress(vmAddress.value.trim())) {
        vmRegistrationStatus.textContent = "Enter a valid IPv4 address or hostname.";
        vmAddress.focus();
        return;
    }
    saveVm(editingVmId ? "PATCH" : "POST", { name: vmName.value.trim(), address: vmAddress.value.trim() });
});
vmCancel.addEventListener("click", () => {
    clearVmForm();
    vmRegistrationStatus.textContent = "";
});
vmRemove.addEventListener("click", () => {
    if (editingVmId && confirm("Remove this VM from the lab? Its history will be kept.")) saveVm("DELETE");
});

try {
    browserVMs = loadBrowserVMs();
} catch (error) {
    console.error("Could not read VMs saved in this browser.", error);
    alert("Could not read your browser-saved VMs. The saved data is still in this browser.");
}
renderSavedScenarios();

function resetVmHistory() {
    monitoringVersion++;
    historyVersion++;
    vmHistoryHost.replaceChildren();
    vmHistoryHost.disabled = true;
    vmHistoryDetails.hidden = true;
    vmHistoryStatus.textContent = vmLab.value ? "Loading monitoring history..." : "Select a lab session to view monitoring history.";
}

function formatVmDuration(seconds) {
    if (seconds === null) return "—";
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds % 3600 / 60);
    return hours ? hours + " h " + minutes + " min" :
        (minutes ? minutes + " min " : "") + seconds % 60 + " s";
}

function vmCheckLabel(check) {
    if (check.state === "reachable") return "SSH reachable";
    if (check.state === "unreachable") return "SSH unreachable";
    const reasons = {
        configuration: "SSH configuration required",
        identity_unavailable: "SSH identity unavailable",
        host_key: "Host-key verification failed",
        authentication: "SSH sign-in failed",
        probe_failed: "Check inconclusive"
    };
    return reasons[check.reason] || "Unknown";
}

function updateVmMonitoringRows(hosts) {
    const byId = new Map(hosts.map((host) => [host.id, host]));
    for (const row of vmList.querySelectorAll(".vm-row[data-vm-id]")) {
        const host = byId.get(row.dataset.vmId);
        const status = row.querySelector(".vm-state");
        const time = row.querySelector(".vm-time");
        const info = row.querySelector(".vm-monitoring-info");
        status.textContent = !host?.latest ? "Not checked" : host.stale ? "No recent check" : vmCheckLabel(host.latest);
        time.textContent = host?.latest ? new Date(host.latest.checked * 1000).toLocaleTimeString() : "—";
        info.textContent = host?.latest &&
            vmAddressKey(host.address) === host.latest.address && host.latest.uptimeSeconds !== null ?
            "Boot uptime at last check: " + formatVmDuration(host.latest.uptimeSeconds) : "";
    }
}

async function refreshLabMonitoring() {
    if (dashboardView.hidden || !vmLab.value) return;
    const version = ++monitoringVersion;
    try {
        const result = await vmRequest("/" + vmLab.value + "/monitoring");
        if (!result || version !== monitoringVersion) return;
        updateVmMonitoringRows(result.hosts);
        const selected = vmHistoryHost.value;
        vmHistoryHost.replaceChildren(...result.hosts.map((host) =>
            new Option((host.name || host.address) + (host.active ? "" : " (inactive)"), host.id)));
        if (result.hosts.some((host) => host.id === selected)) vmHistoryHost.value = selected;
        vmHistoryHost.disabled = result.hosts.length === 0;
        if (!vmHistory.hidden) loadVmHistory();
    } catch (error) {
        if (version === monitoringVersion && !vmHistory.hidden) {
            vmHistoryStatus.textContent = error.message || "Could not refresh monitoring history.";
        }
    }
}

function renderVmHistory(history) {
    const percent = history.availability === null ? "Insufficient data" :
        (history.availability * 100).toFixed(1) + "%";
    document.getElementById("vmAvailability").textContent = percent;
    document.getElementById("vmDowntime").textContent = formatVmDuration(history.downtimeSeconds);
    document.getElementById("vmUnknownTime").textContent = formatVmDuration(history.unknownSeconds);
    const asTime = (seconds) => new Date(seconds * 1000).toLocaleString();
    const outages = history.outages.map((outage) => {
        const item = document.createElement("li");
        item.textContent = asTime(outage.start) + " – " + asTime(outage.end) +
            " (" + formatVmDuration(outage.end - outage.start) + ")";
        return item;
    });
    if (!outages.length) {
        const item = document.createElement("li");
        item.textContent = "No sustained SSH outages observed.";
        outages.push(item);
    }
    vmOutages.replaceChildren(...outages);
    vmHistoryChecks.replaceChildren(...history.checks.map((check) => {
        const row = document.createElement("tr");
        for (const value of [asTime(check.checked), check.address, vmCheckLabel(check), formatVmDuration(check.uptimeSeconds)]) {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.appendChild(cell);
        }
        return row;
    }));
    vmHistoryDetails.hidden = false;
    vmHistoryStatus.textContent = history.checks.length ? "" : "No SSH checks recorded in the last 24 hours.";
}

async function loadVmHistory() {
    const version = ++historyVersion;
    if (!vmHistoryHost.value) {
        vmHistoryDetails.hidden = true;
        vmHistoryStatus.textContent = vmLab.value ? "No VMs in this lab." : "Select a lab session to view monitoring history.";
        return;
    }
    try {
        const result = await vmRequest("/" + vmLab.value + "/vms/" + vmHistoryHost.value + "/monitoring");
        if (result && version === historyVersion) renderVmHistory(result);
    } catch (error) {
        if (version === historyVersion) {
            vmHistoryStatus.textContent = error.message || "Could not load VM monitoring history.";
        }
    }
}

vmHistoryToggle.addEventListener("click", () => {
    vmHistory.hidden = !vmHistory.hidden;
    vmHistoryToggle.setAttribute("aria-expanded", String(!vmHistory.hidden));
    if (!vmHistory.hidden) {
        if (vmLab.value) refreshLabMonitoring();
        else loadVmHistory();
    } else {
        historyVersion++;
    }
});
vmHistoryHost.addEventListener("change", () => {
    vmHistoryDetails.hidden = true;
    vmHistoryStatus.textContent = "Loading monitoring history...";
    loadVmHistory();
});

async function refreshVMStatus() {
    if (dashboardView.hidden) return;

    const azureRow = browserVmList.querySelector(".vm-row[data-monitored-vm]");
    if (!azureRow) return;

    const status = azureRow.querySelector(".vm-state");
    const lastCheck = azureRow.querySelector(".vm-time");
    const monitoringInfo = azureRow.querySelector(".vm-monitoring-info");
    const requestSession = sessionVersion;
    const isCurrentCheck = () => requestSession === sessionVersion && azureRow.isConnected;

    try {
        const response = await fetch("/api/vm-status");
        if (requestSession !== sessionVersion) return;
        if (response.status === 401) {
            showExpiredSession();
            return;
        }

        const result = await response.json();
        if (!isCurrentCheck()) return;
        if (result.code === "SESSION_UNAVAILABLE") {
            lastCheck.textContent = "Login service unavailable";
            return;
        }
        if (!response.ok) throw new Error("VM check failed");

        const uptime = result.information.split("\n")[1] || "Unknown";
        status.textContent = "Online";
        lastCheck.textContent = "Checked just now";
        monitoringInfo.textContent = "Boot uptime: " + uptime + " | Downtime history: Not tracked";
    } catch (error) {
        if (!isCurrentCheck()) return;

        console.error("Automatic VM check failed:", error);
        status.textContent = "Unavailable";
        lastCheck.textContent = "Check failed";
        monitoringInfo.textContent = "Boot uptime: Unavailable | Downtime history: Not tracked";
    }
}

setInterval(refreshVMStatus, 30000);
setInterval(refreshLabMonitoring, 30000);

const startupSession = sessionVersion;
fetch("http://127.0.0.1:3000/api/session", {
    credentials: "include"
})
.then(response => response.json())
.then(data => {
    if (startupSession !== sessionVersion) return;
    if (data.authenticated) {
        showDashboard(data.email);
    } else {
        showLogin();
    }
})
.catch(error => {
    if (startupSession !== sessionVersion) return;
    console.error("Session check failed:", error);
    showLogin();
});

