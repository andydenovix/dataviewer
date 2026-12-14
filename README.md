# DeNovix Data Vault

A cloud-based laboratory data management platform built for DeNovix instruments. Data Vault centralises spectrophotometry, fluorometry, and cell-counting results in one place, applies automated QC logic, and provides analytical tools that would otherwise require a dedicated LIMS or hours of manual Excel work.

---

## Features

### 1. Data Upload & Parsing
Drag-and-drop upload of CSV or text files exported directly from DeNovix DS-11, QFX, and CellDrop instruments. The parser automatically detects sample names, measurement types, concentrations, 260/280 and 260/230 ratios, and spectral data. Multiple files can be uploaded in a single batch.

**Real-world relevance:** Eliminates manual data transcription, a common source of error in labs running 20–100 samples per day. Results are in the cloud within seconds of measurement.

---

### 2. Automated QC Evaluation
Every sample is evaluated against a QC profile the moment it is uploaded. Five built-in presets cover the most common applications:

| Preset | 260/280 | 260/230 | Min Conc |
|---|---|---|---|
| dsDNA | 1.80 – 2.00 | 2.00 – 2.30 | 10 ng/µL |
| RNA | 2.00 – 2.20 | 2.00 – 2.30 | 50 ng/µL |
| Protein | — | — | 0.1 µg/mL |
| Cell Counting | — | — | viability ≥ 80 %, count ≥ 500 K |
| General | 1.70 – 2.10 | 1.80 – 2.30 | 1 ng/µL |

Samples are tagged **PASS / WARN / FAIL** in the table with violation details. Personal and lab-wide profiles can be customised.

**Real-world relevance:** Immediately flags samples that will underperform in downstream assays such as NGS library prep, qPCR, or transfection, before reagents and time are wasted.

---

### 3. Protocol Templates
Named protocols (e.g. *gDNA Extraction — DNeasy Kit*) bundle a QC preset, expected application, required metadata fields, kit name, and operator notes. When a file is uploaded under a protocol, the correct QC thresholds are applied automatically and the protocol name is stored with every sample for traceability.

**Real-world relevance:** Enforces SOPs at the point of data entry. New operators cannot accidentally apply the wrong QC criteria. Satisfies GLP documentation requirements for kit lot traceability.

---

### 4. SmartQC (Spectrophotometry vs. Fluorometry Pairing)
Matches UV-Vis spectrophotometry results against fluorometry results (e.g. Qubit or QFX) for the same sample. The method delta is computed as:

```
delta % = |conc_spectro − conc_fluor| / mean × 100
```

Pairs that exceed the configured threshold (default 20 %) are flagged as a fail. The QC view shows both measurements side by side with a verdict.

**Real-world relevance:** Spectrophotometry measures all UV-absorbing material including contaminants. Fluorometry is nucleic-acid-specific. A large delta reveals that a sample is impure even when the 260/280 ratio appears acceptable — a critical check before expensive downstream workflows.

---

### 5. Spectral Fingerprinting & Anomaly Detection
Stores reference spectra for each application and computes cosine similarity between new samples and the reference library. Six rule-based anomaly checks run automatically on every spectro sample:

| Rule | Threshold | Likely cause |
|---|---|---|
| Particulates / aggregation | A₃₂₀ > 5 % of A₂₆₀ | Insoluble debris — centrifuge and re-measure |
| Guanidinium / EDTA carryover | A₂₃₀ / A₂₆₀ > 1.4 | Incomplete column wash — repeat wash steps |
| Phenol contamination | A₂₇₀ / A₂₆₀ > 0.72 | TRIzol residue — ethanol precipitate |
| Residual ethanol / IPA | A₂₃₀ / A₂₆₀ > 1.9 | Incomplete drying — air-dry pellet longer |
| Protein co-purification | A₂₈₀ / A₂₆₀ > 0.56 | Protein contamination — add proteinase K step |
| Aromatic shoulder | 0.88 < A₂₅₀ / A₂₆₀ < 0.99 | Phenolic / aromatic contaminant |

