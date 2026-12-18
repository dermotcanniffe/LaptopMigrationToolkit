# Design Document

## Overview

The Toolkit is a local Node.js application written in TypeScript. A Fastify server bound to `127.0.0.1` serves a React Dashboard and a JSON API. All Windows-specific work runs in PowerShell scripts that Node starts as child processes. Node owns logic that can be tested without Windows: classification, planning, manifest handling, encryption, and verification. PowerShell owns inspection and change of the machine.

### Key decisions

| Decision | Choice | Reason |
|---|---|---|
| Language | TypeScript on Node.js LTS | Matches the user's stated preference and already-present Node toolchain. |
| UI | React with Vite, served by Fastify | Rich filtering and review UI, no external hosting. |
| Windows access | PowerShell 5.1-compatible scripts, JSON on stdout | Ships with Windows 11; no extra install needed on a fresh Target Device. |
| Manifest | Single JSON file, stable key order, schema version, validated with zod | Diffable in Git, safe to review by hand. |
| Secrets | Never in the Manifest. Separate AES-256-GCM bundle with scrypt-derived key | Manifest can be committed to a private repo. Bundle goes to an encrypted drive or Google Drive. |
| Rules and catalogs | YAML/JSON data files (`catalog/`) with a user extension folder | Settings and peripheral knowledge grows without code changes. |
| Collector contract | Each Collector prints one JSON array of Migration Items; non-zero exit means failure | Uniform runner, failure isolation. |
| Improvement | Classifier attaches Improvement Flags and version policy per item | Supports adopting newer versions instead of replicating. |
| Admin rights | Audit runs unelevated; elevated steps are listed and confirmed | Safe on a managed work laptop. |
| Testing | Vitest and fast-check for Node logic, Pester for PowerShell, React Testing Library for UI | Properties for pure logic, examples and integration for the rest. |

### Coverage of sources

| Area | Handled by | Typical Disposition |
|---|---|---|
| Chocolatey, winget, Store apps, registry-listed programs, npm/pip globals, VS Code extensions | Package Collectors | Reinstall Fresh |
| Application settings | Settings Catalog, Settings Discovery | Migrate, or Manual if unsafe |
| Windows settings, env vars, fonts, default apps, startup, scheduled tasks, mapped drives | Windows Collectors | Migrate or Manual |
| Wi-Fi, network, proxy, VPN, hosts | Network Collectors | Migrate (Wi-Fi keys in Secret Bundle) |
| USB and Bluetooth devices | Peripheral Collector and Peripheral Catalog | Personal: Migrate or Manual. Internal: Skip |
| Git repos and folders | Git Collector, Coverage analysis | At-risk flagged. Safe repos: re-clone |
| Secrets (SSH keys, tokens) | Secrets Collector, Secret Bundle | Migrate via bundle |

## Architecture

```mermaid
flowchart LR
    subgraph Windows
        PS[PowerShell Collectors and Restorers]
    end
    subgraph Node
        RUN[Collector Runner] --> INV[Inventory]
        INV --> CLS[Classifier]
        CAT[Catalogs] --> CLS
        CLS --> MS[Manifest Store]
        MS --> PB[Plan Builder]
        PB --> RE[Restore Engine]
        RE --> VER[Verifier]
        SB[Secret Bundle]
        API[Fastify API]
    end
    UI[React Dashboard] <--> API
    API --> MS
    API --> RUN
    API --> RE
    API --> VER
    RUN --> PS
    RE --> PS
    VER --> RUN
    MS --> FILE[(manifest.json)]
    SB --> DEST[(User-chosen destination)]
```

### Workflow

