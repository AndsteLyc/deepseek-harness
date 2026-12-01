---
kind: upgrade-guide
description: "A shortcut preference document saved with a standalone modifier requires a reader that supports schema version 3."
---

# Standalone modifiers use shortcut schema version 3

English | [中文](guide.zh.md)

## Change

Saving a standalone modifier such as Right Command for a hold action updates the shortcut preference document to schema version 3. Earlier releases cannot read version 3. The new release reads existing versions 1 and 2 and keeps their saved bindings.

## Migration

1. If you need to return to an earlier release, back up `userData/keybindings.json` on Desktop or the `dsh.keybindings.v1` localStorage value on Web before saving a standalone modifier.
2. Open **Settings → General → Keyboard shortcuts** and confirm your existing shortcuts are listed. If you return to the earlier release, restore the backup and reopen the application.
