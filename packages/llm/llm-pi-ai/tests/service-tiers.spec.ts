import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { createUserMessage, ServiceTierId } from '@deepseek-ai/dsh-llm'
import * as PiAi from '@deepseek-ai/dsh-llm-pi-ai'
import { resolveProfiles } from '../src/config.ts'
import { ResponsesTierCatalog } from '../src/service-tiers.ts'
import { assemble } from './assemble.ts'
import { closeMockServers, mockServer } from './mock-server.ts'

const provider = 'magpie-responses'
const selection = { provider, model: 'm' }
const request = { ...selection, messages: [createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'hello' }] })] }
const fast = ServiceTierId('priority')
const ultra = ServiceTierId('experimental-2')
const catalog = { body: JSON.stringify({ data: [
  { id: 'm', service_tiers: [null, {}, { id: '', name: 'Invalid' }, { id: fast, name: 'Fast' }, { id: ultra, name: 'Ultrafast' }, { id: fast, name: 'Repeated' }] },
  { id: 'plain' },
] }) }
const item = { id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'hello', annotations: [] }] }
const success = { events: [
  { type: 'response.created', response: { id: 'resp_1' } },
  { type: 'response.output_item.added', output_index: 0, item },
  { type: 'response.output_item.done', output_index: 0, item },
  { type: 'response.completed', response: { id: 'resp_1', status: 'completed', output: [item], usage: { input_tokens: 2, output_tokens: 1, total_tokens: 3 } } },
].map(event => JSON.stringify(event)) }

afterEach(async () => {
  vi.unstubAllEnvs()
  await closeMockServers()
})

async function harness(baseURL: string, route = provider, settings?: false | { maxAgeMs?: number; timeoutMs?: number }): Promise<Context> {
  vi.stubEnv('PI_TIER_FIXTURE', 'fixture-key')
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(PiAi, { providers: { [route]: {
    api: 'openai-responses', baseURL, apiKeyEnv: 'PI_TIER_FIXTURE', models: [{ id: 'm' }, { id: 'plain' }],
    ...settings === undefined ? {} : { serviceTierCatalog: settings },
  } } })
  return ctx
}

