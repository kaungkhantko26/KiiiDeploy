# KiiiDeploy guide
## First test (no terminal needed by the student)
Use a disposable local folder with only a simple index.html and no private files. Install VSIX from Extensions → … → Install from VSIX. Connect GitHub, type a unique repository name, choose public only if you intend to publish the website publicly, and review the file list. Select Publish & Deploy. A GitHub repository and Pages site are real external resources and require your approval. Check workflow logs if Actions is queued, failed, or awaiting organization/environment approval. Update a short line in index.html and press Update Website. Check the new commit and deployed site.
## Failure recovery
- Git unavailable: install from https://git-scm.com/downloads.
- OAuth/permission/rate-limit: reconnect or use the VS Code Accounts menu; verify GitHub repository / Actions / Pages permissions.
- Existing name: review and enable **Connect an existing repository**; never manually point conflicting local history at it.
- Git staged files or merge conflict: open Source Control, review existing changes and resolve safely before retrying.
- Push rejected: review upstream changes in Source Control and merge them; KiiiDeploy does not force-push.
- Build output missing: review actual package.json build script name and output directory; configure the project's base path.
- Pages unavailable: verify GitHub plan, repo visibility, policy and Pages settings. No backend server runs on Pages.
- If a workflow is pending or failed, open real Workflow logs. Stop monitoring does not cancel the workflow.
## VS Code Marketplace (optional)
After approval, create or verify publisher KaungKhantKo (the manifest publisher ID). Run the package workflow and use VS Code Marketplace publisher management to upload the verified VSIX. Never commit credentials. The official VSCE documentation covers supported authentication and releases.
