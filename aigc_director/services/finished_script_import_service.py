from __future__ import annotations

"""Local structural preview of a screenplay/storyboard pair.

No model calls belong in this service. Creative shot boundaries and source
wording are immutable import evidence; production values that were not supplied
are deliberately left uncalibrated, never invented from database defaults.
"""

import hashlib
import json
import re
from typing import Any

SCHEMA_VERSION = 1
SOURCE_KIND = "local_storyboard_preview"
SHOT_FIELDS = {
    "出镜人物及状态": "characters", "景别": "shot_size",
    "机位与运镜": "camera", "画面与动作": "action", "台词": "dialogue",
    "声音": "sound", "字幕": "subtitle",
}
SCENE_FIELDS = {
    "地点": "location", "时间": "time", "出场人物": "characters",
    "空间关系": "space", "场景光线": "lighting",
}
PRODUCTION_FIELDS = (
    "purpose", "camera_angle", "focal_length_mm", "composition", "blocking",
    "facing", "eyelines", "emotion", "duration", "start_state", "end_state",
    "difficulty", "recommended_provider",
)
PRODUCTION_FIELD_LABELS = {
    "purpose": "镜头目的", "camera_angle": "拍摄角度", "focal_length_mm": "焦距",
    "composition": "构图", "blocking": "人物站位", "facing": "朝向", "eyelines": "视线",
    "emotion": "表演情绪", "duration": "时长", "start_state": "起始状态", "end_state": "结束状态",
    "difficulty": "生成难度", "recommended_provider": "制作引擎", "shot_size": "景别",
    "camera_position": "机位", "camera_motion": "运镜", "lighting": "光线", "time_setting": "时段",
}
_NUMBERS = "一二三四五六七八九十百零〇两0123456789"
_SCENE = re.compile(rf"^\s*(?:【\s*)?场景\s*([{_NUMBERS}]+)(?:\s*】)?(?:\s*[：:]\s*(.*))?\s*$")
_SHOT = re.compile(rf"^\s*镜头\s*([{_NUMBERS}]+)\s*$")
_FIELD = re.compile(r"^\s*([^：:\n]{1,24})[：:]\s*(.*)$")
_DIALOGUE = re.compile(r"^([^：:〔\[（(\n]{1,40})([〔\[（(].*?[〕\]）)])?\s*[：:]\s*(.*)$")


class FinishedImportError(ValueError):
    def __init__(self, message: str, *, code: str = "FINISHED_IMPORT_INVALID", status_code: int = 422):
        super().__init__(message)
        self.code = code
        self.status_code = status_code


