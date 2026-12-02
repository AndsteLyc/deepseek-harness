/** Fixed reasoning-effort shortcut for the focused conversation. */
import type { ShortcutFixedInput } from '@deepseek-ai/dsh-client-shortcuts/client'

/** Keycaps shared by the shortcut reference and composer tooltip. */
export const effortShortcutKeys = ['Ctrl', '+', 'Shift', '+', 'M'] as const

/**
 * Open the local composer, or the sole visible composer when focus is elsewhere.
 * @param input - gesture after the window's input and composition arbitration.
 */
export function openEffortShortcut(input: ShortcutFixedInput): void {
  if (input.type !== 'keydown') return
  const { gesture, context } = input
  if (gesture.code !== 'KeyM' || !gesture.control || !gesture.shift || gesture.alt || gesture.meta
    || gesture.composing || gesture.defaultPrevented || context.modal !== null || context.region === 'terminal') return
  const target = context.target
  if (target === null || target.closest('[inert]')) return
  const region = target.closest('[data-composer-card], [data-conversation-session]') ?? target.ownerDocument
  const triggers = [...region.querySelectorAll<HTMLButtonElement>('button[data-model-trigger]')]
    .filter(button => !button.closest('[hidden], [inert]') && (button.checkVisibility?.() ?? true))
  const [trigger] = triggers
  if (triggers.length !== 1 || trigger === undefined || trigger.disabled) return
  input.consume()
  if (!gesture.repeat && trigger.getAttribute('aria-expanded') !== 'true') trigger.click()
}
