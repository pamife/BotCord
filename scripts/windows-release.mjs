import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const cargoVersion = /^version\s*=\s*"([^"]+)"/m.exec(readFileSync('src-tauri/Cargo.toml', 'utf8'))?.[1]
const repository = process.env.GITHUB_REPOSITORY || 'pamife/BotCord'
const tag = process.env.GITHUB_REF_NAME || `v${version}`
const output = 'release/assets'
const target = 'src-tauri/target/x86_64-pc-windows-msvc/release'
const stableVersion = /^\d+\.\d+\.\d+$/
if (!stableVersion.test(version) || config.version !== version || cargoVersion !== version || tag !== `v${version}`) {
  throw new Error('The stable Git tag must match the versions in package.json, Cargo.toml, and tauri.conf.json.')
}
if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('Invalid release repository name.')

function releaseNotes() {
  const changelog = readFileSync('CHANGELOG.md', 'utf8')
  const heading = new RegExp(`^## \\[${version.replaceAll('.', '\\.')}\\](?:[ \\t].*)?$|^## ${version.replaceAll('.', '\\.')}[ \\t]*$`, 'm')
  const match = heading.exec(changelog)
  if (!match) throw new Error(`Add a CHANGELOG.md section for ${version} before tagging.`)
  const notes = changelog.slice(match.index + match[0].length).split(/^## /m)[0].trim()
  if (!notes) throw new Error('The tagged version has no changelog notes.')
  return notes
}

function configure() {
  if (process.env.BOTCORD_PRIVATE_SOURCE === 'true') throw new Error('This workflow publishes to the source repository. Use an authorized public distribution repository for private source.')
  const key = process.env.BOTCORD_UPDATER_PUBLIC_KEY?.trim()
  if (!key || !/^[A-Za-z0-9+/=]+$/.test(key) || !Buffer.from(key, 'base64').toString('utf8').includes('untrusted comment:')) {
    throw new Error('Set BOTCORD_UPDATER_PUBLIC_KEY to the contents of the Tauri .pub file.')
  }
  mkdirSync('release', { recursive: true })
  writeFileSync('release/notes.md', releaseNotes() + '\n')
  writeFileSync('release/tauri.signed.json', JSON.stringify({
    bundle: { createUpdaterArtifacts: true },
    plugins: { updater: { pubkey: key, requireSignedVersion: true, endpoints: [`https://github.com/${repository}/releases/latest/download/latest.json`], windows: { installMode: 'passive' } } },
  }))
}

function stage(signed) {
  mkdirSync(output, { recursive: true })
  const setup = `BotCord_${version}_x64-setup.exe`
  const msi = `BotCord_${version}_x64.msi`
  const msiDirectory = join(target, 'bundle', 'msi')
  const msiSources = readdirSync(msiDirectory).filter(file => file.startsWith(`BotCord_${version}_x64_`) && file.endsWith('.msi'))
  if (msiSources.length !== 1) throw new Error('Expected exactly one x64 MSI from Tauri.')
  const sources = [[join(target, 'bundle', 'nsis', setup), setup], [join(msiDirectory, msiSources[0]), msi]]
  const installers = sources.map(([source, name]) => {
    copyFileSync(source, join(output, name))
    if (!signed) return undefined
    const signature = readFileSync(source + '.sig', 'utf8').trim()
    if (!signature) throw new Error(`Missing update signature for ${name}.`)
    copyFileSync(source + '.sig', join(output, name + '.sig'))
    return { signature, url: `https://github.com/${repository}/releases/download/${tag}/${name}` }
  })
  mkdirSync('release/portable', { recursive: true })
  copyFileSync(join(target, 'botcord.exe'), 'release/portable/BotCord.exe')
  writeFileSync('release/portable/BotCord.portable', 'BotCord installer-free build\n')
  if (signed) {
    const [nsis, msi] = installers
    const manifest = { version, notes: releaseNotes(), pub_date: new Date().toISOString(),
      platforms: { 'windows-x86_64': nsis, 'windows-x86_64-nsis': nsis, 'windows-x86_64-msi': msi } }
    writeFileSync(join(output, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n')
  }
}

function checksums() {
  const filenames = readdirSync(output, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name !== 'checksums.sha256')
    .map(entry => entry.name).sort()
  if (!filenames.length) throw new Error('No Windows release assets were staged.')
  const sums = filenames.map(file => `${createHash('sha256').update(readFileSync(join(output, file))).digest('hex')}  ${basename(file)}`)
  writeFileSync(join(output, 'checksums.sha256'), sums.join('\n') + '\n')
}
switch (process.argv[2]) {
  case 'configure': configure(); break
  case 'stage': stage(true); break
  case 'stage-local': stage(false); break
  case 'checksums': checksums(); break
  default: throw new Error('Use configure, stage, stage-local, or checksums.')
}
