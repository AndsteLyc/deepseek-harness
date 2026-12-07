/** Publish one unsigned macOS DMG and its immutable manifest to the Lenovo update feed. */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const artifactDir = resolve(root, process.env.DSH_FORK_ARTIFACT_DIR ?? 'apps/desktop/.desktop-build/targets/mac-x64/unsigned-artifacts')
const host = process.env.DSH_FORK_PUBLISH_HOST ?? 'root@192.168.1.89'
const remoteRoot = process.env.DSH_FORK_PUBLISH_ROOT ?? '/opt/dsh-fork-updates'
const feedUrl = process.env.DSH_FORK_FEED_URL ?? 'http://192.168.1.89:18080'
const runId = process.env.GITHUB_RUN_ID ?? String(Date.now())
const runAttempt = process.env.GITHUB_RUN_ATTEMPT ?? '1'
const tag = `fork-v${await packageVersion()}-r${runId}.${runAttempt}`
const stage = join(process.env.RUNNER_TEMP ?? tmpdir(), `dsh-fork-publish-${runId}-${runAttempt}`)
const sshOptions = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10']
const rsyncShell = `ssh ${sshOptions.join(' ')}`

function quote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`
}

async function packageVersion() {
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  if (typeof manifest.version !== 'string' || manifest.version === '') throw new Error('package.json has no version')
  return manifest.version
}

async function sha512(path) {
  const hash = createHash('sha512')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

function remoteHistoryTags() {
  try {
    const output = execFileSync('ssh', [...sshOptions, host,
      `find ${quote(remoteRoot)}/history -mindepth 1 -maxdepth 1 -type d -printf '%f\\n' 2>/dev/null || true`,
    ], { encoding: 'utf8' })
    return output.split('\n').filter(value => /^fork-v[0-9A-Za-z._-]+$/u.test(value))
  } catch (error) {
    console.warn(`publish: could not read existing history: ${error.message}`)
    return []
  }
}

function run(command, args) {
  execFileSync(command, args, { stdio: 'inherit' })
}

const version = await packageVersion()
const files = await readdir(artifactDir)
const expectedDmg = `deepseek-harness-${version}-mac-x64-unsigned.dmg`
const dmgs = files.filter(name => name === expectedDmg)
if (dmgs.length !== 1) throw new Error(`expected ${expectedDmg} in ${artifactDir}, found ${dmgs.length}`)
const source = join(artifactDir, dmgs[0])
const digest = await sha512(source)
const size = (await stat(source)).size
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const safeVersion = version.replaceAll(/[^0-9A-Za-z._-]/gu, '-')
const assetName = `dsh-fork-${safeVersion}-${commit.slice(0, 12)}-r${runId}.${runAttempt}.dmg`
const manifest = {
  version,
  commit,
  sha512: digest,
  size,
  assetName,
  builtAt: new Date().toISOString(),
  runId: `${runId}.${runAttempt}`,
}

await rm(stage, { recursive: true, force: true })
await mkdir(join(stage, 'latest'), { recursive: true })
await mkdir(join(stage, 'assets'), { recursive: true })
await mkdir(join(stage, 'history', tag), { recursive: true })
await copyFile(source, join(stage, 'assets', assetName))
const manifestText = `${JSON.stringify(manifest, null, 2)}\n`
await writeFile(join(stage, 'latest', 'fork-latest.json'), manifestText)
await writeFile(join(stage, 'history', tag, 'fork-latest.json'), manifestText)
const tags = [...new Set([tag, ...remoteHistoryTags()])].sort().reverse()
await writeFile(join(stage, 'history', 'index.json'), `${JSON.stringify({ releases: tags.map(value => ({ tag: value })) }, null, 2)}\n`)

run('ssh', [...sshOptions, host, `mkdir -p ${quote(remoteRoot)}/assets ${quote(remoteRoot)}/latest ${quote(`${remoteRoot}/history/${tag}`)}`])
run('rsync', ['-az', '-e', rsyncShell, join(stage, 'assets', assetName), `${host}:${remoteRoot}/assets/`])
run('rsync', ['-az', '-e', rsyncShell, join(stage, 'history', tag) + '/', `${host}:${remoteRoot}/history/${tag}/`])
run('rsync', ['-az', '-e', rsyncShell, join(stage, 'history', 'index.json'), `${host}:${remoteRoot}/history/index.json`])
run('rsync', ['-az', '-e', rsyncShell, join(stage, 'latest', 'fork-latest.json'), `${host}:${remoteRoot}/latest/fork-latest.json`])
run('ssh', [...sshOptions, host, `chmod -R a+rX ${quote(remoteRoot)}`])

console.log(`published ${tag}`)
console.log(`${feedUrl}/latest/fork-latest.json`)
console.log(`${feedUrl}/assets/${assetName}`)
