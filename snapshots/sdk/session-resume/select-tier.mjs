/** Set a tier on the first route before the SDK resumes with another model. */
export const name = 'sdk-resume-service-tier'

export function apply(ctx) {
  ctx.on('agent/created', ({ agent }) => {
    const selection = agent.model.current()
    if (selection?.model === 'deepseek-v4-flash') {
      agent.model.select({ ...selection, serviceTier: 'priority' })
    }
  })
}
