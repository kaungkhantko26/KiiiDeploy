# KiiiDeploy

**From code to live website in one click.**  
A VS Code extension by Kaung Khant Ko / KiiiDev for students and beginner developers. Publish approved files to GitHub and deploy compatible static websites through GitHub Pages without typing Git commands.

## Install
1. Open VS Code 1.96 or newer with Git installed.
2. [Download the public preview VSIX](https://github.com/kaungkhantko26/KiiiDeploy/releases/download/v0.1.4/KiiiDeploy-0.1.4.vsix) from the [GitHub release](https://github.com/kaungkhantko26/KiiiDeploy/releases/tag/v0.1.4), then open the Extensions panel, select **… → Install from VSIX…**, and choose `KiiiDeploy-0.1.4.vsix`.
3. Select the KiiiDeploy icon in the Activity Bar. Open a local project folder and trust it only if you know its contents.

## Publish and deploy
1. Choose **Connect GitHub**; authorize through VS Code's built-in GitHub account flow. Authorize repository and workflow scopes once at Connect GitHub. The extension reuses the same session for Publish, Deploy and Update, restoring it silently when VS Code restarts. Organization listing may ask for additional access once; reconnect only if authorization expires or is revoked.
2. Review framework detection, repository owner/name, visibility (private by default) and current branch. Existing remotes are never overwritten.
3. Choose **Publish to GitHub**, **Deploy Website**, or **Publish & Deploy**. Confirm a static output directory and build script if applicable. A script name is a package.json script, not a terminal command.
4. Confirm the simple publication summary. Safe project changes and required setup are selected automatically; local-only and sensitive files stay excluded. Optionally choose Review files to change the selection or Edit message to customize the generated commit message. Approve the exact repository and visibility before anything is published.
5. See progress from Git/GitHub. GitHub Pages is enabled with a dedicated workflow and its actual run is monitored. On success the Pages URL is shown, with a reachability result if available.
6. Make local changes, then use **Update Website** to review, commit, push and deploy.

**No backend support on Pages:** Python/Flask/FastAPI/Django/PHP/Node servers and SSR apps need an appropriate backend host. KiiiDeploy detects them but does not advertise unimplemented providers. Next.js needs `output: 'export'`; SvelteKit needs adapter-static; custom frameworks need a compatible static export and the correct base path. Vite, Angular and Astro receive a Pages base-path argument. Other build systems must be configured by the developer. Package managers use the detected npm/pnpm/Yarn lockfile where available; unusual package manager versions or build commands may need adjustment.

## Controls
- **Publish to GitHub**: review and push files without changing the deployment configuration.
- **Deploy Website**: configure Pages on an existing published default branch.
- **Publish & Deploy**: create/connect, review, push, configure Pages and monitor.
- **Update Website**: reuse the configured workflow and review changes; no automatic local commits.
- **Workflow logs** opens the real GitHub Actions run. **Stop monitoring** only stops polling; it does not cancel a workflow already running on GitHub.
- **Copy Website URL**, **Open Repository**, **Open Live Website** use verified result links.
- **Disconnect** removes the extension's local session preference. To sign out globally or revoke authorization use the VS Code **Accounts** menu or GitHub account settings.
- Use **Choose project** for multi-root workspaces and **Advanced settings** to review static build options. Use **Settings · About** for extension settings or the Marketplace/extension details view.

## Security
No telemetry or backend server. Tokens stay in VS Code's in-memory authentication session; Git receives a short-lived HTTPS authorization header through its process environment only. No token goes into project files, arguments, webview or logs. Private is the default repository visibility. Pages websites may be publicly accessible even when the source repo is private; explicitly review this before deploying.

Secret scanning is conservative and cannot guarantee a repository is secret-free. Potentially sensitive untracked files are excluded; flagged tracked or committed history blocks publication. The review scans up to 10 MB/file and 200 reachable commits, with additional file/history limits. Large or unscannable histories are blocked. Symlinks, local databases, keys, credentials and generated dependency folders are not automatically published. Review exclusions, use a dedicated secret scanner, and rotate previously exposed credentials. Existing staged changes, conflicts, detached HEADs, remote divergence or workflow conflicts are blocked. KiiiDeploy does not force push, overwrite remotes, discard local work, automatically merge or rewrite history. New .gitignore and managed workflow files are shown before approval. A newly created repository or a local commit is preserved if a subsequent step fails; review the state before retrying.

GitHub Actions can run project build scripts after you approve deployment or push to a configured branch. Local builds are not executed automatically by KiiiDeploy. Use trusted repositories and restrict Actions/Pages permissions.

## Requirements & current release
Version 0.1.4 is a **functional preview**, not yet certified production-ready. TypeScript checks, local Git fixtures including a committed push to a disposable bare repository, detection/scanning tests, workflow generation and mocked Octokit integration tests pass. Actual GitHub OAuth, live repository creation and public Pages deployment have not been run against an owner-approved test repository yet. Native VS Code UI and installation on Mac, Windows and Linux require manual acceptance testing. GitHub Pages can be unavailable for a given repository/account plan or organization policy. The extension reports the actual API error and does not fake deployment success.

See the packaged user guide, security policy, privacy policy, implementation plan and changelog in the source bundle.

## Develop and package
`npm ci` → `npm run typecheck` → `npm test` → `npm run package`.  
For local extension debugging, open the source folder and press F5 using the supplied Extension Development Host launch configuration. For Marketplace publishing, first register/verify the publisher identifier KaungKhantKo on the Visual Studio Marketplace, confirm the license/description and use the official VSCE publishing workflow. Do not embed a credential or commit a publishing token. Official instructions: https://code.visualstudio.com/api/working-with-extensions/publishing-extension.

Marketplace availability is separate from GitHub releases. The extension identifier is `KaungKhantKo.kiiideploy`; once available there, install it from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=KaungKhantKo.kiiideploy) for standard automatic updates. The included GitHub Actions workflow builds, tests and uploads an installable VSIX as a workflow artifact, without automatically publishing it.

MIT © 2026 Kaung Khant Ko / KiiiDev.
