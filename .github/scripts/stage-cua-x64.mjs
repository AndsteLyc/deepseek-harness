/** Stage the official Intel helper before Desktop packs the fork's local workspace packages. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { verifyMacOSNotarizedApplication } from '../../apps/desktop/scripts/verify-macos-signature.mjs'
import { readCuaApplication } from '../../scripts/cua-helper/payload.ts'

const repository = resolve(import.meta.dirname, '../..')
const provider = join(repository, 'packages/experimental/cua-macos')
const readJson = path => JSON.parse(readFileSync(path, 'utf8'))
const { name, version } = readJson(join(provider, 'package.json'))
assert.match(name, /^@deepseek-ai\/dsh-(?:experimental-)?cua-macos$/u)
assert.equal(version, readJson(join(repository, 'package.json')).version, 'CUA provider must match the Desktop release')

function stageIntelHelper(source) {
  const native = join(provider, 'native')
  assert.equal(realpathSync(native), native, `CUA native path traverses a symlink: ${native}`)
  // Keep temporary copies on the destination filesystem and outside the packaged native/bin tree.
  const staging = mkdtempSync(join(native, '.fork-cua-x64-'))
  let keepBackup = false
  try {
    const candidate = join(staging, 'darwin-x64')
    cpSync(source, candidate, { recursive: true })
    const { application, bundle } = readCuaApplication(candidate)
    execFileSync('lipo', [join(application, 'Contents/MacOS/dsh-cua-native'), '-verify_arch', 'x86_64'])
    verifyMacOSNotarizedApplication(application, {
      signingIdentity: 'Hangzhou DeepSeek Artificial Intelligence Co., Ltd (NAN929V4UM)', teamId: 'NAN929V4UM',
    })

    const bin = join(native, 'bin')
    mkdirSync(bin, { recursive: true })
    assert(lstatSync(bin).isDirectory(), `CUA bin must be a real directory: ${bin}`)
    const destination = join(bin, 'darwin-x64')
    const previous = lstatSync(destination, { throwIfNoEntry: false })
    assert(previous === undefined || previous.isDirectory(), `CUA Intel destination must be a real directory: ${destination}`)
    const backup = join(staging, 'previous')
    if (previous !== undefined) renameSync(destination, backup)
    try {
      renameSync(candidate, destination)
    } catch (error) {
      if (previous !== undefined) {
        try {
          renameSync(backup, destination)
        } catch (restoreError) {
          keepBackup = true
          throw new AggregateError([error, restoreError], `Could not restore the Intel helper at ${destination}. Previous files are at ${backup}`)
        }
      }
      throw error
    }
    return bundle
  } finally {
    if (!keepBackup) rmSync(staging, { recursive: true, force: true })
  }
}

const temp = mkdtempSync(join(tmpdir(), 'fork-cua-x64-'))
let bundle
try {
  const packs = JSON.parse(execFileSync('npm', [
    'pack', `${name}@${version}`, '--registry=https://registry.npmjs.org', '--ignore-scripts', '--json',
  ], { cwd: temp, encoding: 'utf8' }))
  assert(Array.isArray(packs) && packs.length === 1, 'npm pack must describe one CUA tarball')
  const [packed] = packs
  assert.equal(packed?.name, name)
  assert.equal(packed.version, version)
  const { filename } = packed
  assert(typeof filename === 'string' && basename(filename) === filename && filename.endsWith('.tgz'), 'npm pack must return a local .tgz filename')
  const tarball = join(temp, filename)
  assert(lstatSync(tarball).isFile(), `CUA tarball must be a regular file: ${tarball}`)
  const relative = 'native/bin/darwin-x64'
  execFileSync('tar', ['-xzf', tarball, `package/${relative}`], { cwd: temp })
  bundle = stageIntelHelper(join(temp, 'package', relative))
} finally {
  rmSync(temp, { recursive: true, force: true })
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `bundle=${bundle}\n`)
console.log(`Staged ${name}@${version} Intel helper ${bundle}`)
