from __future__ import annotations

"""镜头拆解阶段的结构化导演数据。

Agent 可以自由决定镜头内容，但只有通过这里的结构与规则验证后才能落库。
对白属于剧本资产，任何镜头操作都只能逐字引用，不能在本模块中改写。
"""

import hashlib
import json
import re
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field, field_validator


TIME_SETTINGS = tuple(json.loads(
    (Path(__file__).resolve().parents[3] / "contracts/shot-time-setting.v1.json").read_text(encoding="utf-8")
)["values"])
SHOT_SIZES = ("大远景", "远景", "全景", "中景", "中近景", "近景", "特写", "大特写")
CAMERA_ANGLES = ("平视", "高机位俯拍", "低机位仰拍", "顶视", "倾斜机位", "主观视角")
DIFFICULTIES = ("低", "中", "高", "极高")


def dialogue_hash(value: str | None) -> str:
    return hashlib.sha256(str(value or "").encode("utf-8")).hexdigest()


def normalize_time_setting(value: Any) -> str:
    """The stored enum and UI select share this contract; never guess a period."""
    if not isinstance(value, str) or value.strip() not in TIME_SETTINGS:
        raise ValueError("time_setting 必须是日内、日外、夜内或夜外")
    return value.strip()


def normalize_camera_motion_plan(value: Any) -> dict[str, Any]:
    """Validate an optional director plan, not a previs path or execution proof.

    Missing legacy plans stay missing. Never derive a claimed structured plan
    from the free-text camera description or fabricate phases for it.
    """
    if value is None or value == {}:
        return {}
    if not isinstance(value, dict) or set(value) != {"mode", "purpose", "phases"}:
        raise ValueError("camera_motion_plan 必须包含且仅包含 mode、purpose、phases")
    mode = value["mode"]
    if mode not in ("locked", "moving"):
        raise ValueError("camera_motion_plan.mode 必须为 locked 或 moving")
    purpose = value["purpose"]
    if not isinstance(purpose, str) or not purpose.strip():
        raise ValueError("camera_motion_plan.purpose 必须是非空文字")
    phases = value["phases"]
    if not isinstance(phases, list):
        raise ValueError("camera_motion_plan.phases 必须是数组")
    if mode == "locked" and phases:
        raise ValueError("固定机位的 camera_motion_plan.phases 必须为空数组")
    if mode == "moving" and not phases:
        raise ValueError("移动机位的 camera_motion_plan.phases 至少包含一个阶段")
    phase_fields = (
        "phase_ref", "path", "speed_curve", "amplitude", "start_state", "end_state",
    )
    normalized = []
    seen_refs: set[str] = set()
    for index, phase in enumerate(phases):
        if not isinstance(phase, dict) or set(phase) != set(phase_fields):
            raise ValueError(f"camera_motion_plan.phases[{index}] 字段不符合运镜计划合同")
        item: dict[str, str] = {}
        for field in phase_fields:
            text = phase[field]
            if not isinstance(text, str) or not text.strip():
                raise ValueError(f"camera_motion_plan.phases[{index}].{field} 必须是非空文字")
            item[field] = text.strip()
        if item["phase_ref"] in seen_refs:
            raise ValueError("camera_motion_plan.phase_ref 必须唯一")
        seen_refs.add(item["phase_ref"])
        normalized.append(item)
    return {"mode": mode, "purpose": purpose.strip(), "phases": normalized}


def normalize_eyelines(value: Any) -> list[str]:
    """An explicit empty list means no applicable eyeline, not missing data."""
    if not isinstance(value, list) or any(
        not isinstance(item, str) or not item.strip() for item in value
    ):
        raise ValueError("eyelines 必须是数组，非空条目必须为有效文字；无适用视线可用 []")
    return [item.strip() for item in value]


def _text(value: Any, fallback: str) -> str:
    result = str(value or "").strip()
    return result or fallback


