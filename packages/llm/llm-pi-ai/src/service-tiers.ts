/** On-demand service tier discovery for configured OpenAI Responses endpoints. */
import { createHash } from 'node:crypto'
import { LlmError, type LlmServiceTierInfo } from '@deepseek-ai/dsh-llm'
import type { PiAiAdapterOptions } from './adapter.ts'
import type { ResolvedPiAiProviderProfile } from './config.ts'
import { discoverModels } from './discovery.ts'

type Catalog = ReadonlyMap<string, readonly LlmServiceTierInfo[]>
interface CachedCatalog {
  credential: string | undefined
  expires: number
  listing: Promise<Catalog>
}

/** Caller cancellation abandons only this wait on the shared catalog request. */
async function waitFor<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  signal.throwIfAborted()
  const cancelled = Promise.withResolvers<never>()
  const abort = (): void => { cancelled.reject(signal.reason) }
  signal.addEventListener('abort', abort, { once: true })
  try {
    return await Promise.race([promise, cancelled.promise])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

/** Each configuration generation and credential shares one listing across all its models. */
export class ResponsesTierCatalog {
  private readonly cache = new WeakMap<ResolvedPiAiProviderProfile, Map<string, CachedCatalog>>()

  /** @param options - adapter-owned credential resolver, lifetime and diagnostics. */
  constructor(private readonly options: Pick<PiAiAdapterOptions, 'resolveApiKey' | 'catalogLifetime' | 'onCatalogFailure'>) {}

  /**
   * Look up the exact model's current tiers. A failed listing disables explicit selection until refresh.
   * @param profile - immutable route configuration generation.
   * @param baseURL - endpoint used by the captured model.
   * @param model - exact configured model id.
   * @param settings - listing deadline and cache duration.
   * @param signal - abandons this caller's wait without cancelling other callers.
   * @returns the model's advertised tiers, absent when unavailable.
   */
  async forModel(profile: ResolvedPiAiProviderProfile, baseURL: string, model: string,
    settings: { maxAgeMs: number; timeoutMs: number }, signal?: AbortSignal): Promise<readonly LlmServiceTierInfo[] | undefined> {
    signal?.throwIfAborted()
    const timeout = AbortSignal.timeout(settings.timeoutMs)
    const lifetime = this.options.catalogLifetime
    const requestSignal = lifetime ? AbortSignal.any([lifetime, timeout]) : timeout
    requestSignal.throwIfAborted()
    const route = this.cache.get(profile) ?? new Map<string, CachedCatalog>()
    this.cache.set(profile, route)
    let key: string | undefined
    try {
      const credentialSignal = signal ? AbortSignal.any([signal, requestSignal]) : requestSignal
      key = await waitFor(this.options.resolveApiKey(profile.provider, profile), credentialSignal)
    } catch (error) {
      signal?.throwIfAborted()
      lifetime?.throwIfAborted()
      route.delete(baseURL)
      this.options.onCatalogFailure?.(profile.provider, error instanceof LlmError ? error.code : 'DISCOVERY_FAILED')
      return undefined
    }
    const credential = key === undefined ? undefined : createHash('sha256').update(key).digest('hex')
    let cached = route.get(baseURL)
    if (!cached || cached.credential !== credential || Date.now() >= cached.expires) {
      const listing = discoverModels({ baseURL, api: 'openai-responses', signal: requestSignal },
        () => ({ headers: profile.headers, resolveApiKey: () => Promise.resolve(key) }),
      ).then(
        (rows): Catalog => new Map(rows.flatMap(row => row.serviceTiers ? [[row.id, row.serviceTiers]] : [])),
        (error: unknown): Catalog => {
          if (!lifetime?.aborted) this.options.onCatalogFailure?.(profile.provider, error instanceof LlmError ? error.code : 'DISCOVERY_FAILED')
          return new Map()
        },
      )
      const next = { credential, expires: Infinity, listing }
      void listing.then(() => { next.expires = Date.now() + settings.maxAgeMs })
      route.set(baseURL, next)
      cached = next
    }
    return (await waitFor(cached.listing, signal)).get(model)
  }
}
