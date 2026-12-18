# DetectRadar Agent Guidelines

Run `./scripts/verify.sh` before finishing.

## Judgment Calls Not Enforced by Tests
1. **Collaboration & safety**: Do not run `git commit`, `git push`, or modify live production DNS/infra unless asked. Do not add unrequested comments or docs. Call out cross-file, build, test, or live-behavior impacts immediately; ask before irreversible/high-impact forks.
2. **Fact-first & compliance restraint**: Base all copy, troubleshooting, and API docs strictly on actual repo code and measured outputs. Stay strictly on objective diagnostics and legitimate local network/system fixes — never promise anti-ban / risk-control pass, never teach risk-control or anti-fraud evasion, and never speculate about third-party bans/CAPTCHAs as fear copy.
3. **Product & UI contracts**: Before modifying frontend UI, copy, symbols, or card layouts, read [PRODUCT.md](PRODUCT.md) (users, taxonomy, plain-language copy rules) and [DESIGN.md](DESIGN.md) (tokens, symbol semantics, traffic-light ban, IP formatting).
4. **Doc sync**: When changing detection criteria, capabilities, or public APIs, ask whether to sync `/about/`, `client/public/llms.txt`, `client/public/llms-full.txt`, `client/public/en/llms-full.txt`, and `client/public/{,en/}SKILL.md`.
