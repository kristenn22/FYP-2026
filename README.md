# IncidentLab

## Run locally

Start the faculty authentication server in one PowerShell terminal:

```powershell
npm start
```

Start the dashboard in another terminal:

```powershell
node server.js
```

Open http://127.0.0.1:4173.

## Optional LLM integration

Set an OpenAI-compatible API key in the server environment before starting:

```powershell
$env:OPENAI_API_KEY="your-api-key"
$env:OPENAI_MODEL="gpt-4o-mini"
node server.js
```

For another OpenAI-compatible provider, also set:

```powershell
$env:OPENAI_BASE_URL="https://your-provider.example/v1"
```

The API key remains on the server. If no LLM service is configured or available, the page generates a safe local starter script instead.

## Background VM monitoring

Set `$env:ENABLE_VM_MONITORING="true"` in the **authentication backend** terminal before running `npm start`. The worker checks active registered VMs on startup and every minute, even when nobody is signed in. Start one backend worker for this database. Each VM needs an approved per-lab mapping, a local identity file, and a trusted SSH host key. Configuration and authentication problems appear as unknown time.

Select a lab and open **View monitoring history** under VM environments. The report shows the last 24 hours, including history for inactive hosts. Availability measures SSH reachability during observed time. It counts adjacent checks with the same outcome in one uninterrupted worker run, up to 90 seconds apart. Missing checks, restarts, inconclusive checks, and changes in outcome count as unknown time. SSH unreachability can also mean a network or SSH service outage.

The worker adds records to MySQL and appends compatible entries to `monitoring_logs/vm-status.jsonl`. In Harini's schema, these rows use `ping_ok` as an SSH reachability flag, `http_ok = 0` and `http_status = NULL` because HTTP is untested, and a prefixed JSON payload in `error` for the SSH result, uptime, and sample metadata. History queries use the prefix to distinguish SSH samples from other checks.

The original Azure-only monitor remains available for browser-saved VMs. To run its legacy background timer as well, set the same variable in the dashboard terminal before `node server.js`. Run `node backend/monitoring-report.js` to regenerate the existing CSV summary with separate rows for the legacy monitor and registered hosts.

## VM registration

Sign in and select one of your existing lab sessions under VM Registration. The dashboard uses the lab's MySQL host records. Edit a VM from the VM environments list, or select **Remove VM** in the edit form to deactivate it and retain its history.

MySQL requires an SSH key reference for every host. Before registration or an address change, configure `VM_SSH_KEY_REFS` in the authentication backend's environment. It maps lab session IDs to lowercase VM addresses and their approved SSH key references.

```powershell
$env:VM_SSH_KEY_REFS='{"12":{"student-vm.example.test":"approved-reference"}}'
npm start
```

Use a reference supplied by the lab administrator. Never put private key content in this setting. The login account must already own a lab session. VM names use the existing host group label.

If a VM uses a different SSH login from the database default, use an object with `reference` and `sshUser` for its address. Registration saves these settings without connecting to the VM.

**Import** opens a browser-saved record in the registration form for review. Saving copies the name and address into the selected lab. The original browser record, including its operating-system field, is kept. The host table has no operating-system field.

## Tabletop incident exercises

Open Incident Management, select a lab under **Tabletop exercise runs**, and choose **Reuse incident** on a saved scenario. Select an active registered VM and start the exercise. The backend records the scenario instructions, planned duration, target and start time in MySQL. Participants follow the instructions manually. Use **Mark complete** to record the finish time.

The run list survives a reload and is scoped to the lab owner. A target that was deactivated after the exercise began can still be viewed and marked complete. Scenario templates and script edits remain in the browser.

## Recovery tracking

Select a lab in Incident Management and choose an incident run under **Recovery tracking**. Enter the observed impact start and, when known, the recovery confirmation time. Saving again updates the same recovery record. This works for historical runs whose VM is now inactive.

- **RTO** compares the saved recovery duration against the optional `RECOVERY_RTO_MINUTES` value in the backend environment. Set it to the agreed whole-minute objective before starting `npm start`. The schema has no lab-specific RTO field. An unset or invalid target leaves the RTO assessment unknown.
- **RPO** compares the saved loss against the lab's `acceptable_data_loss_minutes`. Supply either a whole-minute estimate or the timestamp of the backup actually restored. A restored backup gives the gap from its timestamp to impact start, rounded up to whole minutes. A backup merely taken or available does not establish a recovery point.

Missing evidence leaves the affected assessment unknown. The dashboard reads both targets when it displays the assessment. MySQL also saves whether the loss met the lab tolerance at the time of the last edit. Recovery tracking records faculty observations and uses no SSH connection.