def _action_from_source_text(value: str) -> str:
    """Extract only the visual action from a formatted script shot block."""

    lines = [line.strip() for line in str(value or "").splitlines() if line.strip()]
    if lines and re.fullmatch(r"镜头\s*[0-9一二三四五六七八九十百]+\s*", lines[0]):
        lines = lines[1:]
    visual: list[str] = []
    collecting = False
    for line in lines:
        match = re.match(r"^画面\s*[：:]\s*(.*)$", line)
        if match:
            collecting = True
            if match.group(1).strip():
                visual.append(match.group(1).strip())
            continue
        if collecting and re.match(
            r"^(?:台词|音效|声音|字幕|旁白|人物|对白)\s*[：:]|^[^：:]{1,12}[：:]",
            line,
        ):
            break
        if collecting:
            visual.append(line)
    if visual:
        return "\n".join(visual).strip()
    return "\n".join(lines).strip()


class ShotDirectorSpec(BaseModel):
    title: str = ""
    location: str
    time_setting: str = Field(json_schema_extra={"enum": list(TIME_SETTINGS)})
    source_text: str = ""
    action: str
    dialogue: str = ""
    purpose: str
    shot_size: str
    camera_position: str
    camera_angle: str
    focal_length_mm: int = Field(ge=8, le=300)
    composition: str
    blocking: str
    facing: str
    eyelines: list[str] = Field(default_factory=list)
    emotion: str
    emotion_intensity: int = Field(ge=0, le=100)
    camera_motion: str
    camera_motion_plan: dict[str, Any] = Field(default_factory=dict)
    duration: float = Field(gt=0, le=60)
    start_state: str
    end_state: str
    lighting: str
    sound_plan: str
    difficulty: str
    recommended_provider: str
    production_risks: list[str] = Field(default_factory=list)
    previs_recommended: bool = False
    previs_reason: str = ""
    transition: str = ""
    aspect_version_id: str = ""

    @field_validator("camera_motion_plan", mode="before")
    @classmethod
    def validate_camera_motion_plan(cls, value: Any) -> dict[str, Any]:
        return normalize_camera_motion_plan(value)

    @field_validator("eyelines", mode="before")
    @classmethod
    def validate_eyelines(cls, value: Any) -> list[str]:
        return normalize_eyelines(value)

    @field_validator("time_setting", mode="before")
    @classmethod
    def validate_time_setting(cls, value: str) -> str:
        return normalize_time_setting(value)

    @field_validator("camera_motion")
    @classmethod
    def validate_camera_motion(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("camera_motion 必须填写运镜或明确固定机位")
        return value.strip()

    @field_validator(
        "location",
        "action",
        "purpose",
        "shot_size",
        "camera_position",
        "camera_angle",
        "composition",
        "blocking",
        "facing",
        "emotion",
        "start_state",
        "end_state",
        "lighting",
        "sound_plan",
        "difficulty",
        "recommended_provider",
    )
    @classmethod
    def validate_required_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("镜头导演字段不能为空")
        return value.strip()


def normalize_agent_shot(
    raw: dict[str, Any],
    *,
    index: int,
    scene: dict[str, Any],
    aspect_version_id: str = "",
) -> dict[str, Any]:
    """把 Agent 输出变成唯一可落库形状，并为遗漏字段给出可见的待确认值。"""

    default_time = str(scene.get("time_setting") or "")
    if default_time not in TIME_SETTINGS:
        time_label = "夜" if "夜" in str(scene.get("time_of_day") or "") else "日"
        space_label = "外" if "外" in str(scene.get("interior_exterior") or "") else "内"
        default_time = f"{time_label}{space_label}"
    source_text = str(raw.get("source_text") or "").strip()
    explicit_action = (
        raw.get("action")
        or raw.get("description")
        or raw.get("visual_action")
        or raw.get("visual_description")
        or raw.get("画面")
        or raw.get("画面动作")
    )
    action = _text(explicit_action, "") or _action_from_source_text(source_text)
    if action in {"待导演补充可视动作", "待导演确认", "待补充"}:
        action = _action_from_source_text(source_text)
    if not action:
        raise ValueError("镜头缺少可视动作，不能用占位文字覆盖现有版本")
    camera_motion = _text(
        raw.get("camera_motion") or raw.get("camera"),
        "固定机位",
    )
    if camera_motion in {"待导演确认", "无", "静止"}:
        camera_motion = "固定机位"
    sound_plan = _text(
        raw.get("sound_plan") or raw.get("sound_effects"),
        "仅保留剧本对白、环境声与动作音效；禁止音乐",
    )
    spec = ShotDirectorSpec(
        title=_text(raw.get("title"), f"镜头{index}"),
        location=_text(raw.get("location"), str(scene.get("location") or "待导演确认")),
        time_setting=normalize_time_setting(raw["time_setting"]) if "time_setting" in raw else default_time,
        source_text=source_text,
        action=action,
        dialogue=str(raw.get("dialogue") or "").strip(),
        purpose=_text(raw.get("purpose"), f"承载本镜头的剧情信息：{action}"),
        shot_size=_text(raw.get("shot_size"), "中景"),
        camera_position=_text(raw.get("camera_position"), "主体视线高度机位"),
        camera_angle=_text(raw.get("camera_angle"), "平视"),
        focal_length_mm=int(raw.get("focal_length_mm") or 35),
        composition=_text(raw.get("composition"), "按人物关系和空间压力组织主体、前景与留白"),
        blocking=_text(raw.get("blocking"), "主体按动作线站位，保持清楚的前后层次"),
        facing=_text(raw.get("facing"), "面向主要行动或对话对象"),
        eyelines=(
            raw["eyelines"]
            if raw.get("eyelines") is not None
            else ["视线指向主要行动或对话对象"]
        ),
        emotion=_text(raw.get("emotion"), "按当前剧情节点表演"),
        emotion_intensity=int(raw.get("emotion_intensity") if raw.get("emotion_intensity") is not None else 50),
        camera_motion=camera_motion,
        camera_motion_plan=raw.get("camera_motion_plan"),
        duration=float(raw.get("duration") or 5),
        start_state=_text(raw.get("start_state"), action),
        end_state=_text(raw.get("end_state"), action),
        lighting=_text(raw.get("lighting"), "遵循项目结构总纲的动机光与色彩规则"),
        sound_plan=sound_plan,
        difficulty=(
            str(raw.get("difficulty") or "中")
            if str(raw.get("difficulty") or "中") in DIFFICULTIES
            else "中"
        ),
        recommended_provider=_text(raw.get("recommended_provider"), "Seedance"),
        production_risks=[
            str(item).strip()
            for item in (raw.get("production_risks") or [])
            if str(item).strip()
        ],
        previs_recommended=bool(raw.get("previs_recommended")),
        previs_reason=str(raw.get("previs_reason") or "").strip(),
        transition=str(raw.get("transition") or "").strip(),
        aspect_version_id=str(raw.get("aspect_version_id") or aspect_version_id),
    )
    result = spec.model_dump()
    result["original_dialogue_hash"] = dialogue_hash(result["dialogue"])
    # 兼容现有提示词和后续生产字段。
    result["camera"] = result["camera_motion"]
    result["sound_effects"] = result["sound_plan"]
    return result


def missing_required_fields(shot: dict[str, Any]) -> list[str]:
    required = (
        "location",
        "time_setting",
        "action",
        "purpose",
        "shot_size",
        "camera_position",
        "camera_angle",
        "focal_length_mm",
        "composition",
        "blocking",
        "facing",
        "eyelines",
        "emotion",
        "camera_motion",
        "duration",
        "start_state",
        "end_state",
        "lighting",
        "sound_plan",
        "difficulty",
        "recommended_provider",
        "aspect_version_id",
    )
    missing = [
        field
        for field in required
        if shot.get(field) is None
        or shot.get(field) == ""
    ]
    try:
        normalize_eyelines(shot.get("eyelines"))
    except ValueError:
        if "eyelines" not in missing:
            missing.append("eyelines")
    return missing


def validate_dialogue_lock(shot: dict[str, Any]) -> bool:
    return dialogue_hash(str(shot.get("dialogue") or "")) == str(
        shot.get("original_dialogue_hash") or ""
    )
