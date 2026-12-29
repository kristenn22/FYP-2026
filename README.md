# IncidentLab

## Run

Start the API backend in one terminal:

```powershell
npm start
```

Serve the front end separately, either with the VS Code Live Server extension or in a second terminal:

```powershell
node server.js
```

When using `node server.js`, open http://127.0.0.1:4173. The backend API runs at http://localhost:3000.

## Database configuration

The backend reads its MySQL connection settings from `backend\.env`. If the file does not exist, create it from the example, then verify the host and replace the password placeholder. If it already exists, edit it without overwriting other local settings:

```powershell
if (-not (Test-Path backend\.env)) { Copy-Item backend\.env.example backend\.env }
```

Restart `npm start` after saving the file. Azure MySQL connections use TLS. Do not commit `backend\.env`; it is ignored by Git. VM ping monitoring works independently of the database, but database-backed analytics and incident records require a valid MySQL login.

## VM monitoring

The overview checks the configured VM addresses (`202.166.47.249` and `70.153.146.236`) with ICMP ping on page load and every 30 seconds; use **Refresh status** to check immediately. Status is reported as **Running** or **Unavailable** based on ping response. A firewall may block ping even when a VM is otherwise reachable. Other registered VMs are not included in the ping allowlist. Clicking an address opens its monitoring details, with a separate link to the VM address. The selected exercise duration is recorded after an incident is launched; this does not start or stop an Azure VM.

## Optional LLM integration

Set an OpenAI-compatible API key in the server environment before starting:

```powershell
$env:OPENAI_API_KEY="your-api-key"
$env:OPENAI_MODEL="gpt-4o-mini"
npm start
```

For another OpenAI-compatible provider, also set:

```powershell
$env:OPENAI_BASE_URL="https://your-provider.example/v1"
```

The API key remains on the server. If no LLM service is configured or available, the page generates a safe local starter script instead.