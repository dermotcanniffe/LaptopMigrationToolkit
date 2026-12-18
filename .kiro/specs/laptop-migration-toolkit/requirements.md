# Requirements Document

## Introduction

The Laptop Migration Toolkit helps a single Windows 11 user move from one work laptop to another (Windows 11 to Windows 11) without manually reconstructing the old configuration. No single tool covers everything, so the Toolkit audits the Source Device, records what it finds in a Manifest, decides with the user what should be migrated, reinstalled fresh, skipped, or handled manually, and then guides or performs the restore on the Target Device.

The Toolkit is a local Node.js application with a browser-based Dashboard. PowerShell Collectors and Restorers do the Windows-specific work underneath. It assumes that Git repositories live on GitHub, that many personal folders are in Google Drive, and that Chocolatey manages most developer software. It also accepts that other software, settings, and devices exist outside those channels.

A core goal is room for improvement. The Toolkit must not force an exact replica of the old machine. It must flag items that are outdated, superseded, or no longer needed, so the user can adopt better choices on the new device.

## Glossary

- **Toolkit**: The whole system described here, made up of the Audit Scanner, Manifest Store, Classifier, Dashboard, Plan Builder, Restore Engine, and Verifier.
- **Source Device**: The laptop being replaced.
- **Target Device**: The new laptop.
- **Audit Scanner**: The component that runs Collectors on the Source Device and produces an Inventory.
- **Collector**: A read-only PowerShell script that inspects one category of the Source Device and emits structured JSON.
- **Inventory**: The set of Migration Items produced by one audit run.
- **Migration Item**: One discrete thing that may need migrating, such as an installed package, a settings file, a Wi-Fi profile, a repository, or a USB peripheral.
- **Category**: A grouping of Migration Items. The categories are Packages, Applications, Application Settings, Windows Settings, Network, Peripherals, Developer Environment, Data Locations, and Secrets.
- **Package Source**: A channel through which software is installed, such as Chocolatey, winget, Microsoft Store (Appx), npm global, pip global, VS Code extensions, or a registry-listed installer.
- **Manifest**: The versioned JSON document that stores the Inventory, the Dispositions, and the user's decisions.
- **Manifest Store**: The component that reads, writes, validates, and versions Manifests.
- **Disposition**: The decision for a Migration Item. One of Migrate, Reinstall Fresh, Skip, or Manual.
- **Classifier**: The component that proposes a Disposition and a rationale for each Migration Item using rules.
- **Override**: A Disposition the user sets explicitly. An Override always takes precedence over a Classifier proposal.
- **Improvement Flag**: A marker on a Migration Item showing that a newer version, a replacement, or a cleanup opportunity exists.
- **Dashboard**: The local browser UI served by the Toolkit.
- **Settings Catalog**: A maintained data file that maps known applications to the file, folder, or registry locations where they store settings.
- **Settings Discovery**: A heuristic scan that finds likely settings locations for applications that are not in the Settings Catalog.
- **Peripheral**: A USB or Bluetooth device attached to or paired with the Source Device.
- **Personal Peripheral**: A Peripheral the user owns outside the laptop, such as a keyboard, trackball, or SpaceMouse.
- **Internal Device**: A device that is part of the laptop hardware, such as its built-in camera, chipset, or touchpad.
- **Peripheral Catalog**: A maintained data file that maps known Personal Peripherals, by vendor and product identifier, to their companion software and settings locations.
- **Secret**: Sensitive data such as Wi-Fi keys, SSH keys, API tokens, and credential files.
- **Secret Bundle**: An encrypted archive that holds Secrets for transfer.
- **Coverage Report**: A report of which folders on the Source Device are protected by Git or Google Drive and which are not.
- **Restore Plan**: An ordered, dependency-aware list of Restore Steps derived from the Manifest.
- **Restore Step**: One action in the Restore Plan, either automated or manual.
- **Restore Engine**: The component that executes Restore Steps on the Target Device.
- **Verifier**: The component that compares the Target Device with the Manifest after restore.
- **Bootstrap Script**: A PowerShell script that prepares a fresh Target Device with the minimum tools needed to run the Toolkit.

## Requirements

### Requirement 1: Audit the Source Device

**User Story:** As a user, I want an automated scan of my current laptop, so that I do not rely on memory to know what I have installed and configured.

#### Acceptance Criteria

1. WHEN the user starts an audit, THE Audit Scanner SHALL run every enabled Collector against the Source Device.
2. THE Audit Scanner SHALL include Collectors for Chocolatey, winget, Microsoft Store apps, registry-listed installed programs, npm global packages, pip global packages, and VS Code extensions.
3. THE Audit Scanner SHALL include Collectors for Windows settings, environment variables, startup items, scheduled tasks, mapped drives, fonts, and default applications.
4. THE Audit Scanner SHALL include Collectors for Wi-Fi profiles, network adapter settings, proxy settings, VPN profiles, and hosts file entries.
5. THE Audit Scanner SHALL include a Collector for Git repositories on local drives.
6. THE Collectors SHALL read the Source Device without modifying it.
7. IF a Collector fails, THEN THE Audit Scanner SHALL record the failure with its error message and continue running the remaining Collectors.
8. WHEN an audit completes, THE Audit Scanner SHALL report per Collector the item count, duration, and success or failure.
9. WHERE a Collector requires administrator rights for full results, THE Audit Scanner SHALL record a partial-result warning when the Toolkit is not elevated instead of failing.
10. WHEN the user selects a single Collector, THE Audit Scanner SHALL run only that Collector.

### Requirement 2: Store the Manifest

**User Story:** As a user, I want one versioned, readable record of my audit and decisions, so that I can review it, keep it safely, and reuse it on the new laptop.

#### Acceptance Criteria

1. THE Manifest Store SHALL write the Manifest as JSON that includes a schema version, a creation timestamp, and Source Device identification.
2. WHEN the Manifest Store reads a Manifest, THE Manifest Store SHALL validate it against the schema for its schema version.
3. IF a Manifest fails validation, THEN THE Manifest Store SHALL reject it and report each invalid field path.
4. WHEN the Manifest Store reads a Manifest with an older supported schema version, THE Manifest Store SHALL migrate it to the current schema version.
5. IF a Manifest has a schema version newer than the Toolkit supports, THEN THE Manifest Store SHALL refuse to load it and state the required Toolkit version.
6. THE Manifest Store SHALL write Manifest content in a stable key order so that two Manifests with the same content produce identical files.
7. WHEN a user decision changes, THE Manifest Store SHALL persist the change to the Manifest.
8. THE Manifest Store SHALL NOT write the value of any Secret into the Manifest.

### Requirement 3: Classify and Decide Dispositions

**User Story:** As a user, I want the Toolkit to propose what to migrate and what to leave behind, so that I can make quick decisions and still stay in control.

#### Acceptance Criteria

1. WHEN an Inventory is available, THE Classifier SHALL propose a Disposition and a rationale for every Migration Item.
2. WHEN the same Inventory and rule set are classified more than once, THE Classifier SHALL produce identical proposals.
3. WHERE the user has set an Override for a Migration Item, THE Classifier SHALL keep the Override instead of the proposal.
4. THE Classifier SHALL propose Reinstall Fresh for software that a Package Source can install and Migrate for user-created settings and files.
5. THE Classifier SHALL propose Skip for Internal Device drivers and for Migration Items identified as temporary or cache data.
6. THE Classifier SHALL propose Manual for Migration Items that no Restore Engine action can restore.
7. WHEN the user changes a Disposition, THE Toolkit SHALL record it as an Override.
8. WHEN the user selects "reset to proposal" on a Migration Item, THE Toolkit SHALL remove its Override.

### Requirement 4: Support Improvement Over Replication

**User Story:** As a user, I want the Toolkit to point out better options on the new laptop, so that I do not copy outdated choices by default.

#### Acceptance Criteria

1. WHEN a Package Source reports a newer available version for a Migration Item, THE Toolkit SHALL attach an Improvement Flag that names the installed and available versions.
2. WHERE a Migration Item is listed under more than one Package Source, THE Toolkit SHALL attach an Improvement Flag that names each source.
3. WHEN usage data shows that an installed application has not been launched in the last 180 days, THE Toolkit SHALL attach an Improvement Flag suggesting removal.
4. WHERE a Migration Item has an Improvement Flag, THE Dashboard SHALL let the user choose between restoring the same version, restoring the latest version, or skipping the item.
5. WHEN the user does not choose a version policy, THE Restore Plan SHALL use the latest available version for Reinstall Fresh items.
6. THE Dashboard SHALL let the user filter Migration Items to those with an Improvement Flag.

### Requirement 5: Locate Application Settings

**User Story:** As a user, I want to know where my work applications keep their settings, so that I can carry across the ones that matter.

#### Acceptance Criteria

