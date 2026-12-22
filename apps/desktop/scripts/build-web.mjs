// Build the web UI as static files (apps/web/out), which the local API serves.
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const web = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "web")
const npm = process.platform === "win32" ? "npm.cmd" : "npm"
if (!existsSync(join(web, "node_modules"))) execFileSync(npm, ["ci"], { cwd: web, stdio: "inherit" })
execFileSync(npm, ["run", "build"], { cwd: web, stdio: "inherit" })
console.log(`web build ready: ${join(web, "out")}`)
