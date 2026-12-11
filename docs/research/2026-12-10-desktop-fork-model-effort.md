---
id: project.faber-cache.research.desktop-fork-model-effort
type: research
status: verified
last_updated: 2026-12-11
---

# Desktop app: does a fork read its base after a model or effort change? (2026-12-10)

> **Purpose:** answer feature 06 `R-05`. Setup as in [desktop-fork-signal](2026-12-10-desktop-fork-signal.md): Claude desktop app (Code tab), the same scratch folder and `/base-ready` skill. Base **B** on `claude-haiku-5-5`, effort low. Three forks of B made with the app's Fork action within two minutes, each changed in the picker before its first message: **FA** unchanged, **FB** effort medium, **FC** model Sonnet (`claude-sonnet-5-5`, effort unchanged). Each fork sent one short message. Effort per request is from the `Stop` hook input; cache numbers from the session files (read by the measurer).

---

## 1. Results

| Session | Model, effort | in | write | read |
| :--- | :--- | ---: | ---: | ---: |
| B, last request | Haiku, low | 2 | 786 | 63,232 |
| FA, first own request | Haiku, low | 2 | 508 | 64,018 |
| FB, first own request | Haiku, **medium** | 2 | 622 | 64,018 |
| FC, first own request | **Sonnet**, low | 2 | 65,078 | 0 |

1. **Effort change: no effect on the cache.** FB read the whole base, like FA, and wrote only its own part.
2. **Model change: a full rewrite.** FC read nothing, not even the app's shared head, and wrote the whole base (65,078 tokens) at Sonnet's write price. The cache is per model.
3. B's first request read 33,416 tokens of shared head that sessions of an earlier test (51 minutes before) had written.

## 2. What this means

1. One desktop base serves one model; on Haiku 5.5 an effort change kept the cache (one run; the docs say some models keep one cache per effort, so other models need their own check). Forks that should run on two models (for example Opus and Sonnet) need one base per model; switching a fork's model costs one full write of the base on the new model (here about $0.26 on Sonnet 5.5 for 65K tokens at the 1-hour write price).
2. For feature 05 (`R-05`, CLI): this suggests effort is not part of the cache key; the CLI was not measured.
