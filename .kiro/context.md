# Working context
Last updated: after audit progress feedback and the git-repos fix. `main` is pushed and in sync with `origin/main`.
## Project
LaptopMigrationToolkit: local Node.js/TypeScript app with React Dashboard (127.0.0.1:3737) and PowerShell collectors/restorers for Windows 11 to Windows 11 laptop migration. Spec: `.kiro/specs/laptop-migration-toolkit/` (requirements, design, tasks). README explains the workflow.
## User decisions (from chat)
- Wants a Node.js app with a UI showing what should migrate, what shouldn't, and how, with PowerShell underneath.
- Purpose: a holistic view of everything a standard Windows migration misses. Not a replacement for Windows Backup, Intune or Fleet.
- Wants an audit scan, and a manifest covering more than Chocolatey (earlier attempt only used a Chocolatey-generated manifest).
- Secrets go to an encrypted drive or corporate Google Drive, never the manifest.
- Personal USB peripherals (keyboard, trackball, SpaceMouse) must be flagged and included. Laptop-internal drivers are skipped.
- Source and target are both Windows 11.
- Must leave room to adopt improvements (newer versions, unused apps) instead of pure replication.
- Git repos live on GitHub, many personal folders in Google Drive, Chocolatey manages dev tools, notes in private GitHub repos.
- Corporate device management is Fleet Desktop. Much of the corporate config may arrive that way. The user will discuss settings migration with IT in a screenshare when the new laptop arrives.
- Wi-Fi: skip for now (decided). Wi-Fi profiles are not exported; the payload export reports them as skipped. Revisit only if IT does not cover Wi-Fi. Options were: export keys into the Secret Bundle (needs admin and a relaxed Pester rule), or mark Manual.
- Verifier depth (gap 8): leave as is (compares installedVersion only for ReinstallFresh) unless the user asks.
## Progress
- All required tasks and all optional tasks are done, including 4.6 (151 Pester tests pass with `npm run test:pester`).
- Build, lint and `npm test` (44 files) pass as of the last commit.
- Gaps 2, 3, 4, 5, 6, 7 are done (see below). Open: gap 9.
## Gaps
1. Wi-Fi keys: DECIDED to skip for now (see decisions).
2. DONE: `POST /api/payload/export` copies Migrate payload files. `/api/restore` accepts payloadPath, bundlePath, passphrase; the decrypted secret file is written under `data/` and deleted in a finally block. A hard kill mid-run could leave `data/secret-payload-*.json`.
3. DONE: Verify view has "Re-run only the missing items" (`onlyItemIds` on the restore route; restore options shared in App state).
4. DONE: the Settings Catalog (Req 5.2) had never been wired into the audit. Audit and verify now add catalog settings items. `/api/settings/{apps,candidates,confirm}` and a Settings discovery view exist. Confirmed locations go to `catalog.user/settings.user.yaml`. %VAR% paths are expanded at run time on the device (restore engine and payload export).
5. DONE: audit and verify call `peripheralItems` for personal peripherals. Companion ids are `peripheral:<entryId>:...` (per catalog entry, not per device).
6. DONE: catalog verified with `choco search`, web sources and this machine. Logitech Options+ id is `logitech-options-plus`; settings are in `%LOCALAPPDATA%\LogiOptionsPlus`. No Chocolatey package exists for 3Dconnexion or KensingtonWorks (manual downloads). `%APPDATA%\3Dconnexion` verified here. The Kensington settings path is still unverified (safeToCopy false); check it on a machine with KensingtonWorks.
7. DONE: collector categories now match the scripts (test enforces it). Only scheduled-tasks is marked requiresAdmin; this is reasoned, not measured. An elevated vs non-elevated comparison of Get-ScheduledTask has not been done.
8. Left as is (see decisions).
9. OPEN: item ids in catalogItems are lowercased, so locations differing only by case collapse.
## Audit feedback (DONE)
- Runner emits onProgress start/finish events. Server keeps progress state, serves GET /api/progress, and echoes one console line per collector (echo option, set in src/server/index.ts). The UI ProgressPanel polls while an audit or verify runs. Restore progress is not covered.
- First UAT audit: git-repos timed out at 120 s. Cause: Google Drive for desktop appears as a fixed disk (G:, volume name Google Drive) and the collector walked it (11.5 min). git-repos.ps1 now skips drives named Google Drive: 109 repos in about 40 s. git-repos has a 5 minute timeout in src/server/collectors.ts.
- scheduled-tasks shows partial unless the server is started from an elevated PowerShell (expected).

## Next steps
- Continue UAT on the Dashboard: audit, check settings items from VS Code, Git and Terminal, try Settings discovery, run a dry run from Plan and Run.
- Then gap 9 and the unverified Kensington path.
## Environment notes
- `npm install` may need `NODE_OPTIONS=--use-system-ca` (corporate TLS proxy).
- Pester 5.7.1 and 6.3.0 are installed (and 3.4.0). `test/pester/run.ps1` requires 5.x.
- PowerShell layer verified only by running collectors on this machine. Restorers and Bootstrap.ps1 were only parse-checked and mocked. Nothing has been restored end to end on a real target.
- Parallel sub-agents edit `src/core/index.ts` by appending exports. Review for duplicates if conflicts appear.
- Terminal quirk in this IDE: long npm runs sometimes return no output. Redirect to a file and read it after the process ends.
- The full vitest run takes about 1 to 2 minutes (secret-bundle property test is slow because of scrypt).
- `git commit` prints LF/CRLF warnings. They are harmless.
