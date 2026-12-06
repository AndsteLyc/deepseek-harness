---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-06-session-service-tier-removal

[English](2026-12-06-session-service-tier-removal.md) | 中文

## 概述

从持久化的 `model/selection` 记录和请求头配置中移除可选的 `serviceTier` 属性；Session 格式仍为 V4。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-06-session-service-tier-removal
baseline: false
changes:
  - root: "event:model/selection"
    previous: "2026-12-02-session-service-tier"
    after: "35203ba7ad5ef6f97d556b85df20ae98f04f09c65748cecdf8eefdb8b6405ffc"
    decision: same-version
  - root: "event:request/header"
    previous: "2026-12-02-session-service-tier"
    after: "4208123b50df5006b181481ab45fcf1cde807b88d3fd4d340090bc2e202fac41"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

两个根都保持 Session 格式 V4。旧 fork 日志可能在 `model/selection` 或请求头 `config` 中带有 `serviceTier`。当前编解码器接受该可选值，模型选择折叠只保留 provider、model 和 reasoningEffort，因此待请求选择不会保留服务档位。读取新记录时，该字段原本可选，缺失时按提供方默认调度。旧读取器同样将缺失字段视为可选，恢复提供方、模型和推理强度，并沿用其原有的提供方默认调度。写入方和读取方都不需要新的日志格式版本。

<a id="verification"></a>
## 验证

临时 Vitest 复现通过严格当前 Session 编解码器和模型选择折叠解析了历史发布 `fork-v0.2.2-rc.5-r47653349463.1` 的 SDK `session.v4.jsonl`。两条 `serviceTier: priority` 均被接受；投影和待请求模型保留 provider、model 和 reasoningEffort 并丢弃服务档位。同一用例在折叠归一化前未通过待请求档位泄漏断言。最终定向检查通过 40 个测试，包括永久性的 [`model-selection.spec.ts`](../../packages/core/agent/tests/model-selection.spec.ts) 和 request-reconstruction 用例；lint 为 0 个错误、0 个警告。独立缓存验证确认 checkpoint 版本 5 会淘汰先前的 v3/v4 缓存；重放恢复后不保留活动档位。

<a id="dev-note"></a>
## 开发备注

无。
