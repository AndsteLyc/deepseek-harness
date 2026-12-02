---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-02-session-service-tier

English | [中文](2026-12-02-session-service-tier.zh.md)

## Summary

Records an explicit service tier in a Session’s model selection and in the request header for a step that uses it.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

Both fields are optional in V4. A current reader of an older Session follows the provider default when the field is absent. An older reader can read a new record and recover its provider, model, and reasoning effort. When that reader starts another step, it uses its existing provider-default scheduling because it does not interpret the tier.

<a id="verification"></a>
## Verification

The Session seed tests passed for explicit reasoning and service tier IDs and for invalid persisted values. The SDK `session-resume` snapshot passed through two processes. The first request recorded `priority`, and the request after changing models omitted the tier.

<a id="dev-note"></a>
## Dev Note

None.
