---
kind: upgrade-guide
description: "保存单独的修饰键后，读取快捷键偏好需要支持 schema 版本 3。"
---

# 单独的修饰键使用快捷键 schema 版本 3

[English](guide.md) | 中文

## 变更

为长按操作保存单独的修饰键（例如右侧 Command）时，快捷键偏好文档会升级到 schema 版本 3。较早的版本无法读取版本 3。新版本可以读取已有的版本 1 和 2，并保留已保存的键位。

## 迁移

1. 如果需要回退到较早的版本，请在保存单独的修饰键前备份 Desktop 的 `userData/keybindings.json`，或 Web 的 localStorage 项 `dsh.keybindings.v1`。
2. 打开“设置 → 通用 → 快捷键”，确认已有快捷键仍然显示。如果回退到较早的版本，恢复备份并重新打开应用。
