# Architecture and implementation plan
1. Native VS Code activity-bar webview, JSON message allowlist and CSP; use workspace selector.
2. VS Code GitHub authentication with scoped sessions; Octokit API client.
3. Inspect Git and workspace, detect frameworks, scan working files plus reachable committed history, review changes, validate remote/branch, stage exact approved files and push without force.
4. Provider abstraction; GitHub Pages custom workflow, explicit static compatibility, safe base-path arguments, verify Pages eligibility and deployment run. No backend emulation.
5. Update flow reuses safely configured workflow and validated remote; history stored locally per project.
6. No telemetry; reject secret findings, unsupported paths, large scans; report errors without tokens.
7. Strict typecheck and fixture tests; live GitHub E2E needs an approved disposable repository and signed-in VS Code.
8. VSIX and source ZIP, docs, automated packaging; no public publishing.

## Checklist
- [x] Project layout, branding and architecture
- [x] Implement and test sidebar
- [x] Implement and test GitHub authentication and repository client
- [x] Implement and test Git safety and scanner
- [x] Implement and test Pages workflow and monitor
- [x] Implement update/history and documentation
- [x] Typecheck and local fixture tests; packaging verified separately
- [ ] Native VS Code visual and install smoke tests across platforms
- [ ] Authorized live E2E (pending user approval)
