"""Local-only entry point for the public director workbench core."""
import argparse
from html import escape
import json
from importlib.resources import files
from pathlib import Path
import sys

from . import __version__
from .domain.stage_gate import STAGES, direct_dependencies
from .services.dialogue import compare_dialogue
from .services.finished_script_import_service import preview


def inspect_board(storyboard, original=None, aspect="16:9"):
    # For standalone checks, the same document is both input and source.
    # This is a preview, never an approval or a database import.
    board = preview({
        "original_text": storyboard if original is None else original,
        "storyboard_text": storyboard,
        "aspect_ratio": aspect,
    })
    board["dialogue_check"] = "not_requested"
    if original is not None:
        issues = compare_dialogue(original, board["scenes"])
        board["issues"].extend(issues)
        board["dialogue_check"] = "mismatch" if issues else "match"
        if issues:
            board["can_import"] = False
    return board


def report(board):
    def field(title, value):
        return f"<dt>{title}</dt><dd>{escape(value)}</dd>"

    title = escape(board["title"])
    verdict = "预检通过" if board["can_import"] else "预检未通过"
    comparison = {"match": "逐人台词一致", "mismatch": "台词需核对", "not_requested": "未对照独立原稿"}[board["dialogue_check"]]
    html = [
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\'">',
        f"<title>{title} · 分镜表</title>",
        """<style>
        *{box-sizing:border-box}
        body{max-width:1120px;margin:0 auto;padding:clamp(16px,4vw,48px);background:#f6f3ed;color:#2c1b13;
        font:16px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}
        header{border-bottom:2px solid #91401f;padding-bottom:18px;display:flex;align-items:end;
        justify-content:space-between;flex-wrap:wrap;gap:10px}h1,h2,h3,p{margin:0}
        header small{letter-spacing:.08em}header p{font-weight:650}
        h1{font-size:clamp(24px,4vw,38px);letter-spacing:.03em}h2{margin-top:23px;font-size:20px}
        h3{font-size:17px;color:#8b3817;border-bottom:1px solid #eaded5;padding-bottom:9px}
        section{display:grid;gap:16px;margin-top:15px;
        grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr))}
        article{background:white;border:1px solid #e1d5ca;border-radius:12px;padding:18px;break-inside:avoid}
        dl{display:grid;grid-template-columns:3em minmax(0,1fr);gap:9px;margin:13px 0 0}
        dd{margin:0;white-space:pre-wrap}dt,small{color:#705647}dt{font-size:.9em}
        details{margin-top:12px;border-top:1px solid #d6c9ba;padding-top:12px}
        section+details{margin-top:23px}summary{cursor:pointer;font-weight:600}
        .ok,.error{display:inline-block;padding:2px 10px;border-radius:6px}
        .ok{background:#dceada;color:#21522e}.error{background:#f8deda;color:#902919}
        @media print{body{background:white;padding:0}section{display:block}article{margin:12px 0}}
        </style><body>""",
        f"<header><div><small>导演台　/　STORYBOARD</small><h1>{title}</h1></div>",
        f'<div><p>{board["scene_count"]} 场 · {board["shot_count"]} 镜 · {escape(board["aspect_ratio"])}　'
        f'<span class="{"ok" if board["can_import"] else "error"}">{verdict}</span></p>',
        f"<small>{comparison} · 非正式审批记录</small></div></header>",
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
    # Redirected output on Windows must still be readable by JSON consumers.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Validate a UTF-8 storyboard and render a local shot list.")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument("board", type=Path, nargs="?", help="UTF-8 text or JSON storyboard")
    inputs.add_argument("--demo", action="store_true", help="Check the built-in two-shot example")
    parser.add_argument("--original", type=Path, help="Compare each speaker's words against a separate UTF-8 dialogue script")
    parser.add_argument("--aspect", default="16:9")
    parser.add_argument("--html", type=Path, help="Write a new, self-contained HTML report")
    parser.add_argument("--json", action="store_true", help="Print the structured preview to stdout")
    args = parser.parse_args()
    try:
        raw = (files("aigc_director").joinpath("demo.txt").read_bytes().decode("utf-8")
               if args.demo else read_input(args.board))
        original = read_input(args.original) if args.original else None
        result = inspect_board(raw, original, args.aspect)
        rendered = report(result) if args.html else None
        if args.html:
            with args.html.open("x", encoding="utf-8") as out:
                out.write(rendered)
    except (OSError, ValueError, RecursionError) as exc:
        parser.error(str(exc))
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(f'{result["title"]} · {result["scene_count"]} 场 · {result["shot_count"]} 镜')
        for issue in result["issues"]:
            position = " ".join(f"{k} {issue[n]}" for k, n in
                                [("scene", "scene_no"), ("shot", "shot_no"), ("line", "line")] if n in issue)
            print(f'{issue["severity"]} [{issue["code"]}] {position}: {issue["message"]}')
        print("预检通过" if result["can_import"] else "预检未通过")
    return 0 if result["can_import"] else 1


def read_input(path):
    with path.open("rb") as stream:
        content = stream.read(16_000_001)
    if len(content) > 16_000_000:
        raise ValueError("输入文件超过 16 MB")
    return content.decode("utf-8")


if __name__ == "__main__":
    sys.exit(main())
