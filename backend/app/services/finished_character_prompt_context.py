"""Lossless, readable deduplication of trusted finished-character model input.

This module never changes stored evidence, approval snapshots or permissions.
Only exact repeated values are shared; no summaries, clipping or compression.
"""
from __future__ import annotations

from collections import Counter
import copy
import hashlib
import json
import re
from typing import Any

LEGACY_VERSION = "finished-character-shared-context.v1"
VERSION = "finished-character-shared-context.v2"
META_KEY = "finished_shared_context"
REF_KEY = "shared_context_ref"
EVIDENCE_SOURCE_REF = "evidence_source_ref"
EVIDENCE_SOURCE_FIELDS = frozenset({"source_type", "source_ref", "source_sha256", "version_ref"})
MIN_CONTAINER_CHARS = 256
MIN_QUOTE_CHARS = 160
TARGET_LITERAL_FIELDS = frozenset({
    "target_ref", "name", "evidence_source_whitelist", "lineage", "director_values",
    "locked_paths", "intentional_blanks", "director_draft_sections", "director_section_diffs",
    "pending_resolution_context", "template_source_contract", "finished_asset_contract",
})


def _json(value: Any) -> str:
    # Key order is kept too: reconstruction can reproduce the original user
    # JSON string/hash, not merely an equivalent unordered JSON object.
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def _literal(path, value):
    if len(path) == 3 and path[0] == "targets" and path[2] in TARGET_LITERAL_FIELDS:
        return True
    if path and path[-1] == "target_ref":
        return True
    # Source triples that the output must copy stay visible, not hash handles.
    return bool(path and path[-1] in {"source", "approved_source"} and isinstance(value, dict)
                and {"type", "source_ref", "version_ref"}.issubset(value))


