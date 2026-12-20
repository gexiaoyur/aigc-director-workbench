# Contributing / 参与开发

Use Python 3.11+ and Node.js 22.12+. Create an isolated environment and run
the same checks as the [optional CI template](docs/ci.yml):

```sh
python -m venv .venv
# POSIX: source .venv/bin/activate
# Windows PowerShell: .venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
python -X utf8 tools/check.py
```

The checks exercise Python models, real CLI subprocesses, JS module imports,
frontend helpers, document links and a synthetic two-shot report. No provider
account, network service, GPU or npm installation is needed for those tests
once the Python dependencies are installed.

## Before a pull request

1. Start with a minimal fictional input. Explain what you expected and what happened.
2. Keep dialogue text intact. A preflight result is not an editorial approval.
3. Add a regression test. Test the rejected case as well as the successful one.
4. Run the checks and include their results, OS and runtime versions in the PR.
5. Update both READMEs for changes to commands or behavior.

请用虚构台词和可复现步骤报告问题。提交前检查暂存区，不能包含未发布剧本、人物原图、
凭据、机器路径、日志、数据库或由真实项目生成的报告。安全问题见 [SECURITY](SECURITY.md)。

## Releases

See [the release procedure](docs/releasing.md). This repository does not
currently run GitHub Actions. Maintainers may review and install the template
separately; no workflow or account permission changes are part of installation.
