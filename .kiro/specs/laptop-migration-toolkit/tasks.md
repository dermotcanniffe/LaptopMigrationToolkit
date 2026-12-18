# Implementation Plan: Laptop Migration Toolkit

## Overview

Build the Toolkit in TypeScript on Node.js with PowerShell Collectors and Restorers. Pure logic is built and property-tested first, then the PowerShell layer, then the API and Dashboard, then the Bootstrap Script. Optional tasks (marked with `*`) are tests.

## Tasks

- [x] 1. Set up the project
  - [x] 1.1 Scaffold the TypeScript project
    - Create `package.json`, `tsconfig.json`, Vitest, fast-check, ESLint, and the folder layout from the design
    - Add npm scripts for build, test, and start
    - _Requirements: 13.4_
  - [x] 1.2 Define shared types and schemas
    - Implement `MigrationItem`, `Manifest`, `Disposition`, `Category`, `RestoreStep` and related types with zod schemas
    - Add fast-check arbitraries for these types in `test/arbitraries`
    - _Requirements: 2.1, 3.1_

- [x] 2. Implement the Manifest Store
  - [x] 2.1 Implement serialize, parse, validate, and schema migration
    - Stable key order, LF line endings, field-path errors, migration chain, and newer-version refusal
    - Persist overrides and coverage decisions
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_
  - [x]* 2.2 Write property test for manifest round trip and stable serialization
    - **Property 1: Manifest round trip and stable serialization**
    - **Validates: Requirements 2.1, 2.6, 2.7**
  - [x]* 2.3 Write property test for invalid manifest rejection
    - **Property 2: Invalid Manifests are rejected with field paths**
    - **Validates: Requirements 2.2, 2.3**
  - [x]* 2.4 Write property test for schema migration
    - **Property 3: Older schemas migrate to a valid current Manifest**
    - **Validates: Requirements 2.4**

- [x] 3. Implement secrets handling
  - [x] 3.1 Implement Secret Bundle and redaction
    - `sealBundle` and `openBundle` with scrypt and AES-256-GCM, `BundleAuthError`, and `redact`
    - Strip Secret values from items before they reach the Manifest or logs
    - Write bundles only to a user-supplied path
    - _Requirements: 2.8, 6.2, 6.3, 6.4, 6.5, 6.6, 6.8_
  - [x]* 3.2 Write property test for secrets absent from Manifest and logs
    - **Property 4: Secret values never appear in Manifests or logs**
    - **Validates: Requirements 2.8, 6.2, 6.6**
  - [x]* 3.3 Write property test for Secret Bundle round trip and authentication
    - **Property 5: Secret Bundle round trip and authentication**
    - **Validates: Requirements 6.3, 6.5**

- [x] 4. Implement the Collector Runner and PowerShell Collectors
  - [x] 4.1 Implement the process wrapper and Collector Runner
    - Run enabled or selected Collectors, enforce timeouts, parse JSON, isolate failures, flag partial results when not elevated, and produce the per-Collector report
    - _Requirements: 1.1, 1.6, 1.7, 1.8, 1.9, 1.10, 13.1_
  - [x]* 4.2 Write property test for runner selection and isolation
    - **Property 6: Collector runner selection and isolation**
    - **Validates: Requirements 1.1, 1.7, 1.10**
  - [x] 4.3 Write package Collectors
    - Chocolatey, winget, Microsoft Store apps, registry-listed programs, npm global, pip global, and VS Code extensions, each with installed and available versions
    - _Requirements: 1.2, 4.1, 4.2_
  - [x] 4.4 Write Windows and network Collectors
    - Windows settings, environment variables, startup items, scheduled tasks, mapped drives, fonts, default applications, Wi-Fi profiles, adapters, proxy, VPN, and hosts file
    - Wi-Fi keys are emitted as Secret references only
    - _Requirements: 1.3, 1.4, 6.1_
  - [x] 4.5 Write Git, peripheral, and secrets Collectors
    - Repository state (remote, branch, dirty, unpushed, stashes), USB and Bluetooth devices with vendor and product identifiers, and Secret locations (SSH keys, token files)
    - _Requirements: 1.5, 6.1, 7.1, 8.1_
  - [ ]* 4.6 Write Pester tests for Collectors
    - Check output shape against the schema and statically scan for mutating cmdlets
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 8.1_