def _dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _number(value: str) -> int:
    if value.isdigit():
        return int(value)
    digits = {"零": 0, "〇": 0, "一": 1, "二": 2, "两": 2, "三": 3,
              "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
    result, current = 0, 0
    for char in value:
        if char in digits:
            current = digits[char]
        elif char in {"十", "百"}:
            result += (current or 1) * (10 if char == "十" else 100)
            current = 0
        else:
            raise FinishedImportError("场景或镜头编号无法识别")
    return result + current


def _issue(message: str, *, code: str, severity: str = "warning", **location: Any) -> dict[str, Any]:
    return {"code": code, "severity": severity, "message": message, **location}


def _text(value: Any, field: str) -> str:
    if not isinstance(value, str) or any(0xD800 <= ord(ch) <= 0xDFFF for ch in value):
        raise FinishedImportError(f"JSON {field} 必须是字符串；不得传入数据库 ID 或对象")
    return value


def _parse_json(text: str) -> tuple[list[dict[str, Any]], str, list[dict[str, Any]]]:
    def no_duplicates(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in pairs:
            if key in result:
                raise FinishedImportError(f"JSON 字段重复：{key}")
            result[key] = value
        return result

    try:
        # A UTF-8 BOM is a transport marker, not a change to the frozen source.
        # Parse a view without it while retaining the exact raw text/hash.
        data = json.loads(text.removeprefix("\ufeff"), object_pairs_hook=no_duplicates)
    except json.JSONDecodeError as error:
        raise FinishedImportError(f"成品分镜 JSON 无法读取：第{error.lineno}行") from error
    if not isinstance(data, dict) or set(data) - {"schema_version", "title", "scenes"}:
        raise FinishedImportError("分镜 JSON 只接受 schema_version、title、scenes；归属 ID 由后台分配")
    if type(data.get("schema_version", 1)) is not int or data.get("schema_version", 1) != 1:
        raise FinishedImportError("成品分镜 JSON schema_version 必须为 1")
    source = data.get("scenes")
    if not isinstance(source, list) or not source:
        raise FinishedImportError("成品分镜 JSON 必须包含非空 scenes")
    scenes: list[dict[str, Any]] = []
    for raw in source:
        allowed = {"scene_no", *SCENE_FIELDS.values(), "shots"}
        if not isinstance(raw, dict) or set(raw) - allowed:
            raise FinishedImportError("场景 JSON 含未知字段或外部归属 ID")
        number = raw.get("scene_no")
        if isinstance(number, bool) or not isinstance(number, int) or number < 1:
            raise FinishedImportError("场景 scene_no 必须为正整数")
        scene = {"scene_no": number, "source_label": f"场景{number}", "raw_fields": {}, "shots": [], "raw_block": _dumps(raw)}
        for key in SCENE_FIELDS.values():
            if key in raw:
                scene["raw_fields"][key] = _text(raw[key], key)
        if not isinstance(raw.get("shots"), list) or not raw["shots"]:
            raise FinishedImportError(f"场景{number}必须含非空 shots")
        for raw_shot in raw["shots"]:
            if not isinstance(raw_shot, dict) or set(raw_shot) - {"shot_no", *SHOT_FIELDS.values()}:
                raise FinishedImportError("镜头 JSON 含未知字段或外部归属 ID")
            shot_no = raw_shot.get("shot_no")
            if isinstance(shot_no, bool) or not isinstance(shot_no, int) or shot_no < 1:
                raise FinishedImportError("镜头 shot_no 必须为正整数")
            scene["shots"].append({
                "shot_no": shot_no, "source_label": f"镜头{shot_no:02d}",
                "raw_fields": {key: _text(raw_shot[key], key) for key in SHOT_FIELDS.values() if key in raw_shot},
                "raw_block": _dumps(raw_shot),
            })
        scenes.append(scene)
    return scenes, _text(data.get("title", ""), "title"), []


def _parse_text(text: str) -> tuple[list[dict[str, Any]], str, list[dict[str, Any]]]:
    scenes: list[dict[str, Any]] = []
    issues: list[dict[str, Any]] = []
    current_scene: dict[str, Any] | None = None
    current_shot: dict[str, Any] | None = None
    last_field = ""
    text = text.removeprefix("\ufeff")
    lines = text.splitlines()
    for index, line in enumerate(lines):
        stripped = line.strip()
        scene_match = _SCENE.match(line)
        shot_match = _SHOT.match(line)
        if scene_match:
            current_scene = {
                "scene_no": _number(scene_match.group(1)), "source_label": stripped,
                "raw_fields": {}, "shots": [], "raw_lines": [line],
            }
            if scene_match.group(2):
                current_scene["raw_fields"]["location"] = scene_match.group(2)
            scenes.append(current_scene)
            current_shot, last_field = None, ""
            continue
        if shot_match:
            if current_scene is None:
                issues.append(_issue("镜头没有所属场景", code="orphan_shot", severity="error", line=index + 1))
                continue
            current_shot = {
                "shot_no": _number(shot_match.group(1)), "source_label": stripped,
                "raw_fields": {}, "raw_lines": [line],
            }
            current_scene["shots"].append(current_shot)
            current_scene["raw_lines"].append(line)
            last_field = ""
            continue
        if current_scene is None:
            # Preamble remains in the immutable raw source; it is not screenplay.
            continue
        current_scene["raw_lines"].append(line)
        if current_shot is not None:
            current_shot["raw_lines"].append(line)
        if not stripped or re.fullmatch(r"[—\-－]*完[—\-－]*", stripped):
            continue
        target = current_shot if current_shot is not None else current_scene
        field_match = _FIELD.match(line)
        fields = SHOT_FIELDS if current_shot is not None else SCENE_FIELDS
        if field_match and field_match.group(1).strip() in fields:
            last_field = fields[field_match.group(1).strip()]
            if last_field in target["raw_fields"]:
                issues.append(_issue("同一对象字段重复，请保留一份成品稿", code="duplicate_field", severity="error", line=index + 1))
            target["raw_fields"][last_field] = field_match.group(2)
        elif last_field and (not field_match or field_match.group(1).strip() not in {*SHOT_FIELDS, *SCENE_FIELDS}):
            target["raw_fields"][last_field] += "\n" + line
        else:
            issues.append(_issue("未识别行已原样保留，未静默作为台词或动作执行", code="unmapped_line", line=index + 1))
            last_field = ""
    for scene in scenes:
        scene["raw_block"] = "\n".join(scene.pop("raw_lines"))
        for shot in scene["shots"]:
            shot["raw_block"] = "\n".join(shot.pop("raw_lines"))
    title_match = re.search(r"^\s*《([^》\n]{1,120})》\s*$", text, re.MULTILINE)
    return scenes, title_match.group(1) if title_match else "", issues


def _speech(raw: str, shot_no: int) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    if not raw.strip() or raw.strip() == "无":
        return [], []
    speeches, issues = [], []
    for line in raw.splitlines():
        match = _DIALOGUE.match(line.strip())
        if not match:
            issues.append(_issue("台词不能确定说话人；请使用 人物〔画内/画外〕：逐字台词", code="ambiguous_dialogue", severity="error", shot_no=shot_no))
            continue
        speaker, delivery, rest = match.group(1).strip(), match.group(2) or "", match.group(3)
        # Commentary is recognized only *outside* an already closed quote. A
        # spoken phrase containing “整句为” must never be truncated as metadata.
        quoted = list(re.finditer(r"“([^”]*)”|\"([^\"]*)\"", rest))
        texts, source_notes, previous_end = [], "", 0
        for quoted_match in quoted:
            between = rest[previous_end:quoted_match.start()]
            if texts and re.search(r"整句(?:为|是)|只说一次", between):
                source_notes = rest[previous_end:]
                break
            texts.append(quoted_match.group(1) if quoted_match.group(1) is not None else quoted_match.group(2))
            previous_end = quoted_match.end()
        if not quoted:
            texts = [rest.strip()]
        if not texts or not all(text.strip() for text in texts):
            issues.append(_issue("台词正文为空", code="empty_dialogue", severity="error", shot_no=shot_no))
            continue
        reference = re.search(rf"接镜头\s*([{_NUMBERS}]+)", delivery)
        if "接镜头" in delivery and not reference:
            issues.append(_issue("接镜头缺少有效镜号", code="invalid_continuation", severity="error", shot_no=shot_no))
        for ordinal, spoken in enumerate(texts):
            speeches.append({
                "speaker": speaker, "text": spoken, "delivery": delivery,
                "segment": ordinal + 1, "continuation_from_no": _number(reference.group(1)) if reference else None,
                "cross_shot": "跨镜" in delivery or bool(reference),
                "on_screen": False if "画外" in delivery else (True if "画内" in delivery else None),
                "source_notes": source_notes, "raw": line,
            })
    return speeches, issues


def _subtitle(raw: str) -> dict[str, Any]:
    if not raw.strip() or raw.strip() == "无":
        return {"kind": "none", "text": "", "raw": raw, "overlay": False}
    match = re.match(r"^(人物|画面文字|道具文字|片名)[：:]\s*(.*)$", raw, re.DOTALL)
    kind = {"人物": "character_caption", "画面文字": "in_scene_text", "道具文字": "prop_text", "片名": "title"}.get(match.group(1), "unspecified") if match else "unspecified"
    return {"kind": kind, "text": match.group(2) if match else raw, "raw": raw,
            "overlay": kind in {"character_caption", "title"}, "needs_timing_review": True}


def preview(payload: dict[str, Any]) -> dict[str, Any]:
    original = str(payload.get("original_text") or "")
    storyboard = str(payload.get("storyboard_text") or "")
    requirements = str(payload.get("director_requirements") or "")
    if not original.strip() or not storyboard.strip():
        raise FinishedImportError("请同时提供原文和已完成的分镜稿")
    if len(original) > 4_000_000 or len(storyboard) > 4_000_000 or len(requirements) > 100_000:
        raise FinishedImportError("导入内容超过允许长度")
    scenes, parsed_title, issues = _parse_json(storyboard) if storyboard.removeprefix("\ufeff").lstrip().startswith(("{", "[")) else _parse_text(storyboard)
    title = str(payload.get("title") or "").strip() or parsed_title
    if not title:
        title_match = re.search(r"《([^》\n]{1,120})》", original)
        title = title_match.group(1) if title_match else "成品稿导入"
    if len(title) > 120:
        raise FinishedImportError("项目标题不能超过120字")
    aspect = str(payload.get("aspect_ratio") or "16:9")
    if aspect not in {"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"}:
        raise FinishedImportError("画幅不是当前支持的成片画幅")
    if not scenes:
        issues.append(_issue("没有识别到 场景一/场景1 和 镜头01 格式", code="missing_scenes", severity="error"))
    if [scene["scene_no"] for scene in scenes] != list(range(1, len(scenes) + 1)):
        issues.append(_issue("场景编号重复、乱序或不连续；请确认成品稿编号", code="scene_sequence", severity="error"))
    shots = [shot for scene in scenes for shot in scene["shots"]]
    if [shot["shot_no"] for shot in shots] != list(range(1, len(shots) + 1)):
        issues.append(_issue("镜头编号必须全篇从01连续，不能按场景重置或重复粘贴", code="shot_sequence", severity="error"))
    for scene in scenes:
        if not scene["shots"]:
            issues.append(_issue("场景没有镜头", code="empty_scene", severity="error", scene_no=scene["scene_no"]))
        scene.update({key: scene["raw_fields"].get(key, "无") for key in SCENE_FIELDS.values()})
        missing_scene = [label for label, key in SCENE_FIELDS.items() if key not in scene["raw_fields"]]
        if missing_scene:
            issues.append(_issue("场景缺少来源字段（展示为无）：" + "、".join(missing_scene), code="missing_scene_source_fields", scene_no=scene["scene_no"]))
        for shot in scene["shots"]:
            shot.update({key: shot["raw_fields"].get(key, "无") for key in SHOT_FIELDS.values()})
            missing = [label for label, key in SHOT_FIELDS.items() if key not in shot["raw_fields"]]
            if missing:
                issues.append(_issue("缺少来源字段（展示为无）：" + "、".join(missing), code="missing_source_fields", shot_no=shot["shot_no"]))
            if not shot["action"].strip() or shot["action"].strip() == "无":
                issues.append(_issue("镜头缺少成品画面与动作", code="missing_action", severity="error", shot_no=shot["shot_no"]))
            shot["speech"], speech_issues = _speech(shot["dialogue"], shot["shot_no"])
            issues.extend(speech_issues)
            shot["subtitle_intent"] = _subtitle(shot["subtitle"])
            shot["needs_calibration"] = list(PRODUCTION_FIELDS)
            shot["needs_calibration"].extend(
                key for key, absent in (
                    ("shot_size", shot["shot_size"].strip() == "无"),
                    ("camera_position", shot["camera"].strip() == "无"),
                    ("camera_motion", not re.search(r"[／/]", shot["camera"])),
                    ("lighting", scene["lighting"].strip() == "无"),
                    ("time_setting", scene["time"].strip() == "无"),
                ) if absent
            )
    by_no = {shot["shot_no"]: shot for shot in shots}
    for shot in shots:
        for speech in shot["speech"]:
            source_no = speech["continuation_from_no"]
            if source_no is not None and (source_no not in by_no or source_no >= shot["shot_no"]):
                issues.append(_issue("跨镜台词接续必须指向已有前镜", code="invalid_continuation", severity="error", shot_no=shot["shot_no"]))
            elif source_no is not None and not any(previous["speaker"] == speech["speaker"] for previous in by_no[source_no]["speech"]):
                issues.append(_issue("跨镜接续与前镜说话人不一致", code="continuation_speaker", severity="error", shot_no=shot["shot_no"]))
    warnings = [item for item in issues if item["severity"] != "error"]
    if shots:
        warnings.append(_issue("创作镜号、动作、台词原样导入；时长、焦距、目的等生产参数没有来源，需后续校准", code="production_calibration_required"))
    if any(re.search(r"音乐|BGM|配乐", shot["sound"], re.IGNORECASE) for shot in shots):
        warnings.append(_issue("原稿音乐方案保留供后期查看；视频生产继续继承现有禁止音乐政策，导入不会改音轨策略", code="music_policy_preserved"))
    normalized = {"title": title, "aspect_ratio": aspect, "original_text": original,
                  "storyboard_text": storyboard, "director_requirements": requirements, "schema_version": SCHEMA_VERSION}
    return {"preview_hash": _hash(_dumps(normalized)), "title": title, "aspect_ratio": aspect,
            "scene_count": len(scenes), "shot_count": len(shots), "scenes": scenes,
            "issues": issues, "warnings": warnings, "can_import": not any(item["severity"] == "error" for item in issues),
            "source_kind": SOURCE_KIND, "schema_version": SCHEMA_VERSION}


def _screenplay(parsed: dict[str, Any]) -> str:
    body: list[str] = []
    for scene in parsed["scenes"]:
        # No guessed interior/exterior. The exact supplied time remains visible.
        location = scene["location"] if scene["location"] != "无" else ""
        time = scene["time"] if scene["time"] != "无" else ""
        body.append(f"场景{scene['scene_no']}：" + "，".join(value for value in (location, time) if value))
        if scene["characters"] != "无":
            body.append("人物：" + scene["characters"])
        if scene["space"] != "无":
            body.append("画面：空间关系：" + scene["space"])
        if scene["lighting"] != "无":
            body.append("画面：场景光线：" + scene["lighting"])
        for shot in scene["shots"]:
            body.extend([f"镜头{shot['shot_no']:02d}", "画面：" + shot["action"]])
            if shot["characters"] != "无":
                body.append("画面：出镜人物及状态：" + shot["characters"])
            if shot["subtitle"] != "无":
                body.append("画面：字幕：" + shot["subtitle"])
            if shot["sound"] != "无":
                body.append("音效：" + shot["sound"])
            body.extend(_speech_line(speech) for speech in shot["speech"])
    return "\n".join(body)


def _speech_line(speech: dict[str, Any]) -> str:
    delivery = str(speech.get("delivery") or "").strip("〔〕[]（）()")
    annotation = f"（{delivery}）" if delivery else ""
    return f"{speech['speaker']}{annotation}：{speech['text']}"
