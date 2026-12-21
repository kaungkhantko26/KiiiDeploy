# Security policy
## Supported releases
0.1.x is a preview. Report security issues privately to the maintainer through an established personal contact channel; do not post credentials, customer code, tokens, or exploit details publicly. Include version and a minimal sanitized reproduction. If a credential was exposed, rotate it immediately.
## Threat boundaries
The VS Code extension host is privileged. Run only in a trusted workspace. KiiiDeploy verifies exact GitHub destination, previews files and uses a separate non-persisted token header. The scanner is best effort and intentionally blocks uncertain tracked history. It does not inspect all possible encodings or proprietary binary formats, and cannot prove absence of secrets. GitHub workflows may execute user-approved project scripts remotely; review repository Actions permissions. Marketplace distribution and live integration testing are pending explicit approval.