def encode_finished_character_context(request: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(request, dict) or META_KEY in request:
        raise ValueError("finished context must be an unencoded JSON request")
    source_counts = Counter()

    def source_fields(value):
        if (isinstance(value, dict) and "quote" in value and "key" in value
                and EVIDENCE_SOURCE_FIELDS.issubset(value)
                and all(isinstance(value[key], str) and value[key] for key in EVIDENCE_SOURCE_FIELDS)):
            # Store original positions too, so decoding reproduces JSON key
            # order and the pre-transport hash, not only equivalent semantics.
            return [[index, key, item] for index, (key, item) in enumerate(value.items())
                    if key in EVIDENCE_SOURCE_FIELDS]
        return None

    def count_sources(value, path=()):
        if _literal(path, value):
            return
        if isinstance(value, dict):
            if EVIDENCE_SOURCE_REF in value:
                raise ValueError("business context collides with the evidence-source marker")
            fields = source_fields(value)
            if fields:
                source_counts[_json(fields)] += 1
            for key, item in value.items():
                count_sources(item, (*path, key))
        elif isinstance(value, list):
            for index, item in enumerate(value):
                count_sources(item, (*path, index))

    count_sources(request)
    source_values, source_keys = {}, {}

    def encode_sources(value, path=()):
        if _literal(path, value):
            return copy.deepcopy(value)
        if isinstance(value, dict):
            fields = source_fields(value)
            signature = _json(fields) if fields else ""
            if fields and source_counts[signature] > 1:
                reference = source_keys.setdefault(signature, f"ES{len(source_keys) + 1}")
                source_values[reference] = fields
                encoded, inserted = {}, False
                for key, item in value.items():
                    if key in EVIDENCE_SOURCE_FIELDS:
                        if not inserted:
                            encoded[EVIDENCE_SOURCE_REF], inserted = reference, True
                    else:
                        encoded[key] = encode_sources(item, (*path, key))
                return encoded
            return {key: encode_sources(item, (*path, key)) for key, item in value.items()}
        if isinstance(value, list):
            return [encode_sources(item, (*path, index)) for index, item in enumerate(value)]
        return copy.deepcopy(value)

    request = encode_sources(request)
    counts = Counter()
    eligible = {}

    def collect(value, path=()):
        if _literal(path, value):
            return True
        if isinstance(value, dict) and set(value) == {REF_KEY}:
            raise ValueError("business context collides with the shared-reference marker")
        protected = False
        if isinstance(value, dict):
            for key, item in value.items():
                protected = collect(item, (*path, key)) or protected
        elif isinstance(value, list):
            for index, item in enumerate(value):
                protected = collect(item, (*path, index)) or protected
        container = isinstance(value, (dict, list)) and not protected
        long_quote = isinstance(value, str) and path and path[-1] == "quote" and len(value) >= MIN_QUOTE_CHARS
        if container or long_quote:
            serialized = _json(value)
            if long_quote or len(serialized) >= MIN_CONTAINER_CHARS:
                signature = hashlib.sha256(serialized.encode("utf-8")).hexdigest()
                counts[signature] += 1
                eligible[path] = signature
        return protected

    collect(request)
    shared = {}
    keys = {}

    def encode(value, path=(), use_current=True):
        if _literal(path, value):
            return copy.deepcopy(value)
        signature = eligible.get(path)
        if use_current and signature and counts[signature] > 1:
            prefix = re.sub(r"[^a-zA-Z0-9_]+", "_", str(path[-1] if path else "context"))[:32] or "context"
            reference = keys.setdefault(signature, f"{prefix}_{signature[:20]}")
            if reference not in shared:
                shared[reference] = encode(value, path, False)
            return {REF_KEY: reference}
        if isinstance(value, dict):
            return {key: encode(item, (*path, key)) for key, item in value.items()}
        if isinstance(value, list):
            return [encode(item, (*path, index)) for index, item in enumerate(value)]
        return copy.deepcopy(value)

    encoded = encode(request)

    def reference_counts(value, result):
        if isinstance(value, dict):
            if set(value) == {REF_KEY}:
                result[value[REF_KEY]] += 1
            else:
                for item in value.values():
                    reference_counts(item, result)
        elif isinstance(value, list):
            for item in value:
                reference_counts(item, result)

    def inline(value, replacements):
        if isinstance(value, dict):
            if set(value) == {REF_KEY} and value[REF_KEY] in replacements:
                return inline(copy.deepcopy(replacements[value[REF_KEY]]), replacements)
            return {key: inline(item, replacements) for key, item in value.items()}
        if isinstance(value, list):
            return [inline(item, replacements) for item in value]
        return value

    # Sharing a parent makes many of its children single-use. Inline those
    # children rather than require the model to follow needless pointer chains.
    while shared:
        uses = Counter()
        reference_counts(encoded, uses)
        for item in shared.values():
            reference_counts(item, uses)
        single = {key: item for key, item in shared.items() if uses[key] < 2}
        if not single:
            break
        encoded = inline(encoded, single)
        shared = {key: inline(item, single) for key, item in shared.items() if key not in single}
    if shared or source_values:
        encoded[META_KEY] = {"encoding": VERSION, "values": {key: shared[key] for key in sorted(shared)}}
        if source_values:
            encoded[META_KEY]["evidence_sources"] = source_values
    return encoded


def decode_finished_character_context(encoded: dict[str, Any]) -> dict[str, Any]:
    """Exact reconstruction for tests/audits, never a model-output normalizer."""
    if not isinstance(encoded, dict):
        raise ValueError("encoded finished context must be an object")
    metadata = encoded.get(META_KEY)
    if metadata is None:
        return copy.deepcopy(encoded)
    if not isinstance(metadata, dict) or metadata.get("encoding") not in {VERSION, LEGACY_VERSION} or not isinstance(metadata.get("values"), dict):
        raise ValueError("unknown finished context encoding")
    values = metadata["values"]
    source_values = metadata.get("evidence_sources", {})
    if not isinstance(source_values, dict):
        raise ValueError("invalid finished evidence-source directory")
    cache = {}

    def expand(value, path=(), active=frozenset()):
        if _literal(path, value):
            return copy.deepcopy(value)
        if isinstance(value, dict):
            if set(value) == {REF_KEY}:
                key = value[REF_KEY]
                if not isinstance(key, str) or key not in values or key in active:
                    raise ValueError("missing or cyclic finished shared-context reference")
                if key not in cache:
                    cache[key] = expand(values[key], path, active | {key})
                return copy.deepcopy(cache[key])
            return {key: expand(item, (*path, key), active) for key, item in value.items()}
        if isinstance(value, list):
            return [expand(item, (*path, index), active) for index, item in enumerate(value)]
        return copy.deepcopy(value)

    def restore_sources(value, path=()):
        if _literal(path, value):
            return copy.deepcopy(value)
        if isinstance(value, dict):
            if EVIDENCE_SOURCE_REF in value:
                reference = value[EVIDENCE_SOURCE_REF]
                fields = source_values.get(reference) if isinstance(reference, str) else None
                if (not isinstance(fields, list) or len(fields) != len(EVIDENCE_SOURCE_FIELDS)
                        or any(not isinstance(field, list) or len(field) != 3 for field in fields)):
                    raise ValueError("missing or invalid finished evidence-source reference")
                remainder = [(key, restore_sources(item, (*path, key))) for key, item in value.items()
                             if key != EVIDENCE_SOURCE_REF]
                size = len(remainder) + len(fields)
                positions, keys = set(), set()
                for position, key, item in fields:
                    if (type(position) is not int or not 0 <= position < size or position in positions
                            or key not in EVIDENCE_SOURCE_FIELDS or key in keys or key in value
                            or not isinstance(item, str)):
                        raise ValueError("invalid finished evidence-source field order")
                    positions.add(position)
                    keys.add(key)
                slots = {position: (key, item) for position, key, item in fields}
                remaining = iter(remainder)
                return dict(slots[index] if index in slots else next(remaining) for index in range(size))
            return {key: restore_sources(item, (*path, key)) for key, item in value.items()}
        if isinstance(value, list):
            return [restore_sources(item, (*path, index)) for index, item in enumerate(value)]
        return value

    return restore_sources(expand({key: item for key, item in encoded.items() if key != META_KEY}))


FINISHED_CHARACTER_INPUT_NOTE = (
    "\n\n## 成品角色输入共享目录与补丁空值\n"
    "finished_shared_context仅去重完全相同的输入数据。遇到单字段对象shared_context_ref，"
    "按其值在finished_shared_context.values查取并就地阅读；它不是证据ID、来源或输出字段。"
    "仅展开当前target自身字段可达的引用，其他target的证据不可借用；共享目录不新增身份授权。"
    "target_ref/name、evidence_source_whitelist源三元组、lineage和导演控制字段保持字面原值。"
    "输出仍用原canonical合同及真实源三元组，不输出共享ref或目录。可选字段null表示本次不提交，"
    "应从changes省略并不保留该路径注解；[]表示已知空集合，必须原样保留并按集合根路径注解，"
    "不能当作null或未知而删除。没有实际提交的字段不生成annotation，不虚构值来凑注解。"
    "证据中的evidence_source_ref只把重复来源四元组移到同目录evidence_sources，"
    "每项按给定字段名读取真实source_type/source_ref/source_sha256/version_ref；"
    "quote、证据key、定位坐标、要求正文、范围和阶段均完整保留，它不新增本target的身份授权。"
    "target.finished_asset_contract.allowed_linked_assets给出本目标允许关联的道具，"
    "linked_asset_ref必须逐字使用目录的FBP编号；entity_id的PROP编号只是同一道具的实体别名，"
    "不是人物关系或母子引用。人物关系与asset_lineage仍逐字使用合法CHR target_ref。"
    "relative_scale.comparison_target_ref也只引用角色名册里的CHR；以道具或场域作比例参照时，"
    "使用environment_anchor描述真实参照，不把PROP/FBP/LOC填进人物比较ID。"
    "成品中的未知外貌本身不是事实冲突：在既有剧情、同一身体连续性和导演约束下，"
    "可自主提出可撤销的designed外观候选，标明非原文事实并交普通审核；不得强制人形、"
    "固定物种或把characters/creatures生产分组当解剖形态。只有真实互斥身体事实、身份歧义"
    "或导演锁冲突等不能安全设计的问题仍提交needs_director；不代替导演批准或伪造已确认规格。"
)
