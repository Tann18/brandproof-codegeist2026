# BrandProof — Atlassian Codegeist 2026

Visual creative proofing, automated brand & legal compliance, and approved-asset library built natively on **Atlassian Forge**, **Forge SQL**, **Rovo**, and **Atlassian MCP**.

- **Demo Video:** https://youtu.be/x5t8qNT3-4U

## Key Features
- **Live Confluence Rulebook (`Brand & Ad Guidelines`):** Parses approved hex colors, channel dimensions, minimum contrast ratios, banned legal phrases, and required disclaimers in real time.
- **BrandProof Studio (Jira Issue Panel):** Automated creative compliance audit, visual feedback pins, side-by-side & swipe-slider version comparison, independent Brand & Legal dual sign-off, and automatic approval reset when Jira attachments change.
- **BrandProof Campaign Gallery (Jira Project Page):** Centralized creative hub with status filters, **Brand Impact Graph** (live guideline diff + one-click Jira remediation tasks), and **What-If Guideline Simulator**.
- **Confluence Approved Assets Macro:** Forge SQL-backed gallery displaying only dual-approved creatives with search, channel filters, and direct Jira links.
- **Rovo Copilot & Atlassian MCP:** Natural-language compliance checks, guideline queries, dual-approved asset listing, and pending feedback pin inspection.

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
