// Compiles the companion's core for this computer and runs the live bridge tests against it.
// Usage: JAVA_HOME=<a JDK 17+> node companion/harness/run.mjs   (fetches org.json once from Maven Central; Android has it built in)
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { createHash } from 'node:crypto'

const root = join(import.meta.dirname, '..'), out = join(root, 'build', 'harness'), jar = join(out, 'json.jar'), exe = process.platform === 'win32' ? '.exe' : ''
if (!process.env.JAVA_HOME) { console.error('Set JAVA_HOME to a JDK (17 or newer).'); process.exit(1) }
const bin = (n) => join(process.env.JAVA_HOME, 'bin', n + exe)
mkdirSync(join(out, 'classes'), { recursive: true })
if (!existsSync(jar)) {
  const data = Buffer.from(await (await fetch('https://repo1.maven.org/maven2/org/json/json/20240303/json-20240303.jar')).arrayBuffer())
  if (createHash('sha256').update(data).digest('hex') !== '3cf6cd6892e32e2b4c1c39e0f52f5248a2f5b37646fdfbb79a66b46b618414ed') { console.error('The downloaded org.json does not match its known checksum. Stopping.'); process.exit(1) }
  writeFileSync(jar, data)
}
const core = join(root, 'app/src/main/java/com/hobbay/companion/core')
execFileSync(bin('javac'), ['--release', '17', '-cp', jar, '-d', join(out, 'classes'), ...readdirSync(core).map((f) => join(core, f)), join(root, 'harness/Harness.java')], { stdio: 'inherit' })
const r = spawnSync(process.execPath, [join(root, '../node_modules/vitest/vitest.mjs'), 'run', 'src/control/browser/bridge.live.test.ts', ...process.argv.slice(2)], { cwd: join(root, '..'), stdio: 'inherit', env: { ...process.env, HARNESS_JAVA: bin('java'), HARNESS_CP: [join(out, 'classes'), jar].join(delimiter) } })
process.exit(r.status ?? 1)
