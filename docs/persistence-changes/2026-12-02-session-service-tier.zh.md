---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-02-session-service-tier

[English](2026-12-02-session-service-tier.md) | 中文

## 概述

Session 的模型选择记录显式指定的服务档位，使用该档位的步骤也在请求头中记录它。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-02-session-service-tier
baseline: false
changes:
  - root: "event:model/selection"
    previous: "2026-09-11-initial"
    after: "7f460f65c6e3f83e46b1ac38db7eb243d64200ca5fc1406c9469b443926c8ae2"
    decision: same-version
  - root: "event:request/header"
    previous: "2026-09-16-session-format-v4"
    after: "c300278184b4aa6628fd523f8bec1df3c30a7359520a0c1f1f38c42bbf14a595"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

V4 中这两个字段都可省略。当前读取器恢复旧 Session 时，缺省档位沿用提供方默认值。旧读取器可以读取新记录并恢复提供方、模型和推理强度。它不解析服务档位，因此在执行下一步时沿用原有的提供方默认调度。

<a id="verification"></a>
## 验证

Session 恢复测试通过，覆盖了显式推理强度和服务档位 ID 的读写，以及对无效持久化值的拒绝。SDK 的 `session-resume` 快照通过了跨进程恢复验证。首次请求记录 `priority`，切换模型后的请求省略了服务档位。

<a id="dev-note"></a>
## 开发备注

无。