Samples with a cosine similarity below 0.97 against reference spectra fail the fingerprint check regardless of whether their ratios pass — catching contaminants that do not shift the classic ratios.

**Real-world relevance:** Ratio-based QC misses many real contamination scenarios. Spectral fingerprinting replicates the expert eye of an experienced analyst who can recognise an unusual spectral shape at a glance.

---

### 6. Trend & Drift Analytics
Time-series charts of concentration, 260/280, 260/230, viability, and total cell count, grouped by application. A linear regression trend line and a drift summary card highlight when a metric is drifting more than 2 % per month.

**Real-world relevance:** Detects reagent lot changes, instrument calibration drift, or seasonal temperature effects weeks before results fall out of specification.

---

### 7. Levey-Jennings Run Control Charts
Plots QC control samples over time with ±1 SD, ±2 SD, and ±3 SD bands. Six Westgard multi-rule violations are detected automatically:

| Rule | Trigger | Action |
|---|---|---|
| 1-2s | One point > ±2 SD | Warning — investigate |
| 1-3s | One point > ±3 SD | Reject run |
| 2-2s | Two consecutive > ±2 SD same side | Reject run |
| R-4s | Range within run > 4 SD | Reject run |
| 4-1s | Four consecutive > ±1 SD same side | Warning |
| 10x | Ten consecutive on same side of mean | Warning — systematic bias |

**Real-world relevance:** Standard in clinical and regulated research labs (CLIA, CAP, ISO 15189). Replaces manual Levey-Jennings spreadsheets that are error-prone and version-controlled informally.

---

### 8. Batch QC Summary Report (PDF)
Generates a printable one-page batch report with run date, operator, instrument, pass/fail summary, per-sample results table, and a signature block. Supports custom date-range filtering (quick presets or specific From/To dates). An AI-generated 2–3 sentence QC narrative is optionally inserted using Claude Haiku.

**Real-world relevance:** Many labs still produce batch QC reports manually in Word or Excel. This replaces that process with a print-to-PDF workflow taking under 30 seconds.

---

### 9. Dilution Plate Planner
Takes a list of samples with their current concentrations and computes per-well dilution volumes to reach a target concentration and total volume. Supports 96-, 48-, and 24-well formats. Results export as a CSV compatible with liquid-handling robots (Hamilton, Tecan, etc.).

**Real-world relevance:** Dilution calculation errors are one of the most common causes of NGS library failure. Automating the calculation and exporting directly to a liquid handler eliminates both manual error and time.

---

### 10. Replicate Management
Groups replicate samples, computes mean, SD, and CV% across replicates, and surfaces any outlier replicates that exceed the CV threshold.

---

### 11. Lab Groups & Collaboration
Users can create named lab groups, invite colleagues by join code, and share sample batches with the group. Shared samples are visible to all group members in a separate view. Notifications are sent when samples are shared.

---

### 12. QR Code Report
Generates a QR code linking to a mobile-friendly summary report for any sample or batch. Useful for attaching a scan-able label to a tube or sample box that retrieves the full analytical record.

---

### 13. REST API Endpoint for Direct Instrument Integration

Instruments, middleware scripts and sync jobs can send results straight into Data Vault, with no manual upload:

```
POST /api/ingest
Authorization: Bearer dvk_…
```

**API keys** are created in the app (key icon in the dashboard toolbar → *Instrument API keys*). Each key belongs to the user who created it and can optionally:
- share every sample it imports with one of that user's labs, and
- apply one of that user's protocols (QC preset, application, protocol name).

The key decides the owner, lab and protocol; the request body cannot override them. Lab membership and protocol ownership are re-checked on every request. Only a SHA-256 hash of the key is stored (`ingestKeys/{hash}`), so the plaintext is shown once at creation. Revoking a key deletes it and takes effect immediately. Each key also records the creator's time zone, which is used to read instrument timestamps that carry no zone.

