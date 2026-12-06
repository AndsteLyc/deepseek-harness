/** Reasoning-effort preview and controls for the composer's current model. */
import { type CSSProperties, type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { IconChevronRightOutlineRegular, IconRefreshOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { advanceEffortSnap, effortAppearance, effortProgress, effortStop } from './effortMotion.ts'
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

function setStarRate(element: Element | null, rate: number, subtree = false): void {
  for (const animation of element?.getAnimations?.({ subtree }) ?? []) {
    if (animation.playbackRate !== rate) animation.updatePlaybackRate(rate)
  }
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
  const [snap, setSnap] = useState<{ stop: number; position: number } | null>(null)
  const [hovered, setHovered] = useState<{ stop: number; onDot: boolean } | null>(null)
  const pointer = useRef<number | null>(null)
  const frame = useRef<number | null>(null)
  const starField = useRef<HTMLDivElement>(null)
  const selected = efforts.findIndex(option => option.id === effort)
  const max = efforts.length - 1
  const targetProgress = effortProgress(preview ?? selected, max)
  const index = effortStop(targetProgress, max)
  const rawLabel = efforts[preview === null ? selected : index]?.name ?? effortLabel
  const level = rawLabel === undefined ? undefined : levelNames.get(rawLabel.trim().toLowerCase())
  const label = level === undefined ? rawLabel : t(level)
  // A rejected selection restores its authoritative stop even if the animation is still settling.
  const activeSnap = snap?.stop === selected ? snap : null
  const progress = preview === null ? activeSnap?.position ?? targetProgress : targetProgress
  const appearance = effortAppearance(progress, max)
  const sliderStyle: CSSProperties & Record<`--effort-${string}`, number> = {
    '--effort-progress': progress,
    '--effort-energy': appearance.energy,
    '--effort-violet-amount': appearance.violet,
    '--effort-depth': appearance.depth,
    '--effort-star-opacity': appearance.starOpacity,
  }
  useEffect(() => { setStarRate(starField.current, appearance.rate, true) }, [appearance.rate])
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
  }, [])
  const stopSnap = (): void => {
    if (frame.current === null) return
    cancelAnimationFrame(frame.current)
    frame.current = null
    setSnap(null)
  }
  const snapToStop = (position: number, stop: number): void => {
    const target = effortProgress(stop, max)
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    if (Math.abs(position - target) < 0.0015 || reducedMotion?.matches) return
    let motion = { position, velocity: 0, target }
    let previousTime = performance.now()
    setSnap({ stop, position })
    function animate(time: number): void {
      const next = advanceEffortSnap(motion, (time - previousTime) / 1000)
      if (next === null || reducedMotion?.matches) {
        frame.current = null
        setSnap(null)
        return
      }
      motion = next
      previousTime = time
      setSnap({ stop, position: motion.position })
      frame.current = requestAnimationFrame(animate)
    }
    frame.current = requestAnimationFrame(animate)
  }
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
    const active = effortStop(effortProgress(input.valueAsNumber, max), max)
    const stop = distance(active) <= radius ? active : nearest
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
  const cancelPreview = (event: PointerEvent<HTMLInputElement>): void => {
    if (pointer.current !== event.pointerId) return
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
    {max >= 0 && <div className={css.effortSlider} style={sliderStyle} data-effort-energy={appearance.energy > 0 ? '' : undefined}>
      <div className={css.effortMarks} aria-hidden="true">
        <div className={css.effortParticles} data-effort-fill="">
          <span className={css.effortEnergy} />
          <div className={css.effortStarField} ref={starField} onAnimationStart={(event) => {
            if (event.target instanceof Element) setStarRate(event.target, appearance.rate)
          }}>
            {appearance.stars.map((star) => {
              const starStyle: CSSProperties & Record<`--star-${string}`, number | string> = {
                top: `${star.height}%`,
                animationDuration: `${star.duration}s`,
                animationDelay: `${-star.phase * star.duration}s`,
                '--star-rest-x': `${(1 - star.phase) * 100}%`,
                '--star-scale': star.scale,
                '--star-opacity': star.opacity,
              }
              return <span key={star.rank} className={css.effortStar} data-effort-star="" style={starStyle} />
            })}
          </div>
        </div>
        {efforts.map((option, i) => <i key={option.id === undefined ? 'default' : `id:${option.id}`}
          data-filled={i <= index ? '' : undefined} data-hovered={hovered?.stop === i && hovered.onDot && i !== index ? '' : undefined} />)}
      </div>
      <input type="range" className={css.effortInput} min={0} max={max} step={preview === null && activeSnap === null ? 1 : 'any'}
        value={activeSnap === null || preview !== null ? preview ?? Math.max(0, selected) : activeSnap.position * max}
        aria-label={t('effort.choose')} aria-valuetext={label} aria-valuenow={activeSnap === null ? undefined : index}
        disabled={disabled || max === 0} aria-disabled={pending || undefined}
        data-hovered={hovered?.stop === index ? '' : undefined} onPointerEnter={updateHover} onPointerMove={updateHover}
        onPointerLeave={() => { setHovered(null) }} onPointerDown={(event) => {
          setHovered(null)
          if (pending) { event.preventDefault(); return }
          if (event.button > 0 || pointer.current !== null) return
          // The native thumb owns capture so WebKit continues emitting input while dragging.
          pointer.current = event.pointerId
          setPreview(event.currentTarget.valueAsNumber)
          stopSnap()
        }}
        onChange={(event) => {
          if (pending) return
          const next = event.currentTarget.valueAsNumber
          if (pointer.current === null) commit(effortStop(effortProgress(next, max), max))
          else setPreview(next)
        }}
        onPointerUp={(event) => {
          if (pointer.current !== event.pointerId) return
          const position = effortProgress(event.currentTarget.valueAsNumber, max)
          const next = effortStop(position, max)
          updateHover(event)
          cancelPreview(event)
          if (!disabled && !pending) snapToStop(position, next)
          commit(next)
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
          stopSnap()
          commit(next)
        }}
      />
    </div>}
  </>
}
