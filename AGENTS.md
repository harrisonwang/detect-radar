# DetectRadar Agent Guidelines

Run `./scripts/verify.sh` before finishing.

## Judgment Calls Not Enforced by Tests
1. **Collaboration & safety**: Do not run `git commit`, `git push`, or modify live production DNS/infra unless asked. Do not add unrequested comments or docs. Call out cross-file, build, test, or live-behavior impacts immediately; ask before irreversible/high-impact forks.
2. **Fact-first restraint**: Base all copy, troubleshooting, and API docs strictly on actual repo code and measured outputs. Never overclaim or promise anti-ban / risk-control bypass.
3. **Doc sync**: When changing detection criteria, capabilities, or public APIs, ask whether to sync `/about/`, `client/public/llms.txt`, `client/public/llms-full.txt`, `client/public/en/llms-full.txt`, and `client/public/{,en/}SKILL.md`.