```mermaid
sequenceDiagram
    participant U as User
    participant D as Dashboard
    participant N as Node core
    participant P as PowerShell
    U->>D: Start audit (Source Device)
    D->>N: POST /api/audit
    N->>P: Run each Collector
    P-->>N: JSON items or failure
    N->>N: Classify, flag improvements, build Coverage Report
    N-->>D: Inventory with proposals
    U->>D: Review, override, export Manifest and Secret Bundle
    Note over U,N: On Target Device: Bootstrap, load Manifest
    U->>D: Dry run, then run Restore Plan
    N->>P: Execute Restore Steps
    U->>D: Verify
    N->>P: Run Collectors on Target
    N-->>D: present, missing, different
```

### Project layout

```
bootstrap/Bootstrap.ps1
catalog/settings.yaml          peripherals.yaml          rules.yaml
powershell/collectors/*.ps1    powershell/restorers/*.ps1
src/core/        manifest, classifier, flags, coverage, plan, verify, secrets
src/runner/      collector runner, restore engine, process wrapper
src/server/      Fastify routes
src/ui/          React app
test/            unit, property, integration
```

## Components and Interfaces

### Collector Runner
```ts
interface CollectorDef { id: string; category: Category; script: string; requiresAdmin: boolean; }
interface CollectorResult { id: string; status: 'ok' | 'failed' | 'partial'; items: MigrationItem[]; durationMs: number; error?: string; warning?: string; }
function runCollectors(defs: CollectorDef[], enabledIds: string[] | undefined, exec: ProcessExec): Promise<CollectorResult[]>;
```
Runs enabled Collectors (all, or only those in `enabledIds`). A thrown error or non-zero exit becomes a `failed` result. It never aborts the batch. When not elevated and `requiresAdmin` is true, a `partial` result carries a warning.

### Classifier and Improvement Flags
```ts
function classify(items: MigrationItem[], rules: RuleSet): Proposal[];           // pure, deterministic
function flag(items: MigrationItem[], now: Date): ImprovementFlag[];           // newer version, multi-source, unused 180 days
function effective(item: MigrationItem, proposal: Proposal, overrides: OverrideMap): Disposition;
```
Rules key off `kind`, `source`, `settingsSafe`, and `peripheralClass`. An Override replaces the proposal. Version policy per item is `same`, `latest` (default), or `skip`.

### Settings Catalog and Discovery
```ts
function catalogItems(apps: InstalledApp[], catalog: SettingsCatalog, exists: (p: string) => boolean): MigrationItem[];
function discoverCandidates(app: InstalledApp, dirs: DirInfo[]): Candidate[];   // dirs modified after app.installDate
```
Catalog entry: `{ app, match, locations: [{ path | registryKey, safeToCopy, note }] }`. User extensions live in `catalog.user/`, read after the shipped catalog.

### Peripheral Handling
```ts
function classifyPeripheral(p: Peripheral, internalIds: InternalIdRule[]): 'internal' | 'personal';
function peripheralItems(p: Peripheral, catalog: PeripheralCatalog): MigrationItem[];
```

### Secrets
```ts
function sealBundle(entries: SecretEntry[], passphrase: string): Uint8Array;   // scrypt + AES-256-GCM
function openBundle(bytes: Uint8Array, passphrase: string): SecretEntry[];      // throws BundleAuthError
function redact(text: string, secrets: string[]): string;
```
The Manifest holds `SecretRef { name, type, sourcePath }` only. The logger passes all output through `redact`.

### Coverage
```ts
function repoRisk(r: RepoInfo): RiskFlag[];                                     // dirty, unpushed, stash, noRemote
function uncoveredFolders(folders: FolderInfo[], repos: RepoInfo[], driveRoot: string): FolderInfo[];
```

### Manifest Store
```ts
function serialize(m: Manifest): string;          // stable key order, 2-space indent, LF
function parse(text: string): Manifest;           // validates, migrates, throws ManifestError with field paths
```
Migrations are a list `v(n) -> v(n+1)`. A newer version throws `ManifestVersionError`.

