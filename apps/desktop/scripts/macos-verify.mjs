// Is the built macOS app ready to hand to people? Checks what Gatekeeper checks:
// a Developer ID signature with a timestamp on every binary, the hardened runtime
// on every executable, Apple's notarization and the stapled ticket.
//
//   node scripts/macos-verify.mjs [Gravel.app] [Gravel_x.y.z_arch.dmg]
//
// Exits 0 when the app passes, 1 when it does not (an ad-hoc build does not).
import { spawnSync } from "node:child_process"
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { machOFiles } from "./macos-sign.mjs"

if (process.platform !== "darwin") {
  console.error("This check runs on macOS only.")
  process.exit(1)
}

const desktop = join(dirname(fileURLToPath(import.meta.url)), "..")
const bundle = join(desktop, "src-tauri", "target", "release", "bundle")
const { version, productName } = JSON.parse(readFileSync(join(desktop, "src-tauri", "tauri.conf.json"), "utf8"))
const arch = process.arch === "arm64" ? "aarch64" : "x64"
const app = process.argv[2] ?? join(bundle, "macos", `${productName}.app`)
const dmg = process.argv[3] ?? join(bundle, "dmg", `${productName}_${version}_${arch}.dmg`)

const run = (cmd, args) => {
  const res = spawnSync(cmd, args, { encoding: "utf8" })
  return { ok: res.status === 0, text: `${res.stdout ?? ""}${res.stderr ?? ""}`.trim() }
}
const field = (text, name) => text.split("\n").find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1) ?? null

/** A thin Mach-O file's type is the fourth 32-bit word; 2 is an executable. */
function isExecutable(path) {
  const head = Buffer.alloc(16)
  const fd = openSync(path, "r")
  try {
    readSync(fd, head, 0, 16, 0)
  } finally {
    closeSync(fd)
  }
  const magic = head.toString("hex", 0, 4)
  if (magic === "cffaedfe" || magic === "cefaedfe") return head.readUInt32LE(12) === 2
  return path.includes("/Contents/MacOS/")  // universal file: go by where it sits
}

let failed = false
const report = (ok, label, detail = "") => {
  if (!ok) failed = true
  console.log(`${ok ? "ok  " : "NO  "} ${label}${detail ? `: ${detail}` : ""}`)
}
const note = (label, detail) => console.log(`note ${label}: ${detail}`)

if (!existsSync(app)) {
  console.error(`No app at ${app}. Build it first: npm run dist`)
  process.exit(1)
}
console.log(app)

const seal = run("codesign", ["--verify", "--deep", "--strict", app])
report(seal.ok, "signature and seal are valid", seal.ok ? "" : seal.text.split("\n")[0])

const problems = { identity: [], timestamp: [], runtime: [] }
const teams = new Set()
const binaries = machOFiles(app)
for (const path of binaries) {
  const info = run("codesign", ["-dvv", path]).text
  const name = relative(app, path)
  if (!(field(info, "Authority") ?? "").startsWith("Developer ID Application:")) problems.identity.push(name)
  if (!field(info, "Timestamp")) problems.timestamp.push(name)
  if (isExecutable(path) && !/flags=\S*runtime/.test(info)) problems.runtime.push(name)
  teams.add(field(info, "TeamIdentifier") ?? "not set")
}
const sample = (list) => `${list.length} of ${binaries.length}, for example ${list.slice(0, 2).join(", ")}`
report(!problems.identity.length, "every binary is signed with a Developer ID", problems.identity.length ? sample(problems.identity) : `${binaries.length} files`)
report(!problems.timestamp.length, "every signature has a secure timestamp", problems.timestamp.length ? sample(problems.timestamp) : "")
report(!problems.runtime.length, "every executable uses the hardened runtime", problems.runtime.length ? sample(problems.runtime) : "")
report(teams.size === 1 && !teams.has("not set"), "one Team ID throughout", [...teams].join(", "))

const gate = run("spctl", ["-a", "-vv", "-t", "exec", app])
const source = field(gate.text, "source") ?? gate.text.split("\n")[0].split(": ").pop()
report(gate.ok && source === "Notarized Developer ID", "Gatekeeper accepts the app as notarized", source)
const staple = run("xcrun", ["stapler", "validate", app])
report(staple.ok, "the notarization ticket is stapled to the app", staple.ok ? "" : "no ticket (the first open would need a connection to Apple)")

if (existsSync(dmg)) {
  console.log(dmg)
  const signed = run("codesign", ["-dvv", dmg]).text
  const authority = field(signed, "Authority")
  report((authority ?? "").startsWith("Developer ID Application:"), "the disk image is signed with a Developer ID", authority ?? "not signed")
  // The app inside is what Gatekeeper judges at first open; a notarized image is Apple's recommendation on top
  const image = run("xcrun", ["stapler", "validate", dmg])
  note("the disk image has its own notarization ticket", image.ok ? "yes" : "no")
} else {
  note("disk image", `none at ${dmg}`)
}

console.log(failed ? "\nNot ready: people who download this build will be stopped by macOS at first open." : "\nReady to publish.")
process.exit(failed ? 1 : 0)