**Send instrument export files** (same parser as the upload screen; `.csv`, `.txt`, `.tsv`, `.xlsx`, `.xls`; up to 10 files per request):

```bash
curl -X POST https://<your-site>/api/ingest \
  -H "Authorization: Bearer dvk_…" \
  -F "file=@DS-11_export.csv"
```

**Or send structured JSON** (up to 480 samples per request):

```json
{
  "samples": [
    {
      "sampleName": "Sample_001",
      "sampleType": "spectro",
      "application": "dsDNA",
      "concentration": 142.5,
      "unit": "ng/µL",
      "ratios": { "260/280": 1.88, "260/230": 2.14 },
      "measuredAt": "2025-06-19T14:32:00Z",
      "data": { "wavelengths": [230, 260, 280], "absorbance": [0.81, 2.85, 1.52] },
      "metadata": { "operator": "AJ", "instrument": "DS-11 #4" }
    }
  ]
}
```

Only `sampleName` is required. `sampleType` is inferred if omitted. Cell counts use `"cellCountData": { "totalCells", "liveCells", "deadCells", "viability" }`. `metadata` values must be strings, numbers, booleans or null. Full rules: `src/lib/ingestJson.ts`.

**Response.** One result per file (or one for the JSON body):

```json
{ "imported": 2, "results": [ { "source": "DS-11_export.csv", "status": "imported", "sampleIds": ["…", "…"], "skippedRows": 1 } ] }
```

| HTTP | Meaning |
|---|---|
| 201 | At least one file or body imported |
| 200 | Nothing new: everything was already imported (`status: "duplicate"`, with the original `sampleIds`) |
| 422 | Nothing importable (`status: "rejected"`, with `errors`) |
| 400 / 411 / 413 / 415 | Malformed request, missing Content-Length, too large (4.5 MB), or wrong content type |
| 401 | Missing, malformed, unknown or revoked key |
| 503 | Server credentials for ingest are not configured |

**Safe to retry.** Each file is written atomically together with an `ingestLog` entry keyed by owner and content hash, so sending the same file twice never creates duplicate samples. Imported samples carry `importSource: { via: "api", keyId, keyName, fileName }`.

**Server configuration.** The route writes with the Firebase Admin SDK. Set these environment variables (in Netlify for production, `.env.local` for development), using a service account from Firebase console → Project settings → Service accounts:

| Variable | Value |
|---|---|
| `FIREBASE_ADMIN_CLIENT_EMAIL` | Service account email |
| `FIREBASE_ADMIN_PRIVATE_KEY` | Its PEM private key (literal `\n` sequences are accepted) |
| `FIREBASE_ADMIN_PROJECT_ID` | Optional; defaults to `NEXT_PUBLIC_FIREBASE_PROJECT_ID` |

They are separate variables rather than one JSON blob because Netlify functions share a 4 KB environment-variable limit.

**Real-world relevance:** Bridges the gap between standalone bench instruments and a centralised data platform without requiring full LIMS integration. It is also the entry point for cloud-folder sync (e.g. Google Drive) and email-in imports.

---

### 13a. Cloud Folder Sync (Google Drive, OneDrive / SharePoint)

Instrument exports saved to a Google Drive, OneDrive or SharePoint folder are imported automatically every 5 minutes. Both clouds share one sync engine (`src/lib/server/folderSync.ts`) behind a small provider interface (`folderProvider.ts`); the dashboard's *Cloud folders* panel lists folders from both.

