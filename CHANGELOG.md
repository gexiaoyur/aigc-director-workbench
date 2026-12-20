# Changelog

## 0.1.0 — 2026-12-21

First packaged public core release. Scope: offline preflight and reusable
workflow libraries, not the full studio product.

- Added a Python wheel, a portable Python zipapp, a built-in demo and a
  self-contained, printable HTML example with release checksums.
- Added speaker-by-speaker dialogue comparison for `--original`. Previously
  that option contributed to the fingerprint only. It can now return exit 1
  for a mismatch. Omit the option for structure-only validation.
- Added BOM handling for plain text, Chinese-number continuation checks,
  stricter JSON schema version checks and explicit non-approval status.
- Moved the Python modules from `backend.app` into `aigc_director`.
  The original `python workbench.py` command remains a compatible entry point.
- Added end-to-end CLI tests, JS import checks, documentation and a
  [GitHub Actions template](docs/ci.yml) that is not enabled automatically.

## Initial public snapshot — 2026-12-21

[Initial source commit](https://github.com/gexiaoyur/aigc-director-workbench/commit/a4fbd8a3017abf1f7b9a8f80a094d8ab51221568):
text/JSON parsing, HTML reports, production-stage and review helpers, and
fictional fixtures. Earlier private development is not represented as public history.
