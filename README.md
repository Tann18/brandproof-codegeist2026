# BrandProof — Atlassian Codegeist 2026

Visual creative proofing, automated brand & legal compliance, and approved-asset library built natively on **Atlassian Forge**, **Forge SQL**, **Rovo**, and **Atlassian MCP**.

## Team Split
- **Track A (Tanmay):** `src/engine/`, `src/db/`, `src/resolvers/jiraResolvers.js`, `static/jira-ui/`
- **Track B (Ishita):** `src/confluence/`, `src/macro/`, `static/confluence-macro/`, `src/triggers/`, `src/rovo/`
- **Shared Contracts:** `src/contracts/types.js`, `src/db/schema.js`, `manifest.yml`

## Quick Start (Windows PowerShell)
```powershell
npm.cmd install
npm.cmd --prefix static/jira-ui install
npm.cmd run build:ui
npm.cmd test
```

## Forge Setup & Deploy
1. Login & register (once per team):
   ```powershell
   forge.cmd login
   forge.cmd register
   ```
2. Deploy & install to `development`:
   ```powershell
   forge.cmd deploy -e development
   forge.cmd install -e development
   ```
3. Ishita's isolated dev environment:
   ```powershell
   forge.cmd environments create -e ishita-dev
   forge.cmd deploy -e ishita-dev
   forge.cmd install -e ishita-dev
   ```
