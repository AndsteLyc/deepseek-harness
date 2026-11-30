/** One foreground key hold, with release and cancellation kept distinct. */
import { isHoldKey, isPhysicalModifier } from '../binding.ts'
import type { ShortcutContext, ShortcutHoldSession } from './types.ts'

type ResolveHold = (code: string, context: ShortcutContext) => (() => ShortcutHoldSession | undefined) | undefined

/** Tracks the claimed key and the operation it started. */
export class HoldInput {
  private current: { code: string; session: ShortcutHoldSession | undefined } | undefined

  constructor(private readonly resolve: ResolveHold) {}

  /**
   * Start an eligible hold or cancel it when another key arrives. Modifier edges pass through for ordinary chords.
   * @param event - product document's physical keydown.
   * @param guarded - whether composition or another input owner has this event.
   * @param context - lazily resolve the focused product control.
   */
  keydown(event: KeyboardEvent, guarded: boolean, context: () => ShortcutContext): void {
    const { code } = event
    if (guarded) { this.reset(); return }
    if (this.current !== undefined) {
      if (code !== this.current.code) this.reset()
      else if (!isPhysicalModifier(code)) event.preventDefault()
      return
    }
    if (event.repeat || !isHoldKey(code)) return
    const modifier = code.toLowerCase().replace(/(left|right)$/u, '')
    if ((event.altKey && modifier !== 'alt') || (event.ctrlKey && modifier !== 'control')
      || (event.metaKey && modifier !== 'meta') || (event.shiftKey && modifier !== 'shift')) return
    const start = this.resolve(code, context())
    if (start === undefined) return
    if (!isPhysicalModifier(code)) event.preventDefault()
    this.current = { code, session: start() }
  }

  /**
   * Settle the hold only on release of its original physical key.
   * @param event - product document's physical keyup.
   */
  keyup(event: KeyboardEvent): void {
    if (event.code !== this.current?.code) return
    if (!isPhysicalModifier(event.code)) event.preventDefault()
    this.clear()?.release()
  }

  /** Cancel the hold when the input owner changes. */
  reset(): void { this.clear()?.cancel() }

  private clear(): ShortcutHoldSession | undefined {
    const current = this.current
    this.current = undefined
    return current?.session
  }
}
