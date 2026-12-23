// Assemble what the installer carries besides the shell: a private Python with the
// API's packages, the API, the runner package and the built UI → build/resources/.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { signPython, signingIdentity } from "./macos-sign.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const desktop = join(here, "..")
const apps = join(desktop, "..")
const out = join(desktop, "build", "resources")
const cache = join(desktop, "build", "cache")

// python-build-standalone: relocatable CPython builds (https://github.com/astral-sh/python-build-standalone)
const PY_RELEASE = "20261215"
const PY_VERSION = "3.12.16"
const TARGETS = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "linux-x64": "x86_64-unknown-linux-gnu",
  "win32-x64": "x86_64-pc-windows-msvc",
}
const target = TARGETS[`${process.platform}-${process.arch}`]
if (!target) throw new Error(`No bundled Python for ${process.platform}-${process.arch}`)
const asset = `cpython-${PY_VERSION}+${PY_RELEASE}-${target}-install_only_stripped.tar.gz`
const base = `https://github.com/astral-sh/python-build-standalone/releases/download/${PY_RELEASE}`

async function download(url, to) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  writeFileSync(to, Buffer.from(await res.arrayBuffer()))
}

async function fetchPython() {
  mkdirSync(cache, { recursive: true })
  const tarball = join(cache, asset)
  if (!existsSync(tarball)) {
    console.log(`downloading ${asset}`)
    await download(`${base}/${asset}`, tarball)
  }
  // The release publishes SHA256SUMS; refuse a tarball that doesn't match
  const sums = join(cache, `SHA256SUMS-${PY_RELEASE}`)
  if (!existsSync(sums)) await download(`${base}/SHA256SUMS`, sums)
  const expected = readFileSync(sums, "utf8").split("\n").map((l) => l.trim().split(/\s+/)).find(([, name]) => name === asset)?.[0]
  const actual = createHash("sha256").update(readFileSync(tarball)).digest("hex")
  if (!expected || expected !== actual) {
    rmSync(tarball)
    throw new Error(`checksum mismatch for ${asset} (expected ${expected ?? "an entry in SHA256SUMS"}, got ${actual})`)
  }
  return tarball
}

/** Replace every symlink with a copy of what it points at: installers don't all keep links. */
function dereference(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const info = lstatSync(path)
    if (info.isSymbolicLink()) {
      const real = resolve(dir, readlinkSync(path))
      rmSync(path)
      if (existsSync(real)) cpSync(real, path, { recursive: statSync(real).isDirectory(), dereference: true })
    } else if (info.isDirectory()) {
      dereference(path)
    }
  }
}

function prune(dir, names) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (!lstatSync(path).isDirectory()) continue
    if (names.has(name)) rmSync(path, { recursive: true, force: true })
    else prune(path, names)
  }
}

/** Drop what a private, run-only interpreter never uses: duplicate launchers, headers, the
 *  embedding library and Tcl/Tk. The remaining binary is self-contained. */
function slim(dir) {
  const gone = ["include", "share"]
  if (process.platform !== "win32") {
    for (const name of readdirSync(join(dir, "bin"))) if (name !== "python3") gone.push(join("bin", name))
    for (const name of readdirSync(join(dir, "lib"))) {
      if (/^lib(python|tcl|tk).*\.(dylib|so(\.[0-9.]+)?|tbd\.in|a)$/.test(name) || /^(tcl|tk|itcl|thread)[0-9]/.test(name) || name === "pkgconfig") gone.push(join("lib", name))
    }
  }
  for (const rel of gone) rmSync(join(dir, rel), { recursive: true, force: true })
}

if (!existsSync(join(apps, "web", "out", "index.html"))) throw new Error("Build the UI first: npm run build:web")
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const tarball = await fetchPython()
execFileSync("tar", ["-xzf", tarball, "-C", out])  // unpacks to python/
const pyDir = join(out, "python")
const python = process.platform === "win32" ? join(pyDir, "python.exe") : join(pyDir, "bin", "python3")
console.log("installing the API's packages into the bundled Python")
execFileSync(python, ["-m", "pip", "install", "--quiet", "--no-compile", "--disable-pip-version-check", "--no-warn-script-location",
  "-r", join(apps, "api", "requirements.txt")], { stdio: "inherit" })
dereference(pyDir)
prune(pyDir, new Set(["__pycache__", "test", "tests", "idlelib", "tkinter", "turtledemo", "ensurepip", "lib2to3", "pip", "setuptools"]))
slim(pyDir)
// -B: a check that left compiled files behind would ship them (and they grow the app by half)
const importCheck = () => execFileSync(python, ["-B", "-c",
  "import fastapi, uvicorn, websockets, sqlalchemy, aiosqlite, alembic, cryptography, anthropic, openai, ssl, sqlite3"], { stdio: "inherit" })
importCheck()

// A build signed with a Developer ID (APPLE_SIGNING_IDENTITY) signs Python's binaries too, or Apple
// refuses to notarize the app. The second check proves the signed interpreter still loads them all.
const identity = process.platform === "darwin" ? signingIdentity() : null
if (identity) {
  console.log(`signing the bundled Python as ${identity}`)
  console.log(`signed ${signPython(pyDir, identity)} binaries`)
  importCheck()
}

const skip = new Set([".venv", "tests", "__pycache__", ".pytest_cache", ".ruff_cache", "uploads"])
cpSync(join(apps, "api"), join(out, "api"), {
  recursive: true,
  filter: (src) => !skip.has(src.split(/[\\/]/).pop()) && !/\.(db|pyc)$/.test(src) && !/requirements-dev\.txt$|ruff\.toml$|pytest\.ini$/.test(src),
})
cpSync(join(apps, "runtime", "gravel_runtime"), join(out, "runtime", "gravel_runtime"), {
  recursive: true, filter: (src) => !src.endsWith("__pycache__"),
})
cpSync(join(apps, "web", "out"), join(out, "web"), { recursive: true })

const size = (dir) => readdirSync(dir).reduce((sum, name) => {
  const path = join(dir, name), info = lstatSync(path)
  return sum + (info.isDirectory() ? size(path) : info.size)
}, 0)
for (const part of ["python", "api", "runtime", "web"]) console.log(`${part.padEnd(8)} ${(size(join(out, part)) / 1e6).toFixed(1)} MB`)
