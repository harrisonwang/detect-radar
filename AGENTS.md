# DetectRadar Agent Guidelines

## Verification
Run `./scripts/verify.sh` before finishing (checks Astro types/build, SEO/snippet/terminology/deploy/module/macOS contracts, 375px/1440px zero-overflow, Go tests + `CGO_ENABLED=0` Linux build, crawler, and macOS Swift tests).

## Judgment Calls Not Enforced by Tests
1. **Collaboration & safety**: Do not run `git commit`, `git push`, or modify live production DNS/infra unless asked. Do not add unrequested comments or docs. Call out cross-file, build, test, or live-behavior impacts immediately; ask before irreversible/high-impact forks.
2. **Fact-first restraint**: Base all copy, troubleshooting, and API docs strictly on actual repo code and measured outputs. Never overclaim or promise anti-ban / risk-control bypass.
3. **Tool-first UI & page boundaries**: Keep the 5 core tool pages (`/`, `/dns-leak-test/`, `/webrtc-leak-test/`, `/ipv6-leak-test/`, `/split-routing-test/`) single-screen and tool-focused — never bolt on SEO essays, criteria tables, or FAQ blocks. Methodology lives in `/about/`; troubleshooting lives in bilingual `/guides/`. Hide unsupported UI buttons instead of rendering disabled placeholders.
4. **Review & doc sync**: Review core page changes in order: Technical SEO → GEO / AI Agent → troubleshooting loop → UI/UX. When changing detection criteria, capabilities, or public APIs, ask whether to sync `/about/`, `client/public/llms.txt`, `client/public/llms-full.txt`, `client/public/en/llms-full.txt`, and `client/public/{,en/}SKILL.md`.