### Plan Builder
```ts
interface RestoreStep { id: string; itemId: string; dependsOn: string[]; automated: boolean; requiresAdmin: boolean; command: string; versionPolicy?: VersionPolicy; }
function buildPlan(m: Manifest): { steps: RestoreStep[]; checklist: ChecklistEntry[] } | { cycle: string[] };
```
Dependencies come from item metadata, for example a VS Code extension depends on VS Code, and `npm` globals depend on Node.

### Restore Engine
```ts
function runPlan(plan: Plan, state: RunState, exec: StepExec, opts: { dryRun: boolean; pause?: () => boolean }): Promise<RunState>;
```
`RunState` maps step id to `pending | succeeded | failed | skipped` and is saved to disk after each step. Before an overwrite, the engine copies existing content to `backups/<timestamp>/`. Each step is logged with timestamp and outcome.

### Verifier
```ts
function verify(m: Manifest, target: MigrationItem[], checklist: ChecklistState): VerifyReport;
```
Report entries are `present | missing | different`. Version differences for Reinstall Fresh items with a newer target version stay `present` and carry a note. `complete` is true only when no entries are missing or different and every Manual item is checked.

### HTTP API (loopback only)
`POST /api/audit`, `GET /api/inventory`, `PATCH /api/items/:id` (override), `GET /api/coverage`, `POST /api/secrets/export`, `POST /api/plan`, `POST /api/restore` (`dryRun` flag), `POST /api/restore/pause`, `POST /api/verify`, `GET /api/logs`.

### Dashboard
Views: Overview (counts), Items (grouped list, filters, bulk edit, detail panel with exact command), Coverage, Peripherals (Personal and Internal tabs), Secrets, Plan and Run, Verify. All controls are reachable by keyboard and use semantic HTML.

### Bootstrap Script
`bootstrap/Bootstrap.ps1` checks each of Chocolatey, Git, and Node.js, installs only the missing ones, stops with the failed step name on error, and prints the start command.

## Data Models

```ts
type Category = 'Packages' | 'Applications' | 'ApplicationSettings' | 'WindowsSettings' | 'Network' | 'Peripherals' | 'DeveloperEnvironment' | 'DataLocations' | 'Secrets';
type Disposition = 'Migrate' | 'ReinstallFresh' | 'Skip' | 'Manual';
type VersionPolicy = 'same' | 'latest' | 'skip';

interface MigrationItem {
  id: string;                    // stable hash of kind + source + key
  kind: string;                  // 'package' | 'settings' | 'wifi' | 'repo' | 'peripheral' | ...
  category: Category;
  name: string;
  source: string[];              // package sources
  installedVersion?: string;
  availableVersion?: string;
  lastLaunched?: string;         // ISO date
  settingsSafe?: boolean;
  peripheralClass?: 'internal' | 'personal';
  secretRef?: SecretRef;
  dependsOn?: string[];
  details: Record<string, unknown>;   // never contains Secret values
}

interface Manifest {
  schemaVersion: number;
  createdAt: string;
  sourceDevice: { name: string; os: string; osBuild: string };
  items: MigrationItem[];
  overrides: Record<string, { disposition: Disposition; versionPolicy?: VersionPolicy }>;
  coverageDecisions: Record<string, 'Migrate' | 'Skip' | 'BackedUpElsewhere'>;
  collectorReport: { id: string; status: string; count: number; durationMs: number; error?: string; warning?: string }[];
}
```

## Error Handling

| Situation | Behavior |
|---|---|
| Collector exits non-zero, times out, or prints invalid JSON | Result `failed` with message. Other Collectors continue. Shown on Dashboard. |
| Not elevated for an admin-only Collector | Result `partial` with warning. |
| Manifest invalid | Reject with each invalid field path. Nothing loaded. |
| Manifest older schema | Migrated in memory. Original file untouched until the user saves. |
| Manifest newer schema | Refuse with the required Toolkit version. |
| Wrong Secret Bundle passphrase | `BundleAuthError`. Nothing written to the Target Device. |
| OS-protected Secret | Item becomes Manual with re-creation instructions. |
| Dependency cycle | Plan Builder returns the cycle members and no plan. |
| Restore Step failure | Step `failed`, dependents `skipped`, independents continue. |
| Elevation needed | Step lists admin requirement; user can decline, step becomes `skipped`. |
| Non-Windows 11 OS | Warning banner. Collectors still attempt to run. |