- [x] 5. Checkpoint
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Implement classification and Improvement Flags
  - [x] 6.1 Implement the Classifier and effective Disposition
    - Rule file loading, proposal with rationale, Override precedence, reset to proposal
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 5.6, 8.7_
  - [x] 6.2 Implement Improvement Flags and version policy
    - Newer version, multiple sources, unused for 180 days, default `latest` policy
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_
  - [x]* 6.3 Write property test for Classifier totality and determinism
    - **Property 7: Classifier is total and deterministic**
    - **Validates: Requirements 3.1, 3.2**
  - [x]* 6.4 Write property test for classification rules
    - **Property 8: Classification rules by item type**
    - **Validates: Requirements 3.4, 3.5, 3.6, 5.6, 8.7**
  - [x]* 6.5 Write property test for Overrides
    - **Property 9: Overrides take precedence and can be reset**
    - **Validates: Requirements 3.3, 3.8**
  - [x]* 6.6 Write property test for Improvement Flags
    - **Property 10: Improvement Flags match their conditions**
    - **Validates: Requirements 4.1, 4.2, 4.3**

- [x] 7. Implement catalogs, Settings Discovery, and peripherals
  - [x] 7.1 Implement Settings Catalog, Settings Discovery, and seed data
    - Load shipped and user catalogs, create items for existing locations, list candidate folders, save confirmed candidates to the user extension file
    - Seed `catalog/settings.yaml` with the user's common work applications
    - _Requirements: 5.1, 5.2, 5.3, 5.5, 5.7_
  - [x] 7.2 Implement Peripheral classification and Peripheral Catalog
    - Internal versus personal classification, catalog lookup creating companion software items, user notes and URLs for unknown devices
    - Seed `catalog/peripherals.yaml` with keyboard, trackball, and SpaceMouse entries
    - _Requirements: 8.2, 8.3, 8.5, 8.6, 8.8_
  - [x]* 7.3 Write property test for catalog item creation
    - **Property 12: Catalog creates items only for existing locations**
    - **Validates: Requirements 5.2**
  - [x]* 7.4 Write property test for Settings Discovery
    - **Property 13: Settings Discovery lists only recently modified folders**
    - **Validates: Requirements 5.3**
  - [x]* 7.5 Write property test for peripheral classes
    - **Property 16: Peripheral classes are exclusive**
    - **Validates: Requirements 8.2, 8.3**

- [x] 8. Implement coverage analysis
  - [x] 8.1 Implement repository risk and uncovered folder analysis
    - Risk flags, Drive root containment, folder sizes, and user decisions per uncovered folder
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_
  - [x]* 8.2 Write property test for repository risk flags
    - **Property 14: Repository risk flags**
    - **Validates: Requirements 7.2, 7.3**
  - [x]* 8.3 Write property test for uncovered folders
    - **Property 15: Uncovered folders**
    - **Validates: Requirements 7.4**

- [x] 9. Implement the Plan Builder and Restore Engine
  - [x] 9.1 Implement the Plan Builder
    - One step per Migrate or Reinstall Fresh item, dependency ordering, cycle reporting, manual checklist, command text per step, version policy, copy steps for uncovered folders
    - _Requirements: 4.5, 7.7, 10.1, 10.2, 10.3, 10.4, 10.5, 13.5_
  - [x]* 9.2 Write property test for default version policy
    - **Property 11: Default version policy is latest**
    - **Validates: Requirements 4.5**
  - [x]* 9.3 Write property test for plan contents
    - **Property 18: Plan contents match Dispositions**
    - **Validates: Requirements 10.1, 10.3, 10.4**
  - [x]* 9.4 Write property test for plan ordering and cycles
    - **Property 19: Plan ordering and cycle detection**
    - **Validates: Requirements 10.2, 10.5**
  - [x]* 9.5 Write property test for step command text
    - **Property 26: Every step shows its command**
    - **Validates: Requirements 13.5**
  - [x] 9.6 Implement the Restore Engine and PowerShell Restorers
    - Dry run, ordered execution, persisted run state, failure propagation, resume, pause, backup before overwrite, per-step log, admin prompt and decline
    - Restorers for Chocolatey, winget, npm, pip, VS Code extensions, settings copy, Wi-Fi import, environment variables, and Secret Bundle unpack
    - _Requirements: 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 13.2, 13.3_
  - [x]* 9.7 Write property test for dry run
    - **Property 20: Dry run changes nothing**
    - **Validates: Requirements 10.6**
  - [x]* 9.8 Write property test for step statuses and failure propagation
    - **Property 21: Step statuses and failure propagation**
    - **Validates: Requirements 10.7, 10.8**
  - [x]* 9.9 Write property test for resume
    - **Property 22: Resume skips succeeded steps**
    - **Validates: Requirements 10.9**
  - [x]* 9.10 Write property test for backup before overwrite
    - **Property 23: Backup before overwrite**
    - **Validates: Requirements 10.10**
  - [x]* 9.11 Write property test for step logging
    - **Property 24: One log entry per executed step**
    - **Validates: Requirements 10.12**

