# LaptopMigrationToolkit

Audit a Windows laptop, decide what to do with each item, and rebuild it on a new laptop. The Toolkit runs PowerShell collectors to inventory software, settings, network configuration, Git repositories, peripherals and secret locations. You review the result in a local Dashboard, then restore onto the new machine and verify.

## Prerequisites

- Windows 11
- Node.js LTS (20 or later)
- PowerShell (the version that ships with Windows 11 is enough)
- Behind a corporate TLS-inspecting proxy, `npm install` or tool downloads may fail with certificate errors. Setting `NODE_OPTIONS=--use-system-ca` may be needed.

## Setting up a new laptop

Run `bootstrap/Bootstrap.ps1` in PowerShell. It checks for Chocolatey, Git and Node.js, installs any that are missing, stops and names the failed step if one fails, and prints the command to start the Toolkit. It is safe to run repeatedly.

```powershell
powershell -ExecutionPolicy Bypass -File .\bootstrap\Bootstrap.ps1
```

## Install, build, start

```powershell
npm install
npm run build
npm start
```

The Dashboard listens on `http://127.0.0.1:3737`. Set `LMT_PORT` to change the port and `LMT_MANIFEST` to set the Manifest file path.

Other scripts: `npm test` (full test suite) and `npm run lint`.

## Workflow

1. **Audit.** On the old laptop, run the collectors from the Dashboard. Run elevated for complete results; otherwise some results are flagged as partial.
2. **Review.** Check each item's proposed Disposition (with its rationale) and override it where you disagree. Use the Settings discovery view to confirm settings locations for applications that are not in the Settings Catalog. Look at Improvement Flags (newer version, multiple sources, unused for 180 days), the Coverage view for repositories and folders not covered by anything, and the Peripherals view.
3. **Export.** Save the Manifest, export the payload files (settings, fonts, hosts, registry keys) to a folder you choose, and export the Secret Bundle to a path you choose. The Secret Bundle is encrypted with a passphrase (scrypt and AES-256-GCM).
4. **Restore.** On the new laptop, load the Manifest, build the plan and do a **dry run first**. It shows every step and its command without changing anything. Then run for real, giving the payload folder and the Secret Bundle path and passphrase. The bundle is decrypted to a temporary file under data/ for the run only, and deleted when it ends. Runs can be paused and resumed, existing files are backed up before they are overwritten, and each step is logged.
5. **Verify.** The Verifier reports each item as present, missing or different, notes newer versions, and tracks the manual checklist. Use **Re-run only the missing items** to run just the restore steps for what is missing, then verify again.

## Catalogs

- `catalog/` holds the shipped catalogs and rules: `rules.yaml` (classification), `settings.yaml` (application settings locations) and `peripherals.yaml` (known devices and companion software).
- `catalog.user/` holds your own additions, such as settings locations confirmed through Settings Discovery. Keep your edits there so updates to `catalog/` do not overwrite them.

## Privacy

- The server binds to the loopback address (127.0.0.1) only.
- Nothing is uploaded. The Toolkit makes no external network calls itself.
- The Manifest holds no secret values, only references to where secrets live. It still describes your machine (software, repositories, network names), so keep it in a private repository.
- The Secret Bundle is written only to a path you supply. Store it separately from the Manifest.

## Known limitations

- Wi-Fi keys are not exportable by the secrets export yet.
- The payload folder is not populated by the server.
- There is no "re-run missing" button in the Dashboard.
- There is no Settings Discovery confirm UI.
- Peripheral catalog companion items are not created during audit.
- The optional property tests and Pester tests have not been written.
- The PowerShell layer has been verified only by running the collectors on one machine.
