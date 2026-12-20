# Architecture / 通用版架构

```mermaid
flowchart LR
    A[UTF-8 text or JSON] --> B[Parser]
    B --> C[Scene and shot sequence]
    C --> D[Speaker and continuity validation]
    S[Optional original dialogue] --> E[Literal per-speaker comparison]
    D --> E
    E --> F[Preview with diagnostics]
    F --> G[HTML report]
    F --> H[JSON output]
    W[Production stage definitions] --> G
```

## Trust boundaries

- **Core:** `aigc_director.services.finished_script_import_service` parses a draft in
  memory. It does not require studio storage, credentials, model endpoints or a database.
- **Dialogue:** `services.dialogue` only runs when a separate original is supplied.
  It compares exact text per speaker, including punctuation. It is not semantic
  analysis and does not infer who spoke unlabelled prose.
- **Domains:** `domain.stage_gate` describes workflow dependencies; the view
  is not a permissions engine. `domain.shot`, `domain.assets` and
  `domain.image_derivations` provide optional typed models. Shot numbering
  helpers require the caller's own schema and transaction; the CLI never calls them.
- **JavaScript:** modules under `frontend/src/features` are independent building
  blocks for a host UI. No web server or hidden studio backend is included.
  Candidate dispatch accepts caller-supplied callbacks. Use mocks for testing.

文本和 JSON 先转换为同一组场景、镜头和台词，再按镜号检查跨镜接续。
只有显式提供独立原稿时才执行逐人比对。HTML 和 JSON 是预检结果，不会写入审核、
投递生产任务或改动输入文件。镜头时间枚举由 Python 和 JS 共用一份 JSON 合同。
