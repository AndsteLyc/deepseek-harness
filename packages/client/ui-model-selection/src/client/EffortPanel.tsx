/** Reasoning-effort preview and controls for the composer's current model. */
import { type CSSProperties, type PointerEvent, type ReactNode, useCallback, useRef, useState } from 'react'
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
  showSpeedMenu: boolean
  disabled: boolean
  pending: boolean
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
export function EffortPanel({ children, efforts, effort, effortLabel, speed, speedLabel, showSpeedMenu, disabled, pending, canReset,
  onModel, onSpeed, onReset, onEffort, t }: PanelProps) {
  const [preview, setPreview] = useState<number | null>(null)
  const [hovered, setHovered] = useState<{ stop: number; onDot: boolean } | null>(null)
  const pointer = useRef<number | null>(null)
  const selected = efforts.findIndex(option => option.id === effort)
  const index = preview ?? Math.max(0, selected)
  const max = efforts.length - 1
  const rawLabel = (preview === null ? efforts[selected]?.name : efforts[preview]?.name) ?? effortLabel
  const level = rawLabel === undefined ? undefined : levelNames.get(rawLabel.trim().toLowerCase())
  const label = level === undefined ? rawLabel : t(level)
  const progress = max > 0 ? Math.min(index / max, 1) : 0
  const position: CSSProperties & Record<'--effort-progress', number> = { '--effort-progress': progress }
  const syncParticleSpeed = useCallback((element: { getAnimations?: Element['getAnimations'] } | null) => {
    // Changing the playback rate preserves the particle positions between stops.
    for (const drift of element?.getAnimations?.({ subtree: true }) ?? []) {
      drift.updatePlaybackRate(8 / (8 - 5 * progress))
    }
  }, [progress])
  const updateHover = (event: PointerEvent<HTMLInputElement>): void => {
    if (event.pointerType === 'touch' || event.buttons !== 0 || disabled || pending || max <= 0) {
      setHovered(null)
      return
    }
    const input = event.currentTarget
    const { left, top, width, height } = input.getBoundingClientRect()
    const radius = height / 2
    const step = (width - height) / max
    const x = event.clientX - left - radius
    const y = event.clientY - top - radius
    const distance = (stop: number) => Math.hypot(x - stop * step, y)
    const nearest = Math.max(0, Math.min(max, Math.round(x / step)))
    const stop = distance(input.valueAsNumber) <= radius ? input.valueAsNumber : nearest
    const distanceToStop = distance(stop)
    if (distanceToStop <= radius) {
      const onDot = distanceToStop <= 4
      if (hovered?.stop !== stop || hovered.onDot !== onDot) setHovered({ stop, onDot })
    } else {
      setHovered(null)
    }
  }
  const commit = (next: number): void => {
    const choice = efforts[next]
    if (!disabled && !pending && choice !== undefined && next !== selected) onEffort(choice.id)
  }
  const cancelPreview = (): void => {
    pointer.current = null
    setPreview(null)
  }
  return <>
    <div className={css.panelHeader}>
      {speedLabel !== undefined && <Tooltip label={speedLabel} side="top" delayMs={500} portal>
        <button type="button" data-model-pane="speed" className={css.speedButton} aria-label={speedLabel}
          aria-haspopup={showSpeedMenu ? 'menu' : undefined} aria-disabled={(!showSpeedMenu && (disabled || pending)) || undefined} onClick={onSpeed}>
          <SpeedBolt speed={speed} />
        </button>
      </Tooltip>}
      <button type="button" data-model-pane="model" className={css.modelButton} onClick={onModel}>
        {label !== undefined && <span className={css.effortValue} aria-hidden={max >= 0 || undefined}>{label}</span>}
        <span className={css.modelButtonRow}>
          <span className={css.modelButtonLabel}>{children}</span>
          <IconChevronRightOutlineRegular size={12} className={css.cellChevron} />
        </span>
      </button>
      {max >= 0 && <Tooltip label={t('effort.reset')} side="top" delayMs={500} portal>
        <button type="button" className={css.resetButton} aria-label={t('effort.reset')} disabled={disabled || pending || !canReset} onClick={onReset}>
          <IconRefreshOutlineRegular size={16} />
        </button>
      </Tooltip>}
    </div>
    {max >= 0 && <div className={css.effortSlider} style={position}>
      <div className={css.effortMarks} aria-hidden="true">
        <div className={css.effortParticles} ref={syncParticleSpeed}
          onAnimationStart={event => syncParticleSpeed(event.currentTarget)} />
        {efforts.map((option, i) => <i key={option.id === undefined ? 'default' : `id:${option.id}`}
          data-filled={i <= index ? '' : undefined} data-hovered={hovered?.stop === i && hovered.onDot && i !== index ? '' : undefined} />)}
      </div>
      <input type="range" className={css.effortInput} min={0} max={max} step={1} value={index}
        aria-label={t('effort.choose')} aria-valuetext={label} disabled={disabled || max === 0} aria-disabled={pending || undefined}
        data-hovered={hovered?.stop === index ? '' : undefined} onPointerEnter={updateHover} onPointerMove={updateHover}
        onPointerLeave={() => { setHovered(null) }} onPointerDown={(event) => {
          setHovered(null)
          if (pending) { event.preventDefault(); return }
          if (event.button > 0 || pointer.current !== null) return
          // The native thumb owns capture so WebKit continues emitting input while dragging.
          pointer.current = event.pointerId
        }}
        onChange={(event) => {
          if (pending) return
          const next = event.currentTarget.valueAsNumber
          if (pointer.current === null) commit(next)
          else setPreview(next)
        }}
        onPointerUp={(event) => {
          if (pointer.current !== event.pointerId) return
          updateHover(event)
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
            case 'PageUp': case 'PageDown':
              if (pending) event.preventDefault()
              return
            default: return
          }
          event.preventDefault()
          event.stopPropagation()
          setHovered(null)
          commit(next)
        }}
      />
    </div>}
  </>
}
