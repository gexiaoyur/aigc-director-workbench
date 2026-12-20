# Input and output / 输入输出合同

Use UTF-8. Plain-text and JSON examples: [text](../examples/lantern.txt) ·
[JSON](../examples/lantern.json) · [original dialogue](../examples/lantern-original.txt) ·
[intentional errors](../examples/broken.txt).

## Text

Use one scene heading per scene, e.g. `场景1`, and an independent heading
for each shot, e.g. `镜头01`. Start both counters at one. Number shots
continuously across scenes. Put an optional title in Chinese book brackets.
A new scene needs at least one shot. State each field once. Missing optional
source fields produce warnings. Use `无` for no dialogue or subtitles.

| Chinese field | JSON key | Meaning |
|---|---|---|
| 地点、时间 | location, time | Location and time |
| 出场人物、空间关系、场景光线 | characters, space, lighting | Scene context |
| 出镜人物及状态、景别 | characters, shot_size | Visible subjects and framing |
| 机位与运镜 | camera | Position and motion, separated by ／ |
| 画面与动作 | action | Required, nonempty visual action |
| 台词、声音、字幕 | dialogue, sound, subtitle | Speaker lines, sound and captions |

Use `台词：守灯人〔画内，跨镜〕：等风停了，` followed in a later shot by
`台词：守灯人〔画外，接镜头01〕：我们就出发。`. Put additional speaker lines
under the same 台词 field. Only earlier shots with the same speaker are valid
continuation targets. JSON uses schema version 1, a scenes array, integer
scene_no and shot_no, and a shots array per scene. IDs are not accepted.

## Optional original

Supply a plain dialogue script, not an annotated storyboard JSON document.
Use one `人物：正文` per line. Narrative without a colon is ignored. Unknown
colon-prefixed labels can be interpreted as speakers. Surrounding whitespace
is trimmed; quoted speech follows the workbench's quote parser. Spoken segments
are concatenated in order for each speaker. This allows cuts within a line but
does not check the relative order of **different** speakers or match actions.

单独原稿请按「说话人：台词」逐行提供，避免冒号开头的非台词注释。
跨镜续接须同一说话人。按人合并后逐字比较，标点也计入位置，从 1 开始。
请勿把逐人一致误解为对剧情、说话顺序、口型或创作质量的审核。

## CLI contract

- `--aspect`: 16:9 (default), 9:16, 1:1, 4:3, 3:4, or 21:9.
- `--json`: emits UTF-8 JSON to stdout, including `scenes`, `issues`,
  `warnings`, `can_import`, `preview_hash` and `dialogue_check`.
  Comparison states: `not_requested`, `match`, `mismatch`.
- `--html PATH`: writes a new local report. Never overwrites a file.
- Each input is limited to four million characters and 16 million bytes.
- Exit 0: passed (warnings possible). Exit 1: blocking diagnostics.
  Exit 2: invalid arguments, malformed input or I/O error, sent to stderr.
- A match is not approval. Always check `can_import` and blocking diagnostics.