- [x] 10. Implement the Verifier
  - [x] 10.1 Implement verification and re-run selection
    - Present, missing, different, newer-version note, Manual checklist state, completion rule, missing-only re-run
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_
  - [x]* 10.2 Write property test for the Verifier report
    - **Property 25: Verifier report**
    - **Validates: Requirements 11.2, 11.3, 11.5, 11.6**

- [x] 11. Checkpoint
  - Ensure all tests pass, ask the user if questions arise.

- [x] 12. Implement the server and Dashboard
  - [x] 12.1 Implement the Fastify API
    - Loopback-only binding, routes from the design, local log folder, Windows 11 check with warning, no external network calls
    - _Requirements: 6.7, 9.1, 13.3, 13.4, 13.6_
  - [x] 12.2 Implement item aggregation and filtering
    - Counts per Disposition and Category, filter by Category, Disposition, Improvement Flag, and text search
    - _Requirements: 4.6, 9.3, 9.5_
  - [x]* 12.3 Write property test for aggregates and filters
    - **Property 17: Dashboard aggregates and filters**
    - **Validates: Requirements 9.3, 9.5, 4.6**
  - [x] 12.4 Build the React Dashboard
    - Overview, Items with detail panel and bulk edit, Coverage, Peripherals, Secrets, Plan and Run, Verify, and Collector failure display
    - Keyboard-only operation and semantic HTML
    - _Requirements: 4.4, 5.4, 7.6, 8.4, 9.2, 9.4, 9.6, 9.7, 9.8, 13.5_
  - [x]* 12.5 Write UI and server tests
    - Component tests with accessibility checks, and a test that the server binds only to the loopback address
    - _Requirements: 9.1, 9.2, 9.8_

- [x] 13. Write the Bootstrap Script
  - [x] 13.1 Implement `bootstrap/Bootstrap.ps1`
    - Check and install Chocolatey, Git, and Node.js when missing, stop on failure with the failed step, print the start command, safe to run repeatedly
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_
  - [x]* 13.2 Write Pester tests for the Bootstrap Script
    - Mock installs to check skip-if-present, stop-on-failure, and repeat runs
    - _Requirements: 12.2, 12.4, 12.5_

- [x] 14. Final checkpoint
  - Update the README with the audit, review, restore, and verify workflow
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked `*` are optional tests. Property tests use fast-check with at least 100 iterations.
- PowerShell Collectors and Restorers need a Windows 11 machine or VM to verify. Node logic is tested without Windows.
- Secret values must never be written to the Manifest, logs, or the Dashboard.

## Task Dependency Graph

```json
{
"waves": [
  { "id": 0, "tasks": ["1.1"] },
  { "id": 1, "tasks": ["1.2"] },
  { "id": 2, "tasks": ["2.1", "3.1", "4.1", "4.3", "4.4", "4.5", "6.1", "6.2", "7.1", "7.2", "8.1", "9.1", "10.1", "12.2", "13.1"] },
  { "id": 3, "tasks": ["2.2", "2.3", "2.4", "3.2", "3.3", "4.2", "4.6", "6.3", "6.4", "6.5", "6.6", "7.3", "7.4", "7.5", "8.2", "8.3", "9.2", "9.3", "9.4", "9.5", "9.6", "10.2", "12.1", "12.3", "13.2"] },
  { "id": 4, "tasks": ["5", "9.7", "9.8", "9.9", "9.10", "9.11", "12.4"] },
  { "id": 5, "tasks": ["11", "12.5"] },
  { "id": 6, "tasks": ["14"] }
]
}
```
