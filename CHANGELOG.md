# Changelog

## 0.1.1 — 2026-12-15

### Added

- Tests for the custom-agent trust gate: a custom agent cannot run until you confirm its command,
  Cancel neither runs nor trusts it, and a trusted agent is remembered.
- CI now runs the frontend tests and `npm audit` for production dependencies.
- Dependabot, issue forms, a pull request template and `SECURITY.md`.

### Fixed

- Updated Vite and its dependencies to clear five `npm audit` advisories (three high). They affect
  the dev server, not the shipped installer.

## 0.1.0

First Windows build: multi-tab terminal, agents, Git and GitHub, remote control.
