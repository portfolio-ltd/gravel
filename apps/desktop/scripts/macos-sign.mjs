// macOS code signing for what the installer carries besides the shell.
//
// Apple notarizes an app only when every binary file inside it has its own
// Developer ID signature with a secure timestamp, and every executable runs
// under the hardened runtime. Tauri signs the shell and seals the bundle; it
// does not sign files under Resources, which is where the bundled Python is.
import { execFileSync } from "node:child_process"
import { closeSync, lstatSync, openSync, readSync, readdirSync } from "node:fs"
import { join } from "node:path"

// Mach-O magic numbers as the first four bytes read: 64-bit, 32-bit, and universal ("fat") files
const MACH_O = new Set(["cffaedfe", "cefaedfe", "feedfacf", "feedface", "cafebabe", "bebafeca"])

export function isMachO(path) {
  const head = Buffer.alloc(4)
  const fd = openSync(path, "r")
  try {
    if (readSync(fd, head, 0, 4, 0) < 4) return false
  } finally {
    closeSync(fd)
  }
  return MACH_O.has(head.toString("hex"))
}

/** Every Mach-O file under dir (symlinks are not followed). */
export function machOFiles(dir) {
  const found = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const info = lstatSync(path)
    if (info.isDirectory()) found.push(...machOFiles(path))
    else if (info.isFile() && isMachO(path)) found.push(path)
  }
  return found
}

/** The identity to sign with, or null for an ad-hoc build ("-" or nothing set). */
export function signingIdentity(env = process.env) {
  const identity = (env.APPLE_SIGNING_IDENTITY ?? "").trim()
  return identity && identity !== "-" ? identity : null
}

function codesign(args, paths) {
  for (let i = 0; i < paths.length; i += 40) execFileSync("codesign", [...args, ...paths.slice(i, i + 40)], { stdio: "inherit" })
}

/** Sign the bundled Python: its libraries first, then the interpreter (signing goes inside out).
 *  The interpreter runs under the hardened runtime and needs no entitlements: once every
 *  library carries the same Team ID, library validation lets it load them. */
export function signPython(pyDir, identity, { timestamp = true, hardened = true } = {}) {
  const interpreter = join(pyDir, "bin", "python3")
  const files = machOFiles(pyDir)
  const libraries = files.filter((path) => path !== interpreter)
  const base = ["--force", "--sign", identity, ...(timestamp ? ["--timestamp"] : [])]
  codesign(base, libraries)
  codesign([...base, ...(hardened ? ["--options", "runtime"] : [])], [interpreter])
  return files.length
}