## Testing Strategy

Property-based tests use fast-check with at least 100 iterations each. Each is tagged `Feature: laptop-migration-toolkit, Property N`. Example, integration, and smoke tests cover the rest.

| Kind | Scope |
|---|---|
| Property | Pure Node logic: manifest, classifier, flags, coverage, plan, restore engine with fake executor, verifier, secrets |
| Example | Catalog file shape, loopback binding, pause behaviour, log files, OS warning, admin prompt |
| Integration | Real PowerShell Collectors on a Windows 11 machine or VM, Pester tests for output shape, Bootstrap Script run twice on a clean VM |
| Smoke | No mutating cmdlets in Collectors (Pester static scan), no outbound network calls or HTTP client dependencies in `src/`, catalogs load from data files |
| UI | React Testing Library and axe checks for grouping, filters, detail panel, keyboard use |

## Correctness Properties

*A property is a characteristic that holds across all valid executions. It links the written requirements to automated checks.*

### Property 1: Manifest round trip and stable serialization
*For any* valid Manifest, `parse(serialize(m))` equals `m`, and serializing two Manifests with equal content but different key insertion order yields identical text.
**Validates: Requirements 2.1, 2.6, 2.7**

### Property 2: Invalid Manifests are rejected with field paths
*For any* valid Manifest with one required field removed or set to a wrong type, `parse` rejects it and the error lists that field's path.
**Validates: Requirements 2.2, 2.3**

### Property 3: Older schemas migrate to a valid current Manifest
*For any* valid Manifest of a supported older schema version, `parse` returns a Manifest that validates against the current schema.
**Validates: Requirements 2.4**

### Property 4: Secret values never appear in Manifests or logs
*For any* Inventory containing Secret values, the serialized Manifest and the redacted log output contain none of those values, and the Manifest still lists each Secret's name, type, and source path.
**Validates: Requirements 2.8, 6.2, 6.6**

### Property 5: Secret Bundle round trip and authentication
*For any* set of secret entries and passphrase, `openBundle(sealBundle(e, p), p)` equals `e`, the sealed bytes do not contain any entry value, and opening with any different passphrase throws `BundleAuthError` and returns no entries.
**Validates: Requirements 6.3, 6.5**

### Property 6: Collector runner selection and isolation
*For any* set of Collectors, any selection of enabled ids, and any assignment of failures, the runner executes exactly the selected Collectors, returns the items of every non-failing Collector, and records a `failed` result with an error message for each failing one.
**Validates: Requirements 1.1, 1.7, 1.10**

### Property 7: Classifier is total and deterministic
*For any* Inventory and rule set, the Classifier returns exactly one proposal with a non-empty rationale for each Migration Item, and classifying the same input again returns identical proposals.
**Validates: Requirements 3.1, 3.2**

### Property 8: Classification rules by item type
*For any* Migration Item, the proposal is Reinstall Fresh for package-installable software, Migrate for user-created settings and files, Skip for Internal Device drivers and cache or temporary data, and Manual for items with no restore action or with `settingsSafe` false, with the reason in the rationale.
**Validates: Requirements 3.4, 3.5, 3.6, 5.6, 8.7**

### Property 9: Overrides take precedence and can be reset
*For any* Inventory and set of Overrides, the effective Disposition of an item with an Override equals the Override, and removing the Override returns the effective Disposition to the proposal.
**Validates: Requirements 3.3, 3.8**

