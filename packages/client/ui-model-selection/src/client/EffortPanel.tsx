/** Reasoning-effort preview and controls for the composer's current model. */
import { type CSSProperties, type ReactNode, useRef, useState } from 'react'
import { IconChevronRightOutlineRegular, IconRefreshOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelKey } from './locales.ts'
import css from './ModelSelect.module.css'

const levelNames = new Map<string, ModelKey>([
  ['default', 'effort.level.default'], ['off', 'effort.level.off'], ['none', 'effort.level.off'],
  ['minimal', 'effort.level.minimal'], ['low', 'effort.level.low'], ['medium', 'effort.level.medium'],
  ['high', 'effort.level.high'], ['xhigh', 'effort.level.extraHigh'], ['extra high', 'effort.level.extraHigh'],
  ['max', 'effort.level.max'],
])

/**
 * Identify tiers that use a speed indicator in the composer.
 * @param name - provider's advertised tier name.
 * @returns the indicator style for Fast or Ultrafast.
 */
export function speedIndicator(name: string | undefined): 'fast' | 'ultrafast' | undefined {
  const speed = name?.toLowerCase()
  return speed === 'fast' || speed === 'ultrafast' ? speed : undefined
}

/**
 * Render the speed glyph for the current tier.
 * @param props - active speed indicator style.
 * @returns an outlined or filled lightning icon.
 */
export function SpeedBolt({ speed }: { speed: ReturnType<typeof speedIndicator> }) {
  return <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill={speed === undefined ? 'none' : 'currentColor'}
    stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" className={css.speedBolt} data-speed={speed}>
    <path d="M9.4 1.1a.55.55 0 0 1 .95.48L9 6.35h3.44c.48 0 .72.57.41.92l-6.27 7.46a.55.55 0 0 1-.95-.48l1.35-4.6H3.53a.55.55 0 0 1-.42-.91z" />
  </svg>
}

interface PanelProps extends PropsLocale<'model'> {
  children: ReactNode
  efforts: readonly { id: string | undefined; name: string }[]
  effort: string | undefined
  effortLabel: string | undefined
  speed: ReturnType<typeof speedIndicator>
  speedLabel: string | undefined
  disabled: boolean
  canReset: boolean
  onModel(): void
  onSpeed(): void
  onReset(): void
  onEffort(value: string | undefined): void
}

/**
 * Display the advertised stops and commit one selection on pointer release or keyboard input.
 * @param props - model label, current catalog choices and setting actions.
 * @returns the effort header, model and speed actions, and native range control.
 */
export function EffortPanel({ children, efforts, effort, effortLabel, speed, speedLabel, disabled, canReset,
  onModel, onSpeed, onReset, onEffort, t }: PanelProps) {
  const [preview, setPreview] = useState<number | null>(null)
  const pointer = useRef<number | null>(null)
  const selected = efforts.findIndex(option => option.id === effort)
  const index = preview ?? Math.max(0, selected)
  const max = efforts.length - 1
  const rawLabel = (preview === null ? efforts[selected]?.name : efforts[preview]?.name) ?? effortLabel
  const level = rawLabel === undefined ? undefined : levelNames.get(rawLabel.trim().toLowerCase())
  const label = level === undefined ? rawLabel : t(level)
  const position: CSSProperties & Record<'--effort-position', string> = { '--effort-position': `${max > 0 ? index / max * 100 : 0}%` }
  const commit = (next: number): void => {
    const choice = efforts[next]
    if (!disabled && choice !== undefined && next !== selected) onEffort(choice.id)
  }
  const cancelPreview = (): void => {
    pointer.current = null
    setPreview(null)
  }
  return <>
    <div className={css.panelHeader}>
      {speedLabel !== undefined && <Tooltip label={speedLabel} side="top" delayMs={500} portal>
        <button type="button" data-model-pane="speed" className={css.speedButton} aria-label={speedLabel} onClick={onSpeed}>
          <SpeedBolt speed={speed} />
        </button>
      </Tooltip>}
      <div className={css.panelSummary}>
        {label !== undefined && <div className={css.effortValue}>{label}</div>}
        <button type="button" data-model-pane="model" className={css.modelButton} onClick={onModel}>
          <span className={css.modelButtonLabel}>{children}</span>
          <IconChevronRightOutlineRegular size={12} className={css.cellChevron} />
        </button>
      </div>
      {max >= 0 && <Tooltip label={t('effort.reset')} side="top" delayMs={500} portal>
        <button type="button" className={css.resetButton} aria-label={t('effort.reset')} disabled={disabled || !canReset} onClick={onReset}>
          <IconRefreshOutlineRegular size={16} />
        </button>
      </Tooltip>}
    </div>
    {max >= 0 && <div className={css.effortSlider} style={position}>
      <div className={css.effortMarks} aria-hidden="true">
        {efforts.map((option, i) => <i key={option.id === undefined ? 'default' : `id:${option.id}`} data-filled={i <= index ? '' : undefined} />)}
      </div>
      <input type="range" className={css.effortInput} min={0} max={max} step={1} value={index}
        aria-label={t('effort.choose')} aria-valuetext={label} disabled={disabled || max === 0}
        onPointerDown={(event) => {
          if (event.button > 0 || pointer.current !== null) return
          // The native thumb owns capture so WebKit continues emitting input while dragging.
          pointer.current = event.pointerId
        }}
        onChange={(event) => {
          const next = event.currentTarget.valueAsNumber
          if (pointer.current === null) commit(next)
          else setPreview(next)
        }}
        onPointerUp={(event) => {
          if (pointer.current !== event.pointerId) return
          cancelPreview()
          commit(event.currentTarget.valueAsNumber)
        }}
        onPointerCancel={cancelPreview} onLostPointerCapture={cancelPreview}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || pointer.current !== null) return
          let next: number
          switch (event.key) {
            case 'Home': next = 0; break
            case 'End': next = max; break
            case 'ArrowUp': case 'ArrowRight': next = Math.min(index + 1, max); break
            case 'ArrowDown': case 'ArrowLeft': next = Math.max(index - 1, 0); break
            default: return
          }
          event.preventDefault()
          event.stopPropagation()
          commit(next)
        }}
      />
    </div>}
  </>
}
