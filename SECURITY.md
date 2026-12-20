# Security / 安全说明

Security fixes target the latest public release. The offline CLI needs no API
keys and starts no HTTP service. The HTML report escapes input and embeds its
styles; it does not load remote assets, run scripts or approve jobs.

**Reports are not anonymized.** The JSON preview includes source blocks, and
HTML may contain dialogue, names and production directions. Keep both local.
Use fictional samples in issues. Never paste secrets, private scripts or raw logs.

For a security issue, use GitHub private vulnerability reporting if it is
available for this repository. Otherwise open a minimal issue asking the
maintainer for a private channel. Do not include exploit steps, private data
or vulnerable input in a public issue. Once a private channel is agreed,
provide the affected release, environment and a minimal synthetic reproducer.

本地预检无需联网。导出的分镜表和 JSON 不是脱敏副本，请勿上传真实剧本或客户资料。
安全问题请优先私下报告；若没有私密报告入口，只公开请求联系渠道，不要公开敏感细节。