### Property 10: Improvement Flags match their conditions
*For any* Migration Item and current date, a newer-version flag exists if and only if the available version is greater than the installed version, a multi-source flag exists if and only if the item has more than one source, and an unused flag exists if and only if the last launch is more than 180 days before the current date.
**Validates: Requirements 4.1, 4.2, 4.3**

### Property 11: Default version policy is latest
*For any* Manifest, every Reinstall Fresh Restore Step with no user version policy has the policy `latest`, and a user-set policy is preserved.
**Validates: Requirements 4.5**

### Property 12: Catalog creates items only for existing locations
*For any* installed application list, Settings Catalog, and existence function, the produced Application Settings items correspond exactly to catalogued locations of installed applications where the location exists.
**Validates: Requirements 5.2**

### Property 13: Settings Discovery lists only recently modified folders
*For any* application and directory list, discovery returns exactly the directories modified after the application's install date.
**Validates: Requirements 5.3**

### Property 14: Repository risk flags
*For any* repository state, the repository is at risk if and only if it has uncommitted changes, unpushed commits, stashes, or no remote.
**Validates: Requirements 7.2, 7.3**

### Property 15: Uncovered folders
*For any* folder list, repositories, and Google Drive root, a folder is reported uncovered if and only if it is neither inside a repository with no risk flags nor inside the Drive root.
**Validates: Requirements 7.4**

### Property 16: Peripheral classes are exclusive
*For any* Peripheral, `classifyPeripheral` returns `internal` if its identifiers match an internal-device rule and `personal` otherwise, never both.
**Validates: Requirements 8.2, 8.3**

### Property 17: Dashboard aggregates and filters
*For any* item list, the sum of per-Disposition counts and the sum of per-Category counts each equal the item count, and any filter returns exactly the items that satisfy all of its criteria.
**Validates: Requirements 9.3, 9.5, 4.6**

### Property 18: Plan contents match Dispositions
*For any* Manifest, the set of items with Restore Steps equals the set with Disposition Migrate or Reinstall Fresh, no Skip item has a step, and each Manual item has exactly one checklist entry with non-empty instructions.
**Validates: Requirements 10.1, 10.3, 10.4**

### Property 19: Plan ordering and cycle detection
*For any* acyclic dependency graph, every step appears after all of its dependencies in the plan. *For any* graph with a cycle, the builder returns the cycle members and no plan.
**Validates: Requirements 10.2, 10.5**

### Property 20: Dry run changes nothing
*For any* plan, a dry run produces a description for every step and makes zero mutating calls to the executor.
**Validates: Requirements 10.6**

### Property 21: Step statuses and failure propagation
*For any* plan and any set of failing steps, every step ends as succeeded, failed, or skipped. Steps that depend on a failed or skipped step are skipped, and steps with no failed ancestor run.
**Validates: Requirements 10.7, 10.8**

### Property 22: Resume skips succeeded steps
*For any* plan and partial run state, running again executes only steps not recorded as succeeded, and running a fully succeeded plan makes zero executor calls.
**Validates: Requirements 10.9**

### Property 23: Backup before overwrite
*For any* existing file content and restore content, after an overwriting step the original content is recoverable from the backup folder.
**Validates: Requirements 10.10**

### Property 24: One log entry per executed step
*For any* plan run, the log contains exactly one entry with a timestamp and outcome for each step the engine executed.
**Validates: Requirements 10.12**

### Property 25: Verifier report
*For any* Manifest and Target inventory, each Migrate or Reinstall Fresh item is `missing` if absent, `different` if present with changed content, and `present` otherwise, including when a Reinstall Fresh item has a newer version. The report is complete if and only if no item is missing or different and every Manual item is checked. Re-run selection returns exactly the missing items.
**Validates: Requirements 11.2, 11.3, 11.5, 11.6**

### Property 26: Every step shows its command
*For any* Restore Step, the plan exposes a non-empty command or file-operation description.
**Validates: Requirements 13.5**
