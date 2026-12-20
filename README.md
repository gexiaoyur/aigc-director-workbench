# AIGC Director Workbench

[简体中文](README.zh-CN.md) · [Downloads](https://github.com/gexiaoyur/aigc-director-workbench/releases/latest) · [Format guide](docs/input-format.md) · [Architecture](docs/architecture.md) · [Changelog](CHANGELOG.md)

**Check Chinese storyboards before a shoot or a generation batch.** Find broken
shot numbers, missing actions, invalid dialogue continuations and words that
changed between the screenplay and the shot list. Export a printable report
or pipe structured diagnostics into another tool.

An offline, MIT-licensed core. No sign-in, API key, GPU or database is required.
This public package does not include the studio's private web app, models,
automation accounts, production footage or approval records.

![Two shots of a fictional lantern scene in the generated HTML report](docs/lantern-report.jpg)

## Try it in a minute

Download [the portable CLI](https://github.com/gexiaoyur/aigc-director-workbench/releases/download/v0.1.0/aigc-director-0.1.0.pyz).
Use Python 3.11 or newer. No installation is required:

```sh
python aigc-director-0.1.0.pyz --demo --html lantern.html
```

Open `lantern.html` in your browser. On Windows you can use `py -3.11` instead of
`python` if that is the installed interpreter. Prefer to see the result first?
[Download the actual example report](https://github.com/gexiaoyur/aigc-director-workbench/releases/download/v0.1.0/lantern.html).

## Install or run from source

Install the wheel from the release in a virtual environment:

```sh
python -m pip install ./aigc_director_workbench-0.1.0-py3-none-any.whl
aigc-director --version
aigc-director --demo --json
```

Alternatively, from a source checkout:

```sh
python -X utf8 workbench.py examples/lantern.txt --original examples/lantern-original.txt --html review.html
python -X utf8 -m aigc_director examples/lantern.json --json
python -X utf8 -m aigc_director examples/broken.txt
```

The last command intentionally returns 1: it reports a skipped shot number
and a continuation pointing forward. Exit 0 means structural checks passed,
not that a director approved the material. Exit 2 means invalid input or I/O.
Use a new report filename each time. **Reports can contain private dialogue.**

## How dialogue checks work

In the example, a single line starts on camera and ends off camera in shot 02.
With `--original`, the tool compares the combined words of each speaker in
order, including punctuation. Without it, only storyboard structure is checked.
It does not infer speakers, reorder dialogue or judge the story.
See the [input contract](docs/input-format.md) for exact limits.

```python
from aigc_director.cli import inspect_board

result = inspect_board("场景1：码头\n镜头01\n画面与动作：灯亮了。\n台词：无")
print(result["can_import"], result["shot_count"])  # True 1
```

## Library modules

- [Python domains](aigc_director/domain): production-stage dependencies, shot
  contracts, camera motion, asset versioning and dialogue locks. The optional
  typed models require Pydantic 2: `python -m pip install ".[models]"`.
- [Storyboard services](aigc_director/services): parsing, continuity, visual
  suggestion validation and shot-number utilities.
- [JavaScript modules](frontend/src/features): first/last frame separation,
  candidate dispatch, review records, archive scope and rough-cut selection.
  The modules target Node.js 22.12+ or a compatible host and use no npm dependencies.

## Verify and contribute

```sh
python -m pip install -r backend/requirements.txt
python -X utf8 tools/check.py
```

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Release checks](docs/releasing.md) · [MIT license](LICENSE)

The repository includes an optional [CI template](docs/ci.yml), not an active workflow.
No usage or adoption figures are claimed.
