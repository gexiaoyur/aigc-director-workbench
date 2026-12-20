# AIGC Director Workbench · 导演台通用核心

A local-first toolkit for screenplay and storyboard preflight, shot continuity,
human review, and delivery tracking. This is the first public **core** release,
not the studio's private deployment or a hosted generation service.

把中文分镜稿转换成可核对的镜头表。工具会检查镜号是否连续、场景是否缺镜头、
动作是否缺失、台词能否识别说话人，以及画外台词能否正确接续前镜。
不会自动通过审核，也不调用任何模型。

## Quick start / 快速开始

Python 3.11+; the preview CLI uses only the standard library. No keys or database
are needed. Run from the repository root:

```sh
python -X utf8 workbench.py examples/lantern.txt --html lantern.html
python -X utf8 workbench.py examples/lantern.txt --json
```

Open `lantern.html` locally to review or print the shot list. The HTML has no
external assets or scripts. Use a **new** output filename each time; existing
files are not overwritten. Exit codes: 0 valid structure, 1 blocking issues,
2 invalid input or file error. A successful check is not creative approval.

将自己的 UTF-8 分镜文件作为第一个参数；如有独立剧本，可传
`--original script.txt`。用 `--aspect 9:16` 切换竖屏。输入须有「场景1」和
「镜头01」这样的独立标题，镜号全篇连续。也可输入结构化 JSON，见
[示例](examples/lantern.json)。正文和报告可能含创作内容，请保留在本机。

## Public modules / 开放模块

| Area | Source |
| --- | --- |
| Finished-script text and JSON parsers, shot lists and diagnostics | [Import preview](backend/app/services/finished_script_import_service.py) |
| 12 production stages and parallel dependency rules | [Stage definitions](backend/app/domain/stage_gate.py) |
| Camera motion, time of day, shot fields and dialogue locks | [Shot model](backend/app/domain/shot.py) |
| Asset versions, review decisions, identity views and provenance | [Asset models](backend/app/domain/assets.py) |
| Normalizing visual suggestions without silent dialogue replacement | [Storyboard contracts](backend/app/services/storyboard_visual_contract.py) |
| Source selection, first vs. last frames, job states and candidate dispatch | [Generation helpers](frontend/src/features/generations) |
| Media review, cut selection, archive scopes and delivery checks | [Review](frontend/src/features/history) · [Pipeline](frontend/src/features/pipeline) |

The Python models and JavaScript modules are reusable library code. The CLI
covers import and review reports; it does not run production batches, provide
a complete web UI, or connect to a running studio. Project-specific recovery
rules, credentials, private skills, footage, model weights, and production
data are deliberately not distributed.

## Development

Use a virtual environment for the optional Pydantic model checks. The JS
modules run as ES modules with Node.js 22.12+ and have no npm dependencies.

```sh
python -m pip install -r backend/requirements.txt
python -X utf8 -m unittest discover -s tests
npm test
```

Contributions are welcome. For parsing bugs, include a minimal **fictional**
storyboard and the expected diagnostic. Do not attach private scripts,
account information, generated media, API keys, logs or database exports.

## License

[MIT](LICENSE). The license covers this repository's code and examples,
not any external service, model, or user-supplied material.
