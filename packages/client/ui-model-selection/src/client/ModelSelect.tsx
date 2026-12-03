/**
 * Composer model selection shares the Session directory and submission path with /model.
 * The root panel previews reasoning efforts and cycles through up to three speed choices.
 * A failed selection keeps the panel open and reports the error in the composer toast.
 */
import {
  useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type CSSProperties, type KeyboardEvent, type FocusEvent,
} from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import {
  IconCheckOutlineRegular, IconCloseFillRegular, MenuGroup, MenuSurface, observeStickyMenuGroups,
  IconDataOutlineRegular, IconWarningOutlineRegular, Input, isMobileDevice, rankByName, StateDot, Tag, Toast, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { retainedServiceTier } from './catalog.ts'
import type { ModelDirectoryState } from './directory.ts'
import type { ModelLabelOwner, ModelSelectInjected } from './slots.ts'
import css from './ModelSelect.module.css'
import { orderModelProviders } from './provider-order.ts'
import { EffortPanel, SpeedBolt, speedIndicator } from './EffortPanel.tsx'
import { effortShortcutKeys } from './effort-shortcut.ts'

type Pane = 'root' | 'model' | 'speed'

type ModelSeatProps = ModelSelectInjected & Pick<PropsRuntime<'conversation.input.model'>, 'locked'> & PropsLocale<'model'>
  & Omit<PropsRenderSlots<'conversation.input.model.label' | 'conversation.input.model.options'>, 'SessionProvider'>
type ProjectionProps = Pick<PropsRuntime<'conversation.input.model'>, 'useProjection'>

function renderModelLabel(
  { renderSlot, resolveText }: Pick<ModelSeatProps, 'renderSlot' | 'resolveText'>,
  provider: ModelLabelOwner['provider'], model: ModelLabelOwner['model'],
  placement: ModelLabelOwner['placement'], selected: boolean,
) {
  return (
    <span data-provider-id={provider.id} data-model-id={model.id}>
      {renderSlot('conversation.input.model.label', {
        provider, model, placement, selected,
      }, {
        fallback: model.badge === undefined ? model.name : (
          <span className={css.badgedName}>
            {placement === 'trigger' ? <><Tag className={css.badge} tone={model.badge.tone}>{resolveText(model.badge.text)}</Tag>{' '}</> : null}
            <span className={css.badgedNameText}>{model.name}</span>
            {placement === 'trigger' ? null : <>{' '}<Tag className={css.badge} tone={model.badge.tone}>{resolveText(model.badge.text)}</Tag></>}
          </span>
        ),
      })}
    </span>
  )
}

/**
 * Render the selected model control or the addressed child's read-only caption.
 * @param props - session-scoped composer inputs and label contributions.
 * @returns the selection control or recorded child model, when known.
 */
export function ModelSelect(props: ModelSeatProps & ({ available: true } | ProjectionProps)) {
  const { directory } = props
  const state = useSyncExternalStore(
    fn => directory.subscribe(fn),
    () => directory.getSnapshot(),
  )
  return props.available ? <EditableModelSelect {...props} state={state} /> : <ChildModelCaption {...props} groups={state.groups} />
}

function ChildModelCaption(props: ModelSeatProps & ProjectionProps & Pick<ModelDirectoryState, 'groups'>) {
  const selection = props.useProjection('subagent', identity => identity?.modelSelection)
  if (selection === undefined) return null
  const group = props.groups.find(entry => entry.id === selection.provider)
  const model = group?.models.find(entry => entry.id === selection.model)
  const effortId = selection.reasoningEffort
  const effort = model?.reasoning?.efforts.find(entry => entry.id === effortId)?.name ?? effortId
  const name = model?.name ?? selection.model
  const speed = speedIndicator(model?.serviceTiers?.find(tier => tier.id === selection.serviceTier)?.name)
  return <span className={css.readOnly} data-provider-id={selection.provider} data-model-id={selection.model}
    title={effort === undefined ? name : `${name} · ${effort}`}>
    {speed !== undefined && <SpeedBolt speed={speed} />}
    <span className={css.triggerLabel}>{group === undefined || model === undefined ? name : renderModelLabel(props, {
      id: group.id, name: group.id === 'deepseek-account' ? props.t('provider.account') : group.name,
    }, model, 'trigger', true)}</span>
    {effort !== undefined && <span className={css.triggerEffort}>{effort}</span>}
  </span>
}

function EditableModelSelect(props: ModelSeatProps & { state: ModelDirectoryState }) {
  const { locked, state, load, select, t, renderSlot } = props
  const [open, setOpen] = useState(false)
  const [pane, setPane] = useState<Pane>('root')
  const [query, setQuery] = useState('')
  const [highlightedIndex, setHighlightedIndex] = useState<number | null>(null)
  const [selectionFocus, setSelectionFocus] = useState(false)
  // The in-menu error strip serves catalog loads (its Retry re-runs the
  // load); a rejected SELECTION announces through the transient toast
  // instead, so the strip renders only while the latest failure-capable
  // action was a load.
  const lastActionRef = useRef<'load' | 'select'>('load')
  const [toast, setToast] = useState<{ seq: number; text: string } | null>(null)
  const toastSeq = useRef(0)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const groupsRef = useRef<HTMLDivElement | null>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()
  const anchorStyle: CSSProperties & Record<'--dsh-model-anchor', string> = {
    '--dsh-model-anchor': `--dsh-model-${id.replaceAll(':', '')}`,
  }

  const accountProviderName = t('provider.account')
  const groups = useMemo(() => orderModelProviders(state.groups).map(group => ({
    ...group,
    provider: {
      id: group.id,
      name: group.id === 'deepseek-account' ? accountProviderName : group.name,
    },
  })), [state.groups, accountProviderName])
  const choices = useMemo(() => groups.flatMap(group =>
    group.models.map(model => ({
      group,
      model,
      selection: {
        provider: group.id,
        model: model.id,
        ...model.reasoning?.defaultEffort === undefined
          ? {}
          : { reasoningEffort: model.reasoning.defaultEffort },
      } satisfies ModelSelection,
    }))), [groups])
  const showSearch = choices.length > 4
  const filteredGroups = useMemo(() => groups.map(group => ({
    ...group, models: rankByName(group.models, showSearch ? query.trim() : ''),
  })).filter(group => group.models.length > 0), [groups, query, showSearch])
  const visibleModels = useMemo(() => filteredGroups.flatMap(group => group.models.map(model => ({
    provider: group.id, model: model.id, ...retainedServiceTier(state.current, model),
  }))), [filteredGroups, state.current])
  const currentVisibleIndex = visibleModels.findIndex(model =>
    model.provider === state.current?.provider && model.model === state.current.model)
  const activeModelIndex = Math.min(highlightedIndex ?? Math.max(0, currentVisibleIndex), visibleModels.length - 1)
  const selectedIndex = state.current === null
    ? -1
    : choices.findIndex(c => c.selection.provider === state.current?.provider && c.selection.model === state.current.model)
  const currentChoice = choices[selectedIndex]
  const reasoning = currentChoice?.model.reasoning
  const effectiveEffort = state.current?.reasoningEffort ?? reasoning?.defaultEffort
  const effortLabel = currentChoice === undefined
    ? undefined
    : reasoning === undefined
      ? state.retainedEffort
      : effectiveEffort === undefined
        ? t('effort.providerDefault')
        : reasoning.efforts.find(level => level.id === effectiveEffort)?.name ?? effectiveEffort
  const serviceTiers = currentChoice?.model.serviceTiers
  const hasSpeed = serviceTiers !== undefined && serviceTiers.length > 0
  const tierLabel = (name: string): string => {
    switch (speedIndicator(name)) {
      case 'fast': return t('speed.fast')
      case 'ultrafast': return t('speed.ultrafast')
      default: return name
    }
  }
  const currentTier = state.current?.serviceTier
  const selectedTier = serviceTiers?.find(tier => tier.id === currentTier)
  const speedLabel = selectedTier === undefined ? currentTier ?? t('speed.default') : tierLabel(selectedTier.name)
  const speed = speedIndicator(selectedTier?.name)
  const speedChoices = [{ id: undefined, label: t('speed.default') }, ...(serviceTiers ?? []).map(tier => ({ id: tier.id, label: tierLabel(tier.name) }))]
  const showSpeedMenu = speedChoices.length > 3
  const efforts = reasoning?.efforts.length ? [
    ...(reasoning.defaultEffort === undefined ? [{ id: undefined, name: t('effort.providerDefault') }] : []),
    ...reasoning.efforts,
  ] : []
  const { pending } = state
  const busy = pending !== null
  const panelEffort = pending !== null && pending.provider === currentChoice?.group.id && pending.model === currentChoice.model.id
    ? pending.reasoningEffort ?? reasoning?.defaultEffort : effectiveEffort

  const reload = (): void => {
    lastActionRef.current = 'load'
    load()
  }

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: MouseEvent): void => {
      // The portaled card is outside the trigger subtree; check both.
      if (rootRef.current?.contains(event.target as Node) === true) return
      if (menuRef.current?.contains(event.target as Node) === true) return
      setOpen(false)
    }
    document.addEventListener('mousedown', closeOutside)
    return () => { document.removeEventListener('mousedown', closeOutside) }
  }, [open])

  useLayoutEffect(() => {
    if (!showSearch) {
      setQuery('')
      setHighlightedIndex(null)
    }
  }, [showSearch])

  // Pane switches unmount the focused row; restore focus inside the menu so
  // keyboard navigation remains available.
  const paneFocus = useRef<'drill' | Exclude<Pane, 'root'> | null>(null)
  const previousShowSearch = useRef(showSearch)
  const focusEffortControl = (): void => {
    const target = menuRef.current?.querySelector<HTMLElement>('input[type="range"]:enabled')
      ?? menuRef.current?.querySelector<HTMLElement>('[data-model-pane="model"]')
    target?.focus()
  }
  useEffect(() => {
    const changedSearchMode = previousShowSearch.current !== showSearch
    previousShowSearch.current = showSearch
    const intent = paneFocus.current ?? (changedSearchMode && pane === 'model' ? 'drill' : null)
    paneFocus.current = null
    if (!open || intent === null) return
    if (intent === 'drill') {
      if (pane === 'root') {
        focusEffortControl()
        return
      }
      if (pane === 'model' && showSearch && !isMobileDevice()) {
        searchRef.current?.focus()
        return
      }
      // The checked row is the value in use; a pane without one opens on its
      // first row.
      const checked = menuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]:not([disabled])')
      const target = checked ?? itemRefs.current.find(item => item !== null && !item.disabled)
      // Rows a selection in flight disabled cannot take the keyboard; the
      // trigger does, so the card's keys still reach the menu.
      ;(target ?? triggerRef.current)?.focus()
      return
    }
    const cell = menuRef.current?.querySelector<HTMLButtonElement>(`[data-model-pane="${intent}"]`)
    ;(cell !== null && cell !== undefined && !cell.disabled ? cell : triggerRef.current)?.focus()
  }, [open, pane, showSearch])

  useEffect(() => {
    const viewport = groupsRef.current
    if (viewport === null) return
    return observeStickyMenuGroups(viewport)
  }, [open, pane, filteredGroups])

  useLayoutEffect(() => {
    if (open && pane === 'model' && activeModelIndex >= 0) {
      itemRefs.current[activeModelIndex]?.scrollIntoView({ block: 'nearest' })
    }
  }, [open, pane, activeModelIndex, visibleModels])

  const show = (): void => {
    setSelectionFocus(false)
    triggerRef.current?.focus()
    setQuery('')
    setHighlightedIndex(null)
    paneFocus.current = 'drill'
    setPane(currentChoice === undefined ? 'model' : 'root')
    setOpen(true)
    reload()
  }

  const changeQuery = (next: string): void => {
    setQuery(next)
    setHighlightedIndex(0)
  }

  const close = (restoreFocus = false): void => {
    setOpen(false)
    setPane('root')
    if (restoreFocus) queueMicrotask(() => { triggerRef.current?.focus() })
  }

  const closeAfterSelection = (): void => {
    setSelectionFocus(true)
    close(true)
  }

  const drill = (next: Pane): void => {
    setQuery('')
    setHighlightedIndex(null)
    paneFocus.current = 'drill'
    setPane(next)
  }

  /** Leave a drilled pane for the root one, handing the keyboard back to its cell. */
  const back = (from: Exclude<Pane, 'root'>): void => {
    paneFocus.current = from
    setPane('root')
  }

  const paneControls = (): HTMLElement[] => Array.from(menuRef.current?.querySelectorAll<HTMLElement>(pane === 'root'
    ? 'button:enabled, input:enabled'
    : 'button[role="menuitemradio"]:enabled') ?? [])

  const moveFocus = (offset: number): void => {
    const items = paneControls()
    if (items.length === 0) return
    const active = items.findIndex(item => item === document.activeElement)
    // Focus outside the rows (the trigger, which keeps it while the menu
    // opens) enters at the end the step comes from: the first row forward,
    // the last row backward.
    const next = active === -1
      ? (offset > 0 ? 0 : items.length - 1)
      : (active + offset + items.length) % items.length
    items[next]?.focus()
  }

  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      // Escape backs out of a drilled pane first, then closes.
      if (pane !== 'root' && currentChoice !== undefined) back(pane)
      else close(true)
      return
    }
    if (!open) return
    if (pane === 'root' && event.key === 'Tab') {
      const controls = paneControls()
      const active = controls.findIndex(control => control === document.activeElement)
      const next = controls[active + (event.shiftKey ? -1 : 1)]
      event.preventDefault()
      if (next === undefined) close(true)
      else next.focus()
      return
    }
    if (pane === 'model' && showSearch && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      if (!busy && visibleModels.length > 0) {
        const direction = event.key === 'ArrowDown' ? 1 : -1
        setHighlightedIndex((activeModelIndex + direction + visibleModels.length) % visibleModels.length)
        searchRef.current?.focus()
      }
      return
    }
    if (pane === 'model' && showSearch && event.target instanceof HTMLInputElement
      && (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey))) {
      if (event.key === 'Tab' && visibleModels.length === 0) return
      event.preventDefault()
      const highlighted = visibleModels[activeModelIndex]
      if (!busy && highlighted !== undefined) choose(highlighted)
      return
    }
    // Tab settles like Enter and Shift+Tab leaves like Escape, so the menu's
    // keys mean what they mean in the composer. Both are consumed: the card
    // keeps the browser's focus traversal out while it is open.
    if (event.key === 'Tab') {
      if (event.shiftKey) {
        event.preventDefault()
        if (pane !== 'root' && currentChoice !== undefined) back(pane)
        else close(true)
        return
      }
      // Settling activates the row the keyboard is on; with focus still on the
      // trigger, Tab enters the menu at the value in use instead. Any other
      // control inside the card (a retry button) keeps the browser's traversal,
      // so the keystroke stays unconsumed there.
      const focused = document.activeElement
      const rows = paneControls()
      if (focused instanceof HTMLButtonElement && rows.includes(focused)) {
        event.preventDefault()
        focused.click()
        return
      }
      if (focused !== triggerRef.current) return
      event.preventDefault()
      if (pane === 'model' && showSearch) {
        setHighlightedIndex(null)
        searchRef.current?.focus()
        return
      }
      const checked = menuRef.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]:not([disabled])')
      ;(checked ?? rows[0])?.focus()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocus(event.key === 'ArrowDown' ? 1 : -1)
    }
  }

  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (event.relatedTarget instanceof Node && (
      rootRef.current?.contains(event.relatedTarget) === true
      || menuRef.current?.contains(event.relatedTarget) === true
    )) return
    close()
  }

  const settleSelection = (result: Awaited<ReturnType<ModelSelectInjected['select']>>, keepPanelOpen: boolean): void => {
    if (result === undefined) return
    if (result.ok) {
      if (!keepPanelOpen && rootRef.current !== null) closeAfterSelection()
      return
    }
    const { error } = result
    toastSeq.current += 1
    setToast({
      seq: toastSeq.current,
      text: error.code === 'session/writer-held'
        ? t('error.sessionInUse')
        : t('error.action', { message: `${error.code}: ${error.message}` }),
    })
  }

  const submit = (request: Parameters<ModelSelectInjected['select']>[0], panelControl?: 'effort' | 'speed'): void => {
    lastActionRef.current = 'select'
    if (panelControl === 'effort') {
      focusEffortControl()
    } else if (panelControl === 'speed') {
      menuRef.current?.querySelector<HTMLButtonElement>('[data-model-pane="speed"]')?.focus()
    } else {
      // Disabled model and speed rows cannot retain focus while a selection is pending.
      setSelectionFocus(true)
      triggerRef.current?.focus()
    }
    void select(request).then(result => settleSelection(result, panelControl !== undefined))
  }

  const choose = (selection: ModelSelection): void => {
    if (locked || busy) return
    if (state.current?.provider === selection.provider && state.current.model === selection.model) {
      closeAfterSelection()
      return
    }
    submit(selection)
  }

  const chooseSetting = (field: 'serviceTier' | 'reasoningEffort', value: string | undefined): void => {
    if (locked || props.directory.getSnapshot().pending !== null || state.current === null) return
    if (state.current[field] === value) {
      if (pane === 'speed') closeAfterSelection()
      return
    }
    const { [field]: _previous, ...otherSettings } = state.current
    const selection = value === undefined ? otherSettings : { ...otherSettings, [field]: value }
    if (field === 'serviceTier') submit({ ...selection, sessionOnly: true }, pane === 'root' ? 'speed' : undefined)
    else submit(selection, 'effort')
  }

  const changeSpeed = (): void => {
    if (showSpeedMenu) {
      drill('speed')
      return
    }
    const currentIndex = speedChoices.findIndex(choice => choice.id === currentTier)
    const nextIndex = (currentIndex + 1) % speedChoices.length
    chooseSetting('serviceTier', speedChoices[nextIndex]?.id)
  }

  const waiting = currentChoice === undefined && state.status === 'loading'
  const modelLabel = waiting
    ? t('trigger.loading')
    : currentChoice?.model.name
      ?? t('trigger.fallback')
  const triggerAria = waiting
    ? t('trigger.loading')
    : currentChoice === undefined
      ? t('trigger.selectAria')
      : effortLabel === undefined
        ? t('trigger.aria', { model: modelLabel })
        : t('trigger.ariaEffort', { model: modelLabel, effort: effortLabel })
  let itemIndex = 0
  let modelIndex = 0
  const itemRef = () => {
    const at = itemIndex++
    return (node: HTMLButtonElement | null) => { itemRefs.current[at] = node }
  }

  return (
    <div
      ref={rootRef}
      className={css.root}
      onKeyDown={onRootKeyDown}
      onBlur={onBlur}
      onMouseDown={(event) => {
        // WebKit blurs a focused row before click unless the button's mousedown keeps focus.
        if (event.target instanceof Element && event.target.closest('button') !== null) event.preventDefault()
      }}
    >
      <Tooltip label={t('effort.choose')} shortcutKeys={effortShortcutKeys} side="top" align="end" delayMs={500} disabled={open || locked || selectionFocus} portal>
        <button
          ref={triggerRef}
          type="button"
          className={css.trigger}
          style={anchorStyle}
          aria-label={triggerAria}
          data-model-trigger=""
          aria-haspopup="dialog"
          aria-keyshortcuts="Control+Shift+M"
          aria-expanded={open}
          aria-controls={open ? `${id}-menu` : undefined}
          aria-busy={busy}
          data-selection-focus={selectionFocus ? '' : undefined}
          onBlur={() => { setSelectionFocus(false) }}
          disabled={locked}
          onClick={() => {
            if (open) {
              close(true)
            } else {
              show()
            }
          }}
        >
          {speed !== undefined && <SpeedBolt speed={speed} />}
          <IconDataOutlineRegular className={css.triggerIcon} size={16} />
          <span className={css.triggerLabel}>
            {currentChoice === undefined ? modelLabel : renderModelLabel(props, currentChoice.group.provider, currentChoice.model, 'trigger', true)}
          </span>
          {effortLabel !== undefined && <span className={css.triggerEffort}>{effortLabel}</span>}
          {busy && <StateDot state="ongoing" />}
        </button>
      </Tooltip>

      {/* Portaled to body (Menu primitive's portal mode) so the sidebar and
          column overflow clips cannot crop the card; synthetic events still
          bubble through this React subtree, keeping onKeyDown/onBlur live. */}
      {open && createPortal(
        <MenuSurface
          ref={menuRef}
          id={`${id}-menu`}
          className={clsx(css.menu, pane === 'root' && css.rootMenu)}
          style={anchorStyle}
          role={pane === 'model' ? 'group' : pane === 'speed' ? 'menu' : 'dialog'}
          aria-label={t(hasSpeed ? 'menu.ariaSpeed' : 'menu.aria')}
          aria-busy={state.status === 'loading' || busy}
        >
          {pane === 'root' && (
            <>
              <EffortPanel key={JSON.stringify([currentChoice?.group.id, currentChoice?.model.id, efforts.map(effort => effort.id)])}
                efforts={efforts} effort={panelEffort} effortLabel={effortLabel}
                speed={speed} speedLabel={hasSpeed ? `${t('menu.speed')} · ${speedLabel}` : undefined}
                disabled={locked} pending={busy} canReset={effectiveEffort !== reasoning?.defaultEffort}
                onModel={() => { drill('model') }} onSpeed={changeSpeed} showSpeedMenu={showSpeedMenu}
                onReset={() => { chooseSetting('reasoningEffort', reasoning?.defaultEffort) }}
                onEffort={(value) => { chooseSetting('reasoningEffort', value) }} t={t}>
                {currentChoice === undefined ? modelLabel : renderModelLabel(props, currentChoice.group.provider, currentChoice.model, 'menu', true)}
              </EffortPanel>
              {renderSlot('conversation.input.model.options', {
                locked: locked || busy,
                dismiss: () => {
                  close()
                  triggerRef.current?.focus()
                },
                reportFailure: (message) => { setToast({ seq: ++toastSeq.current, text: message }) },
              })}
            </>
          )}

          {pane === 'model' && (
            <>
              {showSearch && <div className={css.searchRow}>
                <Input
                  ref={searchRef}
                  className={clsx(css.search, query !== '' && css.searchWithQuery)}
                  type="text"
                  role="searchbox"
                  aria-label={t('search.placeholder')}
                  aria-controls={`${id}-models`}
                  aria-activedescendant={activeModelIndex < 0 ? undefined : `${id}-model-${activeModelIndex}`}
                  placeholder={t('search.placeholder')}
                  value={query}
                  readOnly={busy}
                  onChange={(event) => { changeQuery(event.target.value) }}
                />
                {query !== '' && (
                  <button
                    type="button"
                    className={css.searchClear}
                    aria-label={t('search.clear')}
                    disabled={busy || locked}
                    onClick={() => {
                      changeQuery('')
                      searchRef.current?.focus()
                    }}
                  >
                    <IconCloseFillRegular />
                  </button>
                )}
              </div>}
              {state.status === 'loading' && (
                <div className={css.status}>{t('status.loading')}</div>
              )}
              {state.error !== null && lastActionRef.current === 'load' && (
                <div className={css.error}>
                  <span>{t('error.action', { message: state.error })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('retry')}</button>
                </div>
              )}
              {state.failures.map(failure => (
                <div className={css.warning} key={failure.id}>
                  <span>{t('warning.groupLoad', { name: failure.id === 'deepseek-account' ? t('provider.account') : failure.name, message: failure.message })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('retry')}</button>
                </div>
              ))}
              <div
                ref={groupsRef}
                id={`${id}-models`}
                className={clsx(css.groups, 'scrollable')}
                role="menu"
                aria-label={t('menu.model')}
                hidden={filteredGroups.length === 0}
              >
                {filteredGroups.map((group) => {
                  return (
                    <MenuGroup key={group.id} label={group.provider.name}>
                      {group.models.map((model) => {
                        const index = modelIndex++
                        const selected = state.current?.provider === group.id && state.current.model === model.id
                        return (
                          <button
                            ref={itemRef()}
                            type="button"
                            role="menuitemradio"
                            aria-checked={selected}
                            id={`${id}-model-${index}`}
                            tabIndex={showSearch ? -1 : 0}
                            onFocus={() => { setHighlightedIndex(index) }}
                            data-highlighted={index === activeModelIndex ? '' : undefined}
                            className={clsx(
                              css.option, css.modelOption, selected && css.selected, index === activeModelIndex && css.optionActive,
                            )}
                            onMouseMove={busy || index === activeModelIndex ? undefined : () => {
                              if (showSearch) setHighlightedIndex(index)
                              else itemRefs.current[index]?.focus()
                            }}
                            key={model.id}
                            title={model.name}
                            disabled={busy || locked}
                            onClick={() => {
                              choose({ provider: group.id, model: model.id, ...retainedServiceTier(state.current, model) })
                            }}
                          >
                            <span className={css.optionCopy}>
                              <span className={css.modelName}>{renderModelLabel(props, group.provider, model, 'option', selected)}</span>
                            </span>
                            <span className={css.check}>
                              {pending?.provider === group.id && pending.model === model.id
                                ? <StateDot state="ongoing" />
                                : selected ? <IconCheckOutlineRegular /> : null}
                            </span>
                          </button>
                        )
                      })}
                    </MenuGroup>
                  )
                })}
              </div>
              {state.status === 'ready' && filteredGroups.length === 0 && (
                <div className={css.empty} role="status">{t(choices.length === 0 ? 'empty.models' : 'search.empty')}</div>
              )}
            </>
          )}

          {pane === 'speed' && (
            <>
              {state.error !== null && lastActionRef.current === 'load' && (
                <div className={css.error}>
                  <span>{t('error.action', { message: state.error })}</span>
                  <button type="button" className={css.retry} onClick={reload}>{t('action.reload')}</button>
                </div>
              )}
              <div className={clsx(css.groups, 'scrollable')}>
                {speedChoices.map(choice => (
                  <button
                    ref={itemRef()}
                    type="button"
                    role="menuitemradio"
                    aria-checked={currentTier === choice.id}
                    className={clsx(css.option, currentTier === choice.id && css.selected)}
                    key={choice.id === undefined ? 'default' : `id:${choice.id}`}
                    disabled={busy || locked}
                    onClick={() => { chooseSetting('serviceTier', choice.id) }}
                  >
                    <span className={css.optionCopy}>
                      <span className={css.modelName}>{choice.label}</span>
                    </span>
                    <span className={css.check}>
                      {pending !== null && pending.provider === state.current?.provider
                        && pending.model === state.current.model && pending.serviceTier === choice.id
                        ? <StateDot state="ongoing" />
                        : currentTier === choice.id ? <IconCheckOutlineRegular /> : null}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </MenuSurface>,
        document.body,
      )}
      {toast !== null && (
        <Toast
          key={toast.seq}
          text={toast.text}
          icon={<IconWarningOutlineRegular />}
          anchor={rootRef.current?.closest<HTMLElement>('[data-composer-card]') ?? null}
          onDone={() => { setToast(null) }}
        />
      )}
    </div>
  )
}
