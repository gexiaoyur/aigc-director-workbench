from __future__ import annotations

"""Pure normalization for visual refinement of an existing shot card.

Missing creative fields are not invented. Keep existing values, mark the
candidate for review, and reject malformed numeric/list/structured data before
opening the business write transaction. Structure and dialogue stay caller-owned.
"""

import copy
import json
import math
from typing import Any

from ..domain import shot as shot_domain


VISUAL_TEXT_FIELDS = (
    "purpose", "shot_size", "camera_position", "camera_angle", "composition",
    "blocking", "facing", "emotion", "camera_motion", "lighting",
    "start_state", "end_state", "sound_plan", "difficulty",
)


SHARED_VISUAL_CONTEXT_NOTE = (
    "\n本次成品制作输入的 finished_shared_context 只去重完全相同的数据，未删节原文、要求或图片资料。"
    "遇单字段 shared_context_ref，按 finished_shared_context.values 查取并就地阅读完整值；"
    "证据中的 evidence_source_ref 按 evidence_sources 读取真实来源字段。"
    "这些是输入传输引用，不是新的证据ID或输出字段，结果仍按原完整镜头合同返回。"
    "仅按当前场镜的明确范围使用相关资料；共享不扩大人物出场、身份或修改授权。"
)


def encode_finished_visual_request(request: dict[str, Any]) -> dict[str, Any]:
    """Exact readable sharing, never summaries or source/attachment clipping."""
    from .finished_character_prompt_context import encode_finished_character_context, decode_finished_character_context
    encoded = encode_finished_character_context(request)
    if decode_finished_character_context(encoded) != request:
        raise ValueError("成品分镜输入无损核验失败；未调用模型、未截断资料")
    return encoded


def output_schema() -> dict[str, Any]:
    """Canonical transport schema; IDs/order and frozen facts checked locally."""
    shot = shot_domain.ShotDirectorSpec.model_json_schema()
    props = shot["properties"]
    props["shot_id"] = {"type": "string", "minLength": 1}
    props["camera"] = {"type": "string"}
    props["sound_effects"] = {"type": "string"}
    phase_fields = ("phase_ref", "path", "speed_curve", "amplitude", "start_state", "end_state")
    props["camera_motion_plan"] = {
        "type": "object", "additionalProperties": False,
        "required": ["mode", "purpose", "phases"],
        "properties": {
            "mode": {"type": "string", "enum": ["locked", "moving"]},
            "purpose": {"type": "string", "minLength": 1},
            "phases": {"type": "array", "items": {
                "type": "object", "additionalProperties": False,
                "required": list(phase_fields),
                "properties": {key: {"type": "string", "minLength": 1} for key in phase_fields},
            }},
        },
    }
    shot["required"] = list(props)
    shot["additionalProperties"] = False
    return {
        "type": "object", "additionalProperties": False, "required": ["scenes"],
        "properties": {"scenes": {"type": "array", "items": {
            "type": "object", "additionalProperties": False, "required": ["scene_id", "shots"],
            "properties": {"scene_id": {"type": "string", "minLength": 1},
                           "shots": {"type": "array", "items": shot}},
        }}},
    }


def structure_proposal_schema(required_count: int) -> dict[str, Any]:
    """Use the same director fields for split/merge transport and local writes.

    A replacement is not a new identity: the structure transaction, not the
    model, assigns surviving/new IDs. Keep the four time values and the real
    motion-plan shape identical to the existing visual contract.
    """
    if isinstance(required_count, bool) or not isinstance(required_count, int) or required_count < 1:
        raise ValueError("镜头结构提案数量必须为正整数")
    shot = output_schema()["properties"]["scenes"]["items"]["properties"]["shots"]["items"]
    for field in ("shot_id", "camera", "sound_effects"):
        shot["properties"].pop(field)
    shot["required"] = list(shot["properties"])
    return {
        "type": "object", "additionalProperties": False, "required": ["replacement_shots"],
        "properties": {"replacement_shots": {
            "type": "array", "minItems": required_count, "maxItems": required_count,
            "items": shot,
        }},
    }


