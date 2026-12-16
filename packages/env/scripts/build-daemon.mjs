// `npm run build:daemon`: builds the local pi-env daemon (`cargo build --locked` in `daemon/`), reusing a build of the
// same sources. Each checkout or worktree would otherwise compile the daemon from scratch (~10 s, a minute of CPU)
// although it rarely changes. A build is kept in the user's cache folder under a hash of everything it is built from
// (the crate's sources and manifests, the toolchain file, the package version build.rs reads, the platform); a
// checkout whose daemon hashes the same gets a copy at `daemon/target/debug/`, where `localDaemon()` finds it.
// Usage: node scripts/build-daemon.mjs
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..");
const DAEMON = join(PACKAGE, "daemon");
const BINARY = process.platform === "win32" ? "pi-env.exe" : "pi-env";
const BUILT = join(DAEMON, "target", "debug", BINARY);

const cached = join(cacheFolder(), sourceHash(), BINARY);
if (existsSync(cached)) {
	place(cached, BUILT);
	console.log(`pi-env daemon: reused the build of these sources (${cached})`);
	process.exit(0);
}

const cargo = spawnSync("cargo", ["build", "--locked"], { cwd: DAEMON, stdio: "inherit" });
if (cargo.error?.code === "ENOENT") {
	console.error("The pi-env daemon is built with cargo, which is not installed: see https://rustup.rs");
	process.exit(1);
}
if (cargo.error) throw cargo.error;
if (cargo.status !== 0) process.exit(cargo.status ?? 1);
place(BUILT, cached);

/** The hash of what the daemon is built from: every file under `src/`, the manifests, build.rs and its input. */
function sourceHash() {
	const hash = createHash("sha256");
	hash.update(`${process.platform} ${process.arch}\n`);
	const files = [
		"Cargo.toml",
		"Cargo.lock",
		"rust-toolchain.toml",
		"build.rs",
		...listed(join(DAEMON, "src")).map((file) => relative(DAEMON, file)),
	].sort();
	for (const file of files) hash.update(`${file.replaceAll("\\", "/")}\n`).update(readFileSync(join(DAEMON, file)));
	// build.rs bakes the package version into the binary.
	hash.update(JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8")).version);
	return hash.digest("hex").slice(0, 32);
}

function listed(folder) {
	return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? listed(join(folder, entry.name)) : [join(folder, entry.name)],
	);
}

/**
 * The user's cache folder for daemon builds: `PI_ENV_DAEMON_CACHE` (test.sh passes the real one into its isolated home),
 * else %LOCALAPPDATA% on Windows, ~/Library/Caches on macOS, ~/.cache elsewhere.
 */
function cacheFolder() {
	if (process.env.PI_ENV_DAEMON_CACHE) return process.env.PI_ENV_DAEMON_CACHE;
	const base =
		process.platform === "win32"
			? (process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"))
			: process.platform === "darwin"
				? join(homedir(), "Library", "Caches")
				: join(homedir(), ".cache");
	return join(base, "pi-env-daemon");
}

/** Copies `from` to `to` through a temporary name, so a concurrent build never sees half a binary. */
function place(from, to) {
	mkdirSync(dirname(to), { recursive: true });
	const temporary = `${to}.${process.pid}.tmp`;
	copyFileSync(from, temporary);
	chmodSync(temporary, 0o755);
	renameSync(temporary, to);
}
