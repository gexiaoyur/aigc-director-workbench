"""Local-only entry point for the public director workbench core."""
import argparse
from html import escape
import json
from pathlib import Path
import sys

from backend.app.domain.stage_gate import STAGES, direct_dependencies
from backend.app.services.finished_script_import_service import FinishedImportError, preview


def inspect_board(storyboard, original=None, aspect="16:9"):
    # For standalone checks, the same document is both input and source.
    # This is a preview, never an approval or a database import.
    return preview({
        "original_text": storyboard if original is None else original,
        "storyboard_text": storyboard,
        "aspect_ratio": aspect,
    })


def report(board):
    def field(title, value):
        return f"<dt>{title}</dt><dd>{escape(value)}</dd>"

    title = escape(board["title"])
    verdict = "结构检查通过" if board["can_import"] else "结构需要修正"
    html = [
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\'">',
        f"<title>{title} · 分镜表</title>",
        """<style>
        body{max-width:1100px;margin:0 auto;padding:24px;background:#f7f2e9;color:#2c1b13;
        font:16px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}
        header{border-bottom:3px solid #a54620;padding-bottom:18px}h1,h2,h3,p{margin:0}
        h1{font-size:clamp(24px,4vw,42px)}h2{margin-top:24px;font-size:21px}
        h3{font-size:17px;color:#8b3817}section{display:grid;gap:14px;margin-top:12px;
        grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr))}
        article{background:white;border:1px solid #d9c8b8;border-radius:12px;padding:16px;break-inside:avoid}
        dl{display:grid;grid-template-columns:4em minmax(0,1fr);gap:6px;margin:12px 0 0}
        dd{margin:0;white-space:pre-wrap}dt,small{color:#705647}details{margin-top:18px}
        @media print{body{background:white;padding:0}section{display:block}article{margin:12px 0}}
        </style><body>""",
        f"<header><small>分镜工作台 / STORYBOARD</small><h1>{title}</h1>",
        f'<p>{board["scene_count"]} 场 · {board["shot_count"]} 镜 · {escape(board["aspect_ratio"])} · {verdict}</p>',
        "<small>只核对结构，不代表导演批准或素材已生成。</small></header>",
    ]
    for scene in board["scenes"]:
        html.append(f'<h2>场景 {scene["scene_no"]:02}　{escape(scene["location"])} · {escape(scene["time"])}</h2>')
        html.append(f'<p>{escape(scene["space"])} · {escape(scene["lighting"])}</p><section>')
        for shot in scene["shots"]:
            html.append(f'<article><h3>镜头 {shot["shot_no"]:02}　{escape(shot["shot_size"])}</h3><dl>')
            for label, key in [("机位", "camera"), ("人物", "characters"), ("动作", "action"),
                               ("台词", "dialogue"), ("声音", "sound"), ("字幕", "subtitle")]:
                html.append(field(label, shot[key]))
            html.append("</dl></article>")
        html.append("</section>")
    errors = [x for x in board["issues"] if x["severity"] == "error"]
    for label, entries in [("须修正", errors), ("制作提醒", board["warnings"])]:
        if entries:
            html.append(f'<details{" open" if entries is errors else ""}><summary>{label} · {len(entries)}</summary><ul>')
            for issue in entries:
                pos = " ".join(f"{k} {issue[n]}" for k, n in [("场", "scene_no"), ("镜", "shot_no"), ("行", "line")] if n in issue)
                html.append(f'<li>{escape(pos)} {escape(issue["message"])}</li>')
            html.append("</ul></details>")
    html.append('<details><summary>工作流依赖 · 非审批记录</summary><ol>')
    titles = {stage["id"]: stage["title"] for stage in STAGES}
    for stage in STAGES:
        upstream = "、".join(titles[s] for s in direct_dependencies(stage["id"])) or "无"
        html.append(f'<li>{escape(stage["title"])} · 前置：{escape(upstream)}</li>')
    html.append("</ol></details></body></html>")
    return "\n".join(html)


def main():
    parser = argparse.ArgumentParser(description="Validate a UTF-8 storyboard and render a local shot list.")
    parser.add_argument("board", type=Path)
    parser.add_argument("--original", type=Path, help="Optional separate screenplay")
    parser.add_argument("--aspect", default="16:9")
    parser.add_argument("--html", type=Path, help="Write a new, self-contained HTML report")
    parser.add_argument("--json", action="store_true", help="Print the structured preview to stdout")
    args = parser.parse_args()
    try:
        raw = args.board.read_bytes().decode("utf-8")
        original = args.original.read_bytes().decode("utf-8") if args.original else None
        result = inspect_board(raw, original, args.aspect)
        if args.html:
            with args.html.open("x", encoding="utf-8") as out:
                out.write(report(result))
    except (OSError, ValueError, FinishedImportError) as exc:
        parser.error(str(exc))
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(f'{result["title"]} · {result["scene_count"]} 场 · {result["shot_count"]} 镜')
        for issue in result["issues"]:
            print(f'{issue["severity"]}: {issue["message"]}')
        print("结构检查通过" if result["can_import"] else "结构需要修正")
    return 0 if result["can_import"] else 1


if __name__ == "__main__":
    sys.exit(main())