def factor_structure_evidence(context: dict[str, Any]) -> dict[str, Any]:
    """Share only byte-equivalent, same-owner evidence already in this scope.

    Requirements, ranges, quote text, locators and approvals are not shortened.
    Differing/missing proofs stay inline rather than being resolved by key alone.
    """
    result = copy.deepcopy(context)
    catalog = result.get("evidence") or {}
    for requirement in result.get("executable_requirements") or []:
        owner = requirement.get("source") or result.get("source") or {}
        resolved = requirement.get("resolved_evidence")
        if not isinstance(resolved, dict):
            continue
        for key, proof in list(resolved.items()):
            coordinate = f"{owner.get('source_ref')}:v{owner.get('version_ref')}#{key}"
            stored = catalog.get(coordinate)
            if (isinstance(stored, dict) and stored.get("approved_source") == owner
                    and {name: value for name, value in stored.items() if name != "approved_source"} == proof):
                resolved[key] = {"evidence_ref": coordinate}
    return result


def _integer(value: Any, *, field: str, low: int, high: int) -> int:
    if isinstance(value, bool):
        raise ValueError(f"{field} 不能是布尔值")
    try:
        numeric = float(value)
    except (ValueError, TypeError, OverflowError) as error:
        raise ValueError(f"{field} 必须是整数") from error
    if not math.isfinite(numeric) or not numeric.is_integer() or not low <= numeric <= high:
        raise ValueError(f"{field} 必须在 {low}–{high} 内且为整数")
    return int(numeric)


def normalize_visual_number(field: str, value: Any) -> int:
    """Share the same numeric contract across model output and manual edits."""
    low, high = {"focal_length_mm": (8, 300), "emotion_intensity": (0, 100)}[field]
    return _integer(value, field=field, low=low, high=high)


def normalize_visual_candidate(
    raw: dict[str, Any], current: dict[str, Any],
) -> tuple[dict[str, Any], list[str]]:
    result = dict(raw)
    missing: list[str] = []
    frozen_aspect = str(current.get("aspect_version_id") or "")
    if "aspect_version_id" in raw and (
        not isinstance(raw["aspect_version_id"], str)
        or raw["aspect_version_id"] != frozen_aspect
    ):
        raise ValueError("视觉完善不能更改镜头画幅版本；请使用画幅版本切换入口")
    result["aspect_version_id"] = frozen_aspect
    if "time_setting" in raw:
        result["time_setting"] = shot_domain.normalize_time_setting(raw["time_setting"])
    else:
        # Partial compatibility retains the old value visibly; it never turns
        # an unknown legacy period into an invented day/interior setting.
        result["time_setting"] = str(current.get("time_setting") or "")
        missing.append("time_setting")
    for field in VISUAL_TEXT_FIELDS:
        value = raw.get(field)
        if value is not None and not isinstance(value, str):
            raise ValueError(f"{field} 必须为文字")
        if not isinstance(value, str) or not value.strip():
            missing.append(field)
            value = str(current.get(field) or "")
        result[field] = value.strip()
    for field, low, high, fallback in (
        ("focal_length_mm", 8, 300, 35), ("emotion_intensity", 0, 100, 50),
    ):
        value = raw.get(field)
        if value is None:
            missing.append(field)
            value = current.get(field)
            if value is None:
                value = fallback
        result[field] = normalize_visual_number(field, value)
    if "eyelines" in raw:
        result["eyelines"] = shot_domain.normalize_eyelines(raw["eyelines"])
    else:
        missing.append("eyelines")
        value = current.get("eyelines")
        if value is None:
            value = json.loads(str(current.get("eyelines_json") or "[]"))
        result["eyelines"] = shot_domain.normalize_eyelines(value)
    risks = raw.get("production_risks", [])
    if not isinstance(risks, list) or any(not isinstance(item, str) for item in risks):
        raise ValueError("production_risks 必须是文字数组")
    result["production_risks"] = [item.strip() for item in risks if item.strip()]
    result["camera_motion_plan"] = shot_domain.normalize_camera_motion_plan(
        raw.get("camera_motion_plan")
    )
    if not result["camera_motion_plan"]:
        missing.append("camera_motion_plan")
    warnings = []
    if missing:
        warnings.append(
            "本次视觉候选缺少明确字段：" + "、".join(missing)
            + "；现有文字保留，未伪造新的设计或运动阶段，需补齐/复核后再批准。"
        )
        result["production_risks"].extend(warnings)
    return result, warnings