describe('Responses service tiers', () => {
  it('shares one listing across models and sends the advertised id only for explicit requests', async () => {
    const server = await mockServer([catalog, success, success, success])
    const ctx = await harness(`${server.url}/v1`)
    const [info, plain] = await Promise.all(['m', 'plain'].map(model => ctx.llm.resolveModelInfo(provider, model)))
    expect(info?.serviceTiers).toEqual([{ id: fast, name: 'Fast' }, { id: ultra, name: 'Ultrafast' }])
    expect(plain?.serviceTiers).toBeUndefined()
    await expect(ctx.llm.prepareCall({ provider, model: 'plain', serviceTier: fast })).rejects.toMatchObject({ code: 'UNSUPPORTED_SERVICE_TIER' })
    for (const serviceTier of [fast, ultra]) {
      expect((await assemble(ctx, { ...request, serviceTier })).finish).toEqual({ kind: 'stop' })
    }
    expect((await assemble(ctx, request)).finish).toEqual({ kind: 'stop' })
    expect(server.paths).toEqual(['/v1/models', '/v1/responses', '/v1/responses', '/v1/responses'])
    expect(server.headers[0]?.authorization).toBe('Bearer fixture-key')
    expect(server.requests[1]).toHaveProperty('service_tier', fast)
    expect(server.requests[2]).toHaveProperty('service_tier', ultra)
    expect(server.requests[3]).not.toHaveProperty('service_tier')
  })

  it('retains upstream entitlement rejection and sends one request with the selected tier', async () => {
    const server = await mockServer([catalog, { status: 403, headers: { 'x-request-id': 'req_tier' },
      body: JSON.stringify({ error: { message: 'Ultrafast requires subscription', code: 'tier_not_enabled' } }),
    }])
    const ctx = await harness(server.url)
    const result = await assemble(ctx, { ...request, serviceTier: ultra })
    expect(result.finish).toMatchObject({ kind: 'error', failure: {
      code: 'AUTH', status: 403, requestId: 'req_tier', message: expect.stringContaining('Ultrafast requires subscription'),
    } })
    expect(result.finish).toMatchObject({ failure: { message: expect.stringContaining('tier_not_enabled') } })
    expect(server.paths).toEqual(['/models', '/responses'])
    expect(server.requests[1]).toHaveProperty('service_tier', ultra)
  })

  it('continues ordinary generation when the catalog is unavailable and refuses explicit selection', async () => {
    const server = await mockServer([{ status: 503 }, success])
    const ctx = await harness(server.url)
    expect((await assemble(ctx, request)).finish).toEqual({ kind: 'stop' })
    await expect(ctx.llm.prepareCall({ ...selection, serviceTier: fast })).rejects.toMatchObject({ code: 'UNSUPPORTED_SERVICE_TIER' })
    expect(server.paths).toEqual(['/models', '/responses'])
    expect(server.requests[1]).not.toHaveProperty('service_tier')
  })

  it('keeps independent endpoints and refreshed credentials in their own listing scopes', async () => {
    const left = await mockServer([catalog, { body: '{"data":[]}' }])
    const right = await mockServer([{ body: '{"data":[]}' }])
    const profile = resolveProfiles({ [provider]: { api: 'openai-responses', baseURL: left.url, models: [{ id: 'm' }] } }).get(provider)!
    let key = 'first'
    const tiers = new ResponsesTierCatalog({ resolveApiKey: async () => key })
    const settings = { maxAgeMs: 60_000, timeoutMs: 3000 }
    const read = (url: string) => tiers.forModel(profile, url, 'm', settings)
    expect(await read(left.url)).toContainEqual({ id: fast, name: 'Fast' })
    expect(await read(right.url)).toBeUndefined()
    expect(await read(left.url)).toContainEqual({ id: ultra, name: 'Ultrafast' })
    key = 'second'
    expect(await read(left.url)).toBeUndefined()
    expect(left.headers.map(header => header.authorization)).toEqual(['Bearer first', 'Bearer second'])
    expect(right.paths).toEqual(['/models'])
  })

  it('refreshes a failed listing on demand after the configured lifetime', async () => {
    const server = await mockServer([{ status: 503 }, catalog])
    const ctx = await harness(server.url, 'renamed', { maxAgeMs: 1000 })
    const clock = vi.spyOn(Date, 'now').mockReturnValue(10_000)
    onTestFinished(() => { clock.mockRestore() })
    const read = () => ctx.llm.resolveModelInfo('renamed', 'm')
    expect((await read()).serviceTiers).toBeUndefined()
    clock.mockReturnValue(10_999)
    expect((await read()).serviceTiers).toBeUndefined()
    clock.mockReturnValue(11_000)
    expect((await read()).serviceTiers).toContainEqual({ id: fast, name: 'Fast' })
    expect(server.paths).toEqual(['/models', '/models'])
  })

  it('allows one caller to abandon a shared listing while disposal closes the outstanding read', async () => {
    const server = await mockServer([{ holdOpen: true }])
    const lifetime = new AbortController()
    const caller = new AbortController()
    const profile = resolveProfiles({ [provider]: { api: 'openai-responses', baseURL: server.url, models: [{ id: 'm' }] } }).get(provider)!
    const tiers = new ResponsesTierCatalog({ resolveApiKey: async () => undefined, catalogLifetime: lifetime.signal })
    const settings = { maxAgeMs: 60_000, timeoutMs: 60_000 }
    const read = (signal?: AbortSignal) => tiers.forModel(profile, server.url, 'm', settings, signal)
    const first = read(caller.signal)
    const second = read()
    try {
      await server.requestReceived
      caller.abort(new Error('picker closed'))
      await expect(first).rejects.toThrow('picker closed')
      expect(server.closedResponses).toBe(0)
    } finally {
      lifetime.abort()
      await second
    }
    await server.responseClosed
    expect(server.paths).toEqual(['/models'])
  })

  it.each([[provider, false], ['other-responses', undefined]] as const)('skips discovery on %s configured with %s', async (route, settings) => {
    const server = await mockServer([success])
    const ctx = await harness(server.url, route, settings)
    expect((await assemble(ctx, { ...request, provider: route })).finish).toEqual({ kind: 'stop' })
    expect(server.paths).toEqual(['/responses'])
    expect(server.requests[0]).not.toHaveProperty('service_tier')
  })
})
