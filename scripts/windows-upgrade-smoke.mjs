import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

if (process.platform !== 'win32' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || process.env.GITHUB_ACTIONS !== 'true') {
  throw new Error('Run the installation smoke test on a disposable GitHub-hosted Windows runner.')
}
const [previous, next, nextVersion] = process.argv.slice(2)
if (!previous || !next || !nextVersion) throw new Error('Pass the previous installer, new installer, and new version.')
const root = mkdtempSync(join(process.env.RUNNER_TEMP, 'BotCord-upgrade-'))
const install = join(root, 'app')
const database = join(process.env.LOCALAPPDATA, 'com.botcord.desktop', 'botcord.sqlite')
if (existsSync(database)) throw new Error('The runner already has BotCord account data.')

const fixtureId = '900000000000000342'
const credentialTarget = fixtureId + '.BotCord.Discord'
const account = { id: fixtureId, username: 'Upgrade fixture', avatar: null, applicationId: fixtureId, flags: 0, messageContent: false }
let saved = false

function run(file, args) {
  const result = spawnSync(file, args, { windowsHide: true, encoding: 'utf8', timeout: 120000 })
  if (result.status !== 0) throw new Error(file + ' exited with ' + (result.status ?? result.error?.code))
  return result.stdout
}

async function clientFor(app, port) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (app.exitCode !== null) throw new Error('BotCord exited during startup with code ' + app.exitCode)
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1000) })).json()
      const target = targets.find(item => item.type === 'page' && /tauri\.localhost/.test(item.url))
      if (target) {
        const socket = new WebSocket(target.webSocketDebuggerUrl)
        await new Promise((ok, fail) => {
          const timer = setTimeout(() => fail(new Error('WebView debugger connection timed out.')), 5000)
          socket.addEventListener('open', () => { clearTimeout(timer); ok() }, { once: true })
          socket.addEventListener('error', () => { clearTimeout(timer); fail(new Error('WebView debugger connection failed.')) }, { once: true })
        })
        return socket
      }
    } catch { /* Wait for the WebView initialization. */ }
    await delay(350)
  }
  throw new Error('The new WebView never became available.')
}

let command = 0
function evaluate(socket, expression) {
  return new Promise((ok, fail) => {
    const id = ++command
    const timer = setTimeout(() => finish(fail, new Error('WebView command timed out.')), 5000)
    function finish(callback, value) {
      clearTimeout(timer)
      socket.removeEventListener('message', receive)
      callback(value)
    }
    function receive(event) {
      const reply = JSON.parse(event.data)
      if (reply.id !== id) return
      if (reply.error || reply.result.exceptionDetails) finish(fail, new Error('WebView evaluation failed.'))
      else finish(ok, reply.result.result.value)
    }
    socket.addEventListener('message', receive)
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))
  })
}

async function visit(version, port, check) {
  const exe = join(install, 'botcord.exe')
  const app = spawn(exe, [], { stdio: 'ignore', windowsHide: true,
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port } })
  let socket
  try {
    socket = await clientFor(app, port)
    for (let trial = 0; trial < 35; trial++) {
      if (await evaluate(socket, "document.querySelector('.statusbar')?.textContent.includes(" + JSON.stringify(version) + ")")) break
      if (trial === 34) throw new Error('Expected BotCord ' + version + ' did not render.')
      await delay(500)
    }
    await check(socket)
    await evaluate(socket, "setTimeout(() => document.querySelector('[aria-label=\"Close BotCord\"]')?.click(), 100); true")
    for (let attempt = 0; attempt < 30 && app.exitCode === null; attempt++) await delay(150)
    assert.equal(app.exitCode, 0, 'BotCord should close normally and flush its settings')
  } finally {
    socket?.close()
    if (app.exitCode === null) app.kill()
  }
}

try {
  run(resolve(previous), ['/S', '/D=' + install])
  await visit('0.1.0', 17310, async socket => {
    assert(await evaluate(socket, "localStorage.setItem('botcord-preferences', JSON.stringify({state:{theme:'oled',density:'compact',channelWidth:271},version:0})); true"))
    const db = new DatabaseSync(database)
    try { db.prepare('INSERT INTO accounts VALUES (?, ?)').run(fixtureId, JSON.stringify(account)) }
    finally { db.close() }
  })
  run('cmdkey.exe', ['/generic:' + credentialTarget, '/user:' + fixtureId, '/pass:synthetic-upgrade-fixture'])
  saved = true
  const verifyCredential = () => assert(run('cmdkey.exe', ['/list:' + credentialTarget]).includes(credentialTarget))
  verifyCredential()
  await visit('0.1.0', 17311, async socket => {
    assert(await evaluate(socket, 'window.__TAURI_INTERNALS__.invoke("accounts").then(accounts => accounts.some(account => account.id === ' + JSON.stringify(fixtureId) + '))'))
    assert.equal(await evaluate(socket, 'document.documentElement.dataset.theme'), 'oled')
  })
  run(resolve(next), ['/S', '/D=' + install])
  await visit(nextVersion, 17312, async socket => {
    const name = await evaluate(socket, 'window.__TAURI_INTERNALS__.invoke("accounts").then(accounts => accounts.find(account => account.id === ' + JSON.stringify(fixtureId) + ')?.username)')
    assert.equal(name, account.username, 'Existing account metadata did not survive the upgrade')
    assert.equal(await evaluate(socket, 'document.documentElement.dataset.theme'), 'oled', 'Existing appearance setting did not survive the upgrade')
    assert.equal(await evaluate(socket, "JSON.parse(localStorage.getItem('botcord-preferences')).state.channelWidth"), 271)
    verifyCredential()
  })
  console.log('NSIS upgrade from 0.1.0 preserved settings, a saved bot account, and its synthetic Windows credential.')
} finally {
  if (saved) run('cmdkey.exe', ['/delete:' + credentialTarget])
  const uninstall = join(install, 'uninstall.exe')
  if (existsSync(uninstall)) run(uninstall, ['/S'])
}