1. THE Settings Catalog SHALL map each known application to its settings locations and state whether each location is safe to copy between devices.
2. WHEN the Audit Scanner finds an installed application that exists in the Settings Catalog, THE Toolkit SHALL create Application Settings Migration Items for each catalogued location that exists on the Source Device.
3. WHEN the Audit Scanner finds an installed application that is not in the Settings Catalog, THE Settings Discovery SHALL list candidate locations under the user profile application data folders that were modified after the application's install date.
4. THE Dashboard SHALL label Settings Discovery results as unverified candidates.
5. WHEN the user confirms a candidate location, THE Toolkit SHALL record it in a user-owned Settings Catalog extension file.
6. IF a catalogued location is marked unsafe to copy, THEN THE Classifier SHALL propose Manual for it and include the reason in its rationale.
7. THE Settings Catalog SHALL be stored as a data file that can be edited without changing Toolkit code.

### Requirement 6: Handle Secrets Safely

**User Story:** As a user, I want sensitive data handled separately and protected, so that migrating does not leak credentials.

#### Acceptance Criteria

1. THE Toolkit SHALL identify Wi-Fi keys, SSH keys, credential files, and token-bearing configuration files as Secrets.
2. THE Manifest SHALL record each Secret by name, type, and source path without recording its value.
3. WHEN the user exports Secrets, THE Toolkit SHALL write them to a Secret Bundle encrypted with a user-supplied passphrase.
4. THE Toolkit SHALL write a Secret Bundle only to a destination path chosen by the user.
5. IF the user supplies a wrong passphrase when opening a Secret Bundle, THEN THE Toolkit SHALL report failure and write nothing to the Target Device.
6. THE Toolkit SHALL NOT write Secret values to logs, the Dashboard, or any unencrypted file.
7. THE Toolkit SHALL NOT transmit any Inventory, Manifest, or Secret over the network.
8. IF a Secret cannot be exported because the operating system protects it, THEN THE Toolkit SHALL mark the Migration Item as Manual and explain how to re-create it.

### Requirement 7: Report Data and Repository Coverage

**User Story:** As a user, I want to know which data is already safe in GitHub or Google Drive and which is not, so that nothing is lost when the old laptop is wiped.

#### Acceptance Criteria

1. WHEN the Git repositories Collector runs, THE Toolkit SHALL report for each repository its remote URL, current branch, uncommitted changes, unpushed commits, and stashes.
2. IF a repository has uncommitted changes, unpushed commits, or stashes, THEN THE Coverage Report SHALL flag it as at risk.
3. IF a repository has no configured remote, THEN THE Coverage Report SHALL flag it as at risk.
4. WHEN the user supplies the local Google Drive sync root path, THE Coverage Report SHALL list user-profile folders that are inside neither a Git repository with no risk flags nor the Google Drive sync root.
5. THE Coverage Report SHALL show the total size of each uncovered folder.
6. THE Coverage Report SHALL let the user mark an uncovered folder as Migrate, Skip, or Already Backed Up Elsewhere.
7. WHERE the user chooses Migrate for an uncovered folder, THE Restore Plan SHALL include a copy step to a destination the user selects.

### Requirement 8: Handle Peripherals

**User Story:** As a user, I want my personal USB and Bluetooth devices and their software noted, so that my keyboard, trackball, and SpaceMouse work properly on the new laptop.

#### Acceptance Criteria

1. THE Audit Scanner SHALL include a Collector that lists current and previously connected USB and Bluetooth devices with vendor and product identifiers.
2. THE Classifier SHALL mark a Peripheral as an Internal Device when its identifiers match the laptop's built-in hardware.
3. THE Classifier SHALL mark every other Peripheral as a Personal Peripheral.
4. THE Dashboard SHALL list Personal Peripherals separately from Internal Devices.
5. WHERE a Personal Peripheral matches an entry in a Peripheral Catalog, THE Toolkit SHALL create Migration Items for its companion software and its settings locations.
6. WHERE a Personal Peripheral has no entry in the Peripheral Catalog, THE Dashboard SHALL let the user attach a note, a driver or software download URL, and a Disposition.
7. THE Classifier SHALL propose Skip for Internal Device drivers.
8. THE Toolkit SHALL store the Peripheral Catalog as a data file that can be edited without changing Toolkit code.

### Requirement 9: Present Findings in the Dashboard

**User Story:** As a user, I want a visual overview of what was found and what will happen, so that I can review decisions quickly.

#### Acceptance Criteria

