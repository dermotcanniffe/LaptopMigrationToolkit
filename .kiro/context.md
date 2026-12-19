# Working context

Last updated: session sync ("Punch it, Chewie"). Not committed.

## Project
LaptopMigrationToolkit: local Node.js/TypeScript app with React Dashboard (127.0.0.1:3737) and PowerShell collectors/restorers for Windows 11 to Windows 11 laptop migration. Spec: `.kiro/specs/laptop-migration-toolkit/` (requirements, design, tasks). README explains the workflow.

## User decisions (from chat)
- Wants a Node.js app with a UI showing what should migrate, what shouldn't, and how, with PowerShell underneath.
- Wants an audit scan, and a manifest covering more than Chocolatey (earlier attempt only used a Chocolatey-generated manifest).
- Secrets go to an encrypted drive or corporate Google Drive, never the manifest.
- Personal USB peripherals (keyboard, trackball, SpaceMouse) must be flagged and included. Laptop-internal drivers are skipped.
- Source and target are both Windows 11.
- Must leave room to adopt improvements (newer versions, unused apps) instead of pure replication.
- Git repos live on GitHub, many personal folders in Google Drive, Chocolatey manages dev tools, notes in private GitHub repos.

## Progress
- All 23 required tasks complete. Optional tasks: all property tests (Properties 1-26), UI/server tests (12.5), bootstrap Pester tests (13.2) done.
- Open: task 4.6 (Pester tests for collectors). A sub-agent was cancelled mid-run. `test/pester/collectors.Tests.ps1` and `test/pester/run.ps1` exist but are unverified, and the `test:pester` npm script may be missing.
- tasks.md ticks for 12.3, 12.5, 13.2 were updated at this sync. Check checkbox state if Kiro shows otherwise.
- Nothing is committed. All project files are untracked in git.

## Known failures to fix first
- `npm run build` fails: type error (possibly-undefined under noUncheckedIndexedAccess) in `test/properties/overrides.property.test.ts`.
- `npm run lint` fails: unused variables in `test/properties/plan-contents.property.test.ts` (about line 25) and `test/properties/version-policy.property.test.ts` (about line 72).
- `test/properties/secret-bundle.property.test.ts` takes about 90 s (scrypt, 100 runs). Consider fewer runs.

## Gaps to close next (user agreed: tests first, then gaps)
1. Wi-Fi keys cannot be exported by the secrets export (needs admin `netsh wlan show profile key=clear`, or mark Manual).
2. DONE: POST /api/payload/export copies Migrate payload files; /api/restore accepts payloadPath, bundlePath, passphrase and writes then deletes the decrypted secret file under data/. Wi-Fi XML is still skipped (gap 1). A hard kill mid-run could leave data/secret-payload-*.json.
3. DONE: Verify view has "Re-run only the missing items" (restore route accepts onlyItemIds; restore options shared in App state).
4. DONE: the Settings Catalog (5.2) had never been wired into the audit either. Now audit and verify add catalog settings items, /api/settings/{apps,candidates,confirm} and a Settings discovery view exist, and confirmed locations go to catalog.user/settings.user.yaml. %VAR% paths are expanded at run time on the device (restore engine and payload export).
5. `peripheralItems` (catalog companion software) is never called during audit (Req 8.5).
6. DONE: catalog verified with `choco search`, web sources and this machine. Logitech Options+ id is `logitech-options-plus`; its settings are in `%LOCALAPPDATA%\LogiOptionsPlus`. No Chocolatey package exists for 3Dconnexion or KensingtonWorks, so both are manual downloads. `%APPDATA%\3Dconnexion` verified here. The Kensington settings path is still unverified (marked safeToCopy false); check it on a machine with KensingtonWorks installed.
7. `collectors.ts` category guesses and `requiresAdmin` flags are unverified. No collector is marked admin.
8. Verifier compares only installedVersion for ReinstallFresh items. Spec wording could mean details too.
9. Item ids in catalogItems are lowercased, so locations differing only by case collapse.

## Environment notes
- `npm install` may need `NODE_OPTIONS=--use-system-ca` (corporate TLS proxy).
- Pester 6.3.0 is installed for the user (Pester 3.4.0 also present). Use `Import-Module Pester -MinimumVersion 5.0.0`.
- PowerShell layer verified only by running collectors on this machine. Restorers and Bootstrap.ps1 were only parse-checked and mocked.
- Parallel sub-agents edit `src/core/index.ts` by appending exports. Review for duplicates if conflicts appear.

## Open issue from first UAT
- Run Audit gives little feedback: the UI shows only a small "Audit..." message and the server console prints only its startup line. Proposed: console line per collector (start, finish, count, duration), and live UI progress via a polled /api/progress endpoint (collector N of M, elapsed, finished list), reused for restore and verify. User deferred this; do it if the problem persists.

