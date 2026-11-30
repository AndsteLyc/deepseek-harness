/** Main-document keyboard adapter; local controls arbitrate before window bubbling. */
import { modalSelector, observeComposition } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ShortcutContext, ShortcutFixedInput } from './types.ts'
import type { ShortcutRegistry } from './registry.ts'
import type { ShortcutPlatform, ShortcutRuntime } from '../protocol.ts'
import type { HoldInput } from './hold.ts'

/**
 * Detect the visiting device, never the server operating system.
 * @param document - product document, marked by Electron preload when present.
 * @param navigator - browser device identification.
 * @returns explicit runtime and platform for default resolution.
 */
export function detectEnvironment(document: Document, navigator: Navigator): {
  runtime: ShortcutRuntime
  platform: ShortcutPlatform
} {
  const desktop = document.documentElement.dataset.platform
  const device = desktop ?? navigator.platform
  return { runtime: desktop === undefined ? 'web' : 'desktop',
    platform: /darwin|mac|iphone|ipad/iu.test(device) ? 'macos' : /win/iu.test(device) ? 'windows' : 'linux' }
}

/**
 * Install document composition tracking, modal-cache invalidation, and dispatch after local handlers.
 * @param window - input window owned by the client plugin.
 * @param shortcuts - command registry for this window.
 * @param fixed - optional fixed-sequence consumer after local controls.
 * @param native - native input owns configurable presses. DOM input still feeds fixed actions and holds.
 * @param hold - foreground hold owner, when hold commands are available.
 * @returns disposer releasing every listener, the modal observer, and cached nodes.
 */
export function installKeyboard(window: Window, shortcuts: Pick<ShortcutRegistry, 'dispatch' | 'runtime' | 'platform'>,
  fixed?: (input: ShortcutFixedInput) => void, native = false, hold?: HoldInput): () => void {
  const document = window.document
  const composition = observeComposition(document)
  // Each guard consumes its own composition-ending keydown.
  const holdInput = hold === undefined ? undefined : { gesture: hold, composition: observeComposition(document) }
  let pending = false
  let pendingTimer: number | undefined
  const reset = (): void => { fixed?.({ type: 'reset' }) }
  const resetInput = (): void => { reset(); hold?.reset() }
  let deadKey = false
  let dialogs: NodeListOf<HTMLElement> | undefined
  const blur = (): void => { deadKey = false; resetInput() }
  const visibility = (): void => { if (document.hidden) hold?.reset() }
  const keyup = (event: KeyboardEvent): void => { hold?.keyup(event) }
  const containsModal = (node: Node): boolean => node instanceof Element
    && (node.matches(modalSelector) || node.querySelector(modalSelector) !== null)
  const changedModals = (records: MutationRecord[]): void => {
    if (records.length > 0) dialogs = undefined
    if (records.some(record => record.type === 'attributes'
      ? record.attributeName === 'data-menu-popup' || record.oldValue === 'dialog' || record.oldValue === 'true' || containsModal(record.target)
      : [...record.addedNodes, ...record.removedNodes].some(containsModal))) resetInput()
  }
  const observer = new MutationObserver(changedModals)
  observer.observe(document.documentElement, { childList: true, subtree: true,
    attributes: true, attributeFilter: ['role', 'aria-modal', 'data-menu-popup'], attributeOldValue: true })
  const capture = (event: KeyboardEvent): void => {
    if (pending) reset()
    window.clearTimeout(pendingTimer)
    changedModals(observer.takeRecords())
    holdInput?.gesture.keydown(event, holdInput.composition.guards(event) || deadKey || event.key === 'Dead'
      || event.getModifierState('AltGraph') || event.defaultPrevented, () => contextFor(event))
    pending = true
    // Native event listeners can yield a microtask checkpoint before bubbling.
    pendingTimer = window.setTimeout(() => {
      pending = false
      pendingTimer = undefined
      reset()
    }, 0)
  }
  const contextFor = (event: KeyboardEvent): ShortcutContext => {
    const target = event.composedPath().find(value => value instanceof Element)
    const element = target instanceof Element ? target : document.activeElement
    const region = element?.closest('.xterm') ? 'terminal'
      : element?.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') ? 'editable' : 'page'
    dialogs ??= document.querySelectorAll<HTMLElement>(modalSelector)
    const top = dialogs[dialogs.length - 1]
    return { region, modal: top === undefined ? null : top.dataset.shortcutModal ?? 'other', target: element }
  }
  const keydown = (event: KeyboardEvent): void => {
    window.clearTimeout(pendingTimer)
    pendingTimer = undefined
    pending = false
    // Local handlers can change modals before MutationObserver delivers its records.
    changedModals(observer.takeRecords())
    const context = contextFor(event)
    const guarded = composition.guards(event) || deadKey
      || event.getModifierState('AltGraph')
    const isDead = event.key === 'Dead'
    // macOS can report Option+Command+N as Dead outside input-method composition.
    const commandDeadKey = isDead && shortcuts.runtime === 'web' && shortcuts.platform === 'macos'
      && event.code === 'KeyN' && event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey
    deadKey = isDead
    const gesture = { code: event.code, control: event.ctrlKey, alt: event.altKey, shift: event.shiftKey,
      meta: event.metaKey, repeat: event.repeat, composing: guarded || isDead, defaultPrevented: event.defaultPrevented }
    const consume = (): void => {
      event.preventDefault()
      if (commandDeadKey) deadKey = false
    }
    fixed?.({ type: 'keydown', gesture, context, consume })
    if (native) return
    shortcuts.dispatch({ ...gesture, composing: guarded || (isDead && !commandDeadKey),
      defaultPrevented: event.defaultPrevented }, context, consume)
  }
  document.addEventListener('compositionstart', resetInput, true)
  document.addEventListener('compositionend', resetInput, true)
  document.addEventListener('focusin', resetInput, true)
  document.addEventListener('visibilitychange', visibility)
  document.addEventListener('pointerdown', reset, true)
  window.addEventListener('keydown', capture, true)
  window.addEventListener('keydown', keydown)
  window.addEventListener('keyup', keyup, true)
  window.addEventListener('blur', blur)
  return () => {
    pending = false
    window.clearTimeout(pendingTimer)
    observer.disconnect()
    dialogs = undefined
    composition.dispose()
    holdInput?.composition.dispose()
    hold?.reset()
    document.removeEventListener('compositionstart', resetInput, true)
    document.removeEventListener('compositionend', resetInput, true)
    document.removeEventListener('focusin', resetInput, true)
    document.removeEventListener('visibilitychange', visibility)
    document.removeEventListener('pointerdown', reset, true)
    window.removeEventListener('keydown', capture, true)
    window.removeEventListener('keydown', keydown)
    window.removeEventListener('keyup', keyup, true)
    window.removeEventListener('blur', blur)
  }
}
