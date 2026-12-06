---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-06-session-service-tier-removal

English | [中文](2026-12-06-session-service-tier-removal.zh.md)

## Summary

Removes the optional `serviceTier` property from persisted `model/selection` records and request-header configuration; Session format remains V4.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

Both roots remain on Session format V4. An older fork log may carry `serviceTier` in `model/selection` or in the request-header `config`. The current codec accepts that optional value, and the model-selection fold keeps only provider, model, and reasoning effort, so the pending selection never retains a tier. Readers of new records accept the absent property because it was optional and dispatch through the provider default. Older readers likewise treat the absent property as optional, recover provider, model, and reasoning effort, and use their existing provider-default dispatch. Neither writers nor readers require a new log format version.

<a id="verification"></a>
## Verification

A temporary Vitest reproduction parsed the SDK `session.v4.jsonl` from historical release `fork-v0.2.2-rc.5-r47653349463.1` through the strict current Session codec and the model-selection fold. Both `serviceTier: priority` entries were accepted; the projection and pending selection retained provider, model, and reasoning effort and discarded the tier. The same case failed a pending-tier leak assertion before the fold normalization. The final scoped check passed 40 tests, including the permanent [`model-selection.spec.ts`](../../packages/core/agent/tests/model-selection.spec.ts) and request-reconstruction suites, and lint reported 0 errors and 0 warnings. Independent cache verification confirmed checkpoint version 5 evicts the prior v3/v4 caches; replay restores without an active tier.

<a id="dev-note"></a>
## Dev Note

None.