**Getting instrument data into the cloud.** DS-Series (Linux OS) and CellDrop instruments export over SMB to a network folder ([TN 250](https://www.denovix.com/tn-250-connecting-to-network-folders-linux-os/)); neither Google Drive nor OneDrive/SharePoint accepts SMB connections. A lab computer on the same network shares an ordinary folder with the instrument, and the cloud's desktop app syncs it: Google Drive for desktop (*Preferences → My Computer → Add folder*), or the OneDrive app (the folder must be inside the OneDrive folder, set to *Always keep on this device*; for SharePoint, use the library's *Sync* or *Add shortcut to My files*). The *Cloud folders* panel has a step-by-step guide per cloud for Windows and Mac (`src/components/DriveSetupGuide.tsx`).

#### Google Drive

**Connecting a folder.**
1. The user shares the folder with the Data Vault service account (Viewer is enough; Data Vault never changes files).
2. They paste the folder link. Data Vault shows a verification code.
3. They create a file named with that code in the folder, then press *Connect*.

The code is needed because every user shares folders with the same service account, so seeing a folder proves nothing about who connected it. Adding a file proves the user controls the folder, and the code is an HMAC of user and folder, so it can't be reused. Each folder can be connected by one account (`driveSources/{folderId}`), with an optional lab and protocol (re-checked on every sync, like API keys).

**How sync works** (`src/lib/server/folderSync.ts`, both clouds):
- Each run lists the folder and compares each file's content fingerprint (Drive's md5; OneDrive's quickXorHash, or sha256/sha1/cTag) with the last version imported. Drive's modified time is *not* used as a cursor, because Drive for desktop can keep a file's original local time, so a late upload could look older than the last sync.
- Only rows not already imported from a file are written, so instruments that keep appending to one export file work.
- Samples and bookkeeping are written in one batch, and a per-folder lease prevents overlapping runs, so retries, timeouts and concurrent runs never lose or duplicate rows.
- Unparseable files are listed in the panel and not retried until they change; a folder Data Vault can no longer open shows a message saying how to fix it.
- Only files directly in the folder are imported: `.csv`, `.txt`, `.tsv`, `.xlsx` or `.xls`, up to 4.5 MB. Google Docs/Sheets, subfolders and the Drive verification file are skipped.

**Routes.**

| Route | Who | Purpose |
|---|---|---|
| `GET /api/drive/config` | Signed-in user | Whether sync is configured, and the service-account email to share with |
| `POST /api/drive/sources` | Signed-in user | `prepare` (check access, get code) and `connect` (verify code, create, first sync) |
| `POST /api/folders/sync` | Scheduler secret, or signed-in owner | Sync folders (both clouds) due for a sync, or one folder ("Sync now") |

**Server configuration**, in addition to the Firebase Admin variables:

| Variable | Value |
|---|---|
| `FOLDER_SYNC_SECRET` | Random string, at least 32 characters (`openssl rand -hex 32`). Authenticates the scheduler, signs Drive verification codes and derives the key that encrypts Microsoft tokens. **Changing it invalidates unused codes and disconnects every Microsoft account** (users must sign in again). |
| `GOOGLE_DRIVE_CLIENT_EMAIL`, `GOOGLE_DRIVE_PRIVATE_KEY` | Optional separate service account for Drive. Defaults to the Firebase Admin service account. |

The **Google Drive API** must be enabled on the service account's Google Cloud project. The schedule is `netlify/functions/folder-sync.mts`, which POSTs to `/api/folders/sync` every 5 minutes; any other scheduler can make the same call.

#### OneDrive / SharePoint

Each user signs in with their own Microsoft account (work/school or personal) and grants read-only access (`Files.Read.All`, delegated). Data Vault reads folders *as that user*, so a user can only connect folders they can open themselves, and no verification file is needed. Sign-in uses the authorization-code flow with PKCE and a one-time, 10-minute `state` (`oauthStates/{state}`); the refresh token is encrypted with AES-256-GCM and stored in `msConnections/{uid}`. Both collections are server-only (no client rules).

**Connecting a folder.** *Sign in with Microsoft*, then paste the folder's sharing link (*Share → Copy link*). Data Vault resolves it through Graph (`/shares/{id}/driveItem`), so copying the link doesn't widen anyone's access. One Data Vault account per folder (`driveSources/ms_…`). If the sign-in is revoked or expires, the folder shows "Reconnect your Microsoft account" and syncing resumes after signing in again; nothing is lost.

| Route | Who | Purpose |
|---|---|---|
| `GET /api/microsoft/status` | Signed-in user | Whether Microsoft sync is configured, and the connected account |
| `POST /api/microsoft/connect` | Signed-in user | Returns the Microsoft sign-in URL |
| `GET /api/microsoft/callback` | Browser, from Microsoft | Finishes sign-in, redirects to `/?autoImport=microsoft&msConnected=1` (or `&msError=…`) |
| `POST /api/microsoft/disconnect` | Signed-in user | Forgets the Microsoft sign-in (folders stop syncing; samples are kept) |
| `POST /api/microsoft/sources` | Signed-in user | `{ link, labId?, protocolId?, timeZone? }`: connect a folder and run a first sync |

**App registration** (Microsoft Entra admin center → App registrations → New registration):
- Supported account types: *Accounts in any organizational directory and personal Microsoft accounts*.
- Redirect URI (platform *Web*): `https://<site>/api/microsoft/callback`, plus `http://localhost:3000/api/microsoft/callback` for development.
- *Certificates & secrets* → new client secret. Secrets expire (maximum 24 months): renew before then.
- *API permissions* → Microsoft Graph, delegated: `Files.Read.All`, `User.Read`, `offline_access`, `openid`, `profile`.
- Organisations that block user consent need an administrator to approve the app once; the app shows users a message saying so. Completing *publisher verification* removes the "unverified" warning on the consent screen.

| Variable | Value |
|---|---|
| `MS_CLIENT_ID` | Application (client) ID |
| `MS_CLIENT_SECRET` | Client secret value |
| `MS_REDIRECT_URI` | Optional; defaults to `<request origin>/api/microsoft/callback` |

Plus `FOLDER_SYNC_SECRET` (above).

**Local testing.** Set `DRIVE_EMULATOR_URL` and `MS_EMULATOR_URL` to fake Drive and Microsoft servers (development builds only) alongside the Firestore and Auth emulators.

---

### 14. Demo Mode
A one-click demo data seed loads 45 realistic sample records across three protocols, spanning 60 days of history. Demo data exercises every analytical feature: passing and failing QC samples, control charts with Westgard violations, spectral anomalies, paired fluorometry with passing and failing method deltas, and declining cell viability batches. All demo records are tagged and can be removed with a single click.

---

## Architecture

### Technology Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16.2.6 (App Router, React 19) |
| Language | TypeScript |
| Styling | Tailwind CSS 4 |
| Charts | Plotly.js (async-loaded) |
| Icons | Lucide React |
| Auth | Firebase Auth (Google OAuth 2.0) |
| Database | Cloud Firestore (Firebase 12) |
| AI | Anthropic Claude Haiku 4.5 |
| Hosting | Netlify (serverless edge functions) |

---

### System Flow

```
┌─────────────────────────────────────────────────────────────────────┐
│                          CLIENT (Browser)                           │
│                                                                     │
│   Next.js App (React 19 / Tailwind)                                 │
│   ┌────────────┐  ┌──────────────┐  ┌─────────────────────────┐    │
│   │ FileUpload │  │ SampleDash   │  │  Analytical Overlays    │    │
│   │ (parsers)  │  │ (table, QC)  │  │  Trend/LJ/Spectral/Batch│    │
│   └─────┬──────┘  └──────┬───────┘  └────────────┬────────────┘    │
│         │                │                        │                 │
│         └────────────────┴────────────────────────┘                 │
│                          │  Firestore SDK (real-time onSnapshot)    │
└──────────────────────────┼──────────────────────────────────────────┘
                           │
           ┌───────────────▼───────────────┐
           │       Firebase Platform        │
           │                               │
           │  ┌────────────┐  ┌─────────┐  │
           │  │  Firebase  │  │  Cloud  │  │
           │  │   Auth     │  │Firestore│  │
           │  │(Google SSO)│  │         │  │
           │  └────────────┘  └─────────┘  │
           │     Google-managed infra       │
           │     Multi-region replication   │
           └───────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                        SERVER (Netlify)                             │
│                                                                     │
│   Next.js API Routes (Edge / Serverless Functions)                  │
│                                                                     │
│   POST /api/batch-summary  ──────────────────────────────────────┐  │
│   POST /api/ingest (instrument API keys → Firebase Admin SDK)    │  │
│   /api/drive/* (Google Drive folder sync, every 5 min)           │  │
│                                                                  │  │
└──────────────────────────────────────────────────────────────────┼──┘
                                                                   │
                           ┌───────────────▼────────────────┐
                           │       Anthropic Claude API      │
                           │                                 │
                           │  claude-haiku-4-5-20251001      │
                           │  Batch QC narrative generation  │
                           │  (API key stored server-side,   │
                           │   never exposed to client)      │
                           └─────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────┐
│                 Instrument / Middleware (optional)                  │
│                                                                     │
│   DeNovix DS-11 / QFX / CellDrop                                    │
│     → CSV export → browser upload (current)                        │
│                                                                     │
│   OR: direct REST POST to /api/ingest (Python / Node script)        │
└─────────────────────────────────────────────────────────────────────┘
```

---

### Firebase Integration

**Authentication** uses Firebase Auth with Google OAuth 2.0 as the sole identity provider. JWTs are issued by Google and verified by Firebase on every request. No passwords are stored — the identity burden is entirely delegated to Google's infrastructure.

**Firestore** is the primary database. The client SDK subscribes to data with `onSnapshot`, giving real-time updates to all open browser tabs without polling. Data is structured as flat top-level collections (`samples`, `protocols`, `referenceSpectra`, `labs`, `userSettings`, etc.) rather than deep nesting, keeping queries simple and indexes minimal.

Writes use `writeBatch` for atomic multi-document operations (e.g. seeding demo data, pairing samples). Large deletions chunk batches at 490 operations to stay within Firestore's 500-write limit.

---

### Anthropic Claude Integration

The AI summary feature uses a **Next.js API route** (`/api/batch-summary`) as a proxy. The Anthropic API key is stored in an environment variable (`ANTHROPIC_API_KEY`) on the server and is never sent to the browser. The API route:

1. Receives a JSON payload of batch statistics from the client
2. Constructs a structured prompt (batch dates, operator, pass/fail counts, mean ratios)
3. Calls `claude-haiku-4-5-20251001` via the Anthropic Messages API
4. Returns the generated narrative to the client

If no API key is configured the route returns HTTP 503, and the UI falls back gracefully without breaking the rest of the report.

---

### Netlify Hosting

The Next.js app is deployed on Netlify using the `@netlify/plugin-nextjs` adapter, which maps:

- **Static assets** → Netlify CDN edge nodes (global, <20 ms TTFB)
- **React Server Components / pages** → Netlify serverless functions (on-demand)
- **API routes** → Netlify edge functions (runs close to the user)

Environment variables (`ANTHROPIC_API_KEY`, Firebase config) are set in the Netlify dashboard and injected at build/runtime. No secrets touch the repository.

---

## Security

### Authentication & Authorisation

- **Google OAuth only.** There are no username/password credentials to phish, brute-force, or rotate. Account recovery is handled entirely by Google.
- **Firestore Security Rules** enforce ownership at the database layer — the client SDK cannot bypass them. Key rules:
  - `samples`: owners can read/write their own; lab members can read shared samples
  - `labs`: only existing members can update a lab document (prevents self-invitation attacks)
  - `protocols`, `referenceSpectra`, `userSettings`: strict owner-only CRUD
  - Personal QC profiles stored in `userSettings/{uid}`, accessible only by the matching UID
- Rules are deployed separately from application code and take effect immediately without a redeployment.

### API Security

- The Anthropic API key lives exclusively in Netlify environment variables. It is never bundled into client JavaScript.
- The `/api/batch-summary` route accepts only POST requests and validates the body shape before forwarding to Anthropic.
- `/api/ingest` authenticates with per-user API keys. Only SHA-256 hashes are stored, owners can revoke keys at any time, and the key (not the request) decides the owner, lab and protocol. The Admin SDK credentials it needs live only in server environment variables.

### Data Isolation

- Every Firestore document carries a `userId` field. All security rules check `request.auth.uid == resource.data.userId` before allowing access.
- Lab sharing is explicit and opt-in. Samples are only visible to lab members when the owner explicitly shares them by setting `sharedWithLabId`.
- Demo data is tagged `isDemo: true` and can be bulk-deleted independently of real data.

### Transport Security

- All traffic is HTTPS-only (enforced by Netlify and Firebase).
- Firebase SDK communicates over HTTPS/WebSocket TLS.
- No sensitive data is stored in `localStorage` or cookies — Firebase Auth tokens are managed in-memory by the SDK.

---

## Scalability

### Firestore

Firestore is a horizontally partitioned, multi-region NoSQL database. It handles:

- **1 million concurrent connections** per project
- **1 billion reads per day** on the Blaze (pay-as-you-go) plan
- **Automatic sharding** — no manual capacity planning required
- **Multi-region replication** available for production workloads requiring < 5 ms read latency

For a platform serving thousands of users and hundreds of labs:

- Each lab's samples sit in the same flat `samples` collection, filtered by `userId` or `sharedWithLabId`. Firestore indexes scale independently of data volume.
- High-volume labs (>100 K samples) can add a composite index on `(userId, measuredAt DESC)` for fast paginated queries — the current `PAGE_SIZE = 100` + `loadMore` pattern is already in place.
- Write throughput for a single document path is 1 write/second; for parallel sample uploads across many users this is never a bottleneck because each sample is a distinct document.

### Netlify / Next.js

Netlify serverless functions scale to **zero when idle** and spin up instances in parallel under load with no configuration. There is no fixed server to provision or maintain.

- The Next.js App Router statically pre-renders pages where possible; only authenticated routes and API endpoints are serverless.
- Cold start time for Netlify functions is typically 50–200 ms; the Anthropic API call dominates latency in the batch-summary route.

### Firebase Auth

Firebase Auth is Google-managed global infrastructure with no per-project user limits. Thousands of concurrent sign-ins are handled transparently.

### Multi-Lab Isolation at Scale

The `labs` collection stores member lists. The `isLabMember` Firestore function reads the lab document on every shared-sample query. At very high scale (>500 members per lab) this can be replaced with a custom claim written to the Firebase Auth JWT at sign-in time, eliminating the per-query lookup entirely.

### Cost Profile (Firestore Blaze plan)

| Action | Unit cost |
|---|---|
| Document reads | $0.06 / 100 K |
| Document writes | $0.18 / 100 K |
| Storage | $0.18 / GB / month |
| Netlify functions | First 125 K invocations/month free |

A lab running 500 samples/day with 50 active users costs approximately **$2–5/month** in Firestore operations. The platform can serve hundreds of independent labs with costs scaling linearly with usage.

---

## Environment Variables

| Variable | Where | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | Netlify env / `.env.local` | Claude Haiku API access for batch summaries |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Netlify env / `.env.local` | Firebase project identifier (not a secret) |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Netlify env / `.env.local` | Firebase Auth domain |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Netlify env / `.env.local` | Firestore project ID |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Netlify env / `.env.local` | Firebase Storage bucket |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Netlify env / `.env.local` | Firebase Messaging |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Netlify env / `.env.local` | Firebase App ID |

Firebase config values are **not secrets** — they identify the project but access is controlled entirely by Firestore Security Rules and Firebase Auth. The Anthropic key is the only value that must be kept server-side.

---

## Local Development

```bash
npm install
# Create .env.local with ANTHROPIC_API_KEY and Firebase config values
npm run dev
# → http://localhost:3000
```

Deploy Firestore Security Rules after any changes:

```bash
firebase deploy --only firestore:rules
```