1. WHEN the user starts the Toolkit, THE Toolkit SHALL serve the Dashboard on the loopback address only.
2. THE Dashboard SHALL list Migration Items grouped by Category with name, Disposition, rationale, and restore method.
3. THE Dashboard SHALL show counts of items per Disposition and per Category.
4. WHEN the user selects a Migration Item, THE Dashboard SHALL show its details, source, Improvement Flags, and the Restore Steps that will act on it.
5. THE Dashboard SHALL let the user filter Migration Items by Category, Disposition, Improvement Flag, and free-text search.
6. THE Dashboard SHALL let the user change the Disposition of one or many Migration Items.
7. THE Dashboard SHALL show Collector failures and partial-result warnings from the latest audit.
8. THE Dashboard SHALL be usable by keyboard alone.

### Requirement 10: Build and Run the Restore Plan

**User Story:** As a user, I want a clear, safe, ordered restore on the new laptop, so that setup is fast and repeatable.

#### Acceptance Criteria

1. WHEN the user requests a Restore Plan, THE Plan Builder SHALL produce one Restore Step for each Migration Item whose Disposition is Migrate or Reinstall Fresh.
2. THE Plan Builder SHALL order Restore Steps so that every step follows the steps it depends on.
3. THE Plan Builder SHALL NOT produce Restore Steps for Migration Items whose Disposition is Skip.
4. THE Plan Builder SHALL produce a manual checklist entry, with instructions, for each Migration Item whose Disposition is Manual.
5. IF the dependencies among Restore Steps contain a cycle, THEN THE Plan Builder SHALL report the items in the cycle and produce no plan.
6. WHEN the user starts a dry run, THE Restore Engine SHALL report what each Restore Step would do and change nothing on the Target Device.
7. WHEN the user runs the Restore Plan, THE Restore Engine SHALL execute Restore Steps in order and record the status of each step as pending, succeeded, failed, or skipped.
8. IF a Restore Step fails, THEN THE Restore Engine SHALL record the error, continue with steps that do not depend on it, and mark dependent steps as skipped.
9. WHEN the Restore Plan is run again after a partial run, THE Restore Engine SHALL skip steps already recorded as succeeded.
10. WHEN a Restore Step would overwrite an existing file or setting on the Target Device, THE Restore Engine SHALL create a backup of the existing content before overwriting it.
11. WHEN the user chooses to pause, THE Restore Engine SHALL stop after the current Restore Step finishes.
12. THE Restore Engine SHALL record a log of every executed Restore Step with timestamp and outcome.

### Requirement 11: Verify the Target Device

**User Story:** As a user, I want confirmation that the new laptop matches my decisions, so that I find gaps before I wipe the old one.

#### Acceptance Criteria

1. WHEN the user starts verification, THE Verifier SHALL run the Collectors on the Target Device and compare the results with the Manifest.
2. THE Verifier SHALL report each Migrate or Reinstall Fresh item as present, missing, or different.
3. WHEN a Reinstall Fresh item has a newer version than the Manifest records, THE Verifier SHALL report it as present and note the version difference.
4. THE Verifier SHALL list each Manual item with its checklist state.
5. WHEN every Migrate and Reinstall Fresh item is present and every Manual item is checked off, THE Verifier SHALL report the migration as complete.
6. WHEN verification finds missing items, THE Verifier SHALL offer to re-run the Restore Plan for only those items.

### Requirement 12: Bootstrap the Target Device

**User Story:** As a user, I want a minimal first step on a bare new laptop, so that I can reach the Toolkit quickly.

#### Acceptance Criteria

1. THE Bootstrap Script SHALL install the minimum prerequisites for the Toolkit, namely Chocolatey, Git, and Node.js.
2. WHEN the Bootstrap Script finds a prerequisite already installed, THE Bootstrap Script SHALL skip its installation.
3. WHEN the Bootstrap Script completes, THE Bootstrap Script SHALL print the command to start the Toolkit.
4. IF a prerequisite installation fails, THEN THE Bootstrap Script SHALL stop and print the failed step.
5. THE Bootstrap Script SHALL be runnable more than once without changing a correctly configured Target Device.

### Requirement 13: Operate Safely and Transparently

**User Story:** As a user, I want the Toolkit to be safe to run on a work laptop, so that I do not break the old device or leak corporate data.

#### Acceptance Criteria

1. THE Toolkit SHALL run audits without requiring administrator rights.
2. WHERE an action requires administrator rights, THE Toolkit SHALL tell the user before running it and let the user decline.
3. THE Toolkit SHALL write a log of each audit and restore run to a local log folder.
4. THE Toolkit SHALL NOT upload any data to any external service.
5. WHEN the user opens a Migration Item, THE Dashboard SHALL show the exact PowerShell command or file operation that its Restore Step runs.
6. IF the Toolkit is run on an operating system other than Windows 11, THEN THE Toolkit SHALL warn the user that results are unsupported.
