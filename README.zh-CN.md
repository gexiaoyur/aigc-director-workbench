# AIGC 导演台 · 通用核心版

[English](README.md) · [版本下载](https://github.com/gexiaoyur/aigc-director-workbench/releases/latest) · [输入规范](docs/input-format.md) · [架构](docs/architecture.md) · [更新记录](CHANGELOG.md)

在拍摄或付费生成前，先检查中文分镜有没有跳号、漏动作、台词改字、画外接续指错镜头等问题。
结果可以在浏览器里看、打印，也可以导出 JSON 接入自己的制作工具。

全程本地运行，无需账号、API Key、显卡或数据库。这里开放的是通用检查工具和可复用代码，
不是完整的内部导演台；不含真实项目、私有 SKILL、模型权重、商业素材或生产审批权限。

![两镜虚构示例《灯亮之前》的实际预检页面](docs/lantern-report.jpg)

## 直接试用

只需 Python 3.11 或以上。下载 [免安装单文件](https://github.com/gexiaoyur/aigc-director-workbench/releases/download/v0.1.0/aigc-director-0.1.0.pyz)，在下载目录运行：

```sh
python aigc-director-0.1.0.pyz --demo --html lantern.html
```

双击生成的 `lantern.html`。Windows 若使用 Python 启动器，可把命令开头改为 `py -3.11`。
也可以直接[下载实际示例报告](https://github.com/gexiaoyur/aigc-director-workbench/releases/download/v0.1.0/lantern.html)。
导出的报告会含正文，请不要把真实项目报告作为公开反馈附件。

## 安装到虚拟环境

下载版本页的 wheel 文件，进入虚拟环境后运行：

```sh
python -m pip install ./aigc_director_workbench-0.1.0-py3-none-any.whl
aigc-director --version
aigc-director --demo --json
```

## 检查自己的分镜

从源码目录运行下列示例。也可把 `python -X utf8 workbench.py` 替换为已经安装的 `aigc-director`。

```sh
python -X utf8 workbench.py examples/lantern.txt --original examples/lantern-original.txt --html review.html
python -X utf8 workbench.py examples/lantern.json --aspect 9:16 --json
python -X utf8 workbench.py examples/broken.txt
```

- **分镜稿**：[文本](examples/lantern.txt)或 [JSON](examples/lantern.json)。场号、镜号从 1 开始，跨场不重置镜号。
- **原稿核对**：`--original` 接收[逐人台词原稿](examples/lantern-original.txt)。例子中一句话跨两镜，第二镜为画外续接。按说话人合并后逐字检查，标点也计数；不判断不同人物之间的发言先后、表演或剧情。
- **故障示例**：最后一条命令应返回 1，指出跳号和接续到后镜。0 代表预检通过，2 代表参数、格式或文件错误。已有文件不会被覆盖。
- **未传原稿**：只做分镜结构预检，报告会明确标注未对照。任何检查结果都不等于正式批准。

## 开发与维护

Python 的[镜头和资产模型](aigc_director/domain)可选安装 Pydantic 2。
[前端逻辑](frontend/src/features)提供首尾帧隔离、候选提交、审核记录、粗剪和归档校验等独立模块。
完整测试需要 Python 3.11+ 与 Node.js 22.12+，不需要配置生产服务。

```sh
python -m pip install -r backend/requirements.txt
python -X utf8 tools/check.py
```

[贡献指南](CONTRIBUTING.md) · [安全说明](SECURITY.md) · [发布步骤](docs/releasing.md) · [MIT 许可](LICENSE)

[自动检查模板](docs/ci.yml)供维护者自行启用，当前不自动运行 GitHub Actions。
