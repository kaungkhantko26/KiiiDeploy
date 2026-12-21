# Changelog
## 0.1.4 — Marketplace publisher correction
- Publisher ID is now KaungKhantKo, with display brand KiiiDev retained.
- Settings link follows the actual extension ID; the Marketplace README has no unavailable relative image URLs.
## 0.1.3 — Beginner-friendly publishing
- One clear confirmation with destination, visibility, selected safe files, ignored/sensitive exclusions and required setup.
- Optional Review files and Edit message actions; no routine Git file-selection or commit-message dialog.
- Preserve approval boundary and required Pages setup; ignored files stay local automatically.
## 0.1.2 — One-time GitHub authorization
- Connect GitHub grants publishing and workflow permissions together; reuse the same authorized session for Publish, Deploy and Update.
- Restore the selected account and scopes silently on reload; request new consent only for organization access, revoked authorization, or explicit account switching.
- Save unsaved files in the selected project only after explicit approval before reviewing a publication.
## 0.1.1 — Git ignore review correction
- Preserve exact Git ignore handling and test a real local push to a temporary bare repository.
- Normalize static base paths for root sites.
## 0.1.0 — Initial functional preview
- Native sidebar for GitHub account, workspace, repository and deployment.
- GitHub OAuth through VS Code; exact reviewed file publication and immutable commit check.
- Framework heuristics, secret scanning for working files and reachable history, safe Git checks.
- GitHub Pages provider, custom workflow generation, actual run polling, URLs and history.
- Local fixture tests and mocked GitHub API tests. Live authorized E2E pending.
