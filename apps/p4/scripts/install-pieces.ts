// The pieces of the command-line install (docs/install.md "The pieces", "The manifest") for this checkout, written into
// a folder laid out as a dl channel: `manifest.json` and `files/<file>`. The Node pieces come from nodejs.org's official
// archives checked against apps/p4-mac/scripts/pins/pins.env, each with esbuild's binary of p4's version from npm,
// checked against the repository's package-lock.json. Linux Node also gets its own libatomic (build needs ar and a
// C++17 compiler). The pi-env pieces come from the daemons in packages/env/bin (CI builds them from the commit,
// env-daemons.yml with `stamp`; their version, the host's daemon's, names the pieces). The
// Pi Roam piece from `release:p4:local`'s install, built by the pinned Node, with what is not the same on every platform
// taken out and replaced by relative links into the build's folder (`pi-env`, `node`), which the installer makes. Downloads are cached in the system's temporary folder and checked
// again at every use; every download and command has a time limit. Run from the repository root (this machine must be
// one of the Node pieces' platforms, and packages/env/bin must hold every system's daemon, as release:p4:local
// requires; apps/p4-mac/scripts/nightly-daemons.sh puts the nightly's there):
//   npm run pieces:p4:local -- --out /tmp/p4-pieces [--force]

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { bounded } from "./bounded.ts";
import { P4, REPOSITORY } from "./build-release.ts";
import { realOf, within } from "./release-local.ts";
import { type TarEntry, writeTarGz } from "./tar-gz.ts";

const USAGE = `Usage: npm run pieces:p4:local -- --out <dir> [--force]

  --out <dir>   Where the channel goes, outside the repository: manifest.json and files/
  --force       Replace the manifest.json and files/ a previous run left in <dir>`;

/**
 * Every platform pins.env pins Node for (those nodejs.org has an official build of), with the Node piece it gets:
 * `tar.gz` is built where "both" serves; `none` is pinned only, so the version moves for every platform at once:
 * Windows, whose `.zip` piece comes later (docs/install.md "Platforms").
 */
export const NODE_PINS = {
	"darwin-arm64": "tar.gz",
	"darwin-x64": "tar.gz",
	"linux-x64": "tar.gz",
	"linux-arm64": "tar.gz",
	"windows-x64": "none",
	"windows-arm64": "none",
} as const satisfies Record<string, "tar.gz" | "none">;

/** A platform pins.env pins Node for. */
export type PinnedPlatform = keyof typeof NODE_PINS;

/** A platform with a Node piece. */
export type NodePlatform = {
	[P in PinnedPlatform]: (typeof NODE_PINS)[P] extends "tar.gz" ? P : never;
}[PinnedPlatform];

/** The platforms with a Node piece, in NODE_PINS' order. */
export const NODE_PLATFORMS: readonly NodePlatform[] = pinnedPlatforms().filter(
	(platform): platform is NodePlatform => NODE_PINS[platform] === "tar.gz",
);

/** NODE_PINS' platforms, in its order. */
function pinnedPlatforms(): PinnedPlatform[] {
	// Object.keys types its keys as string; NODE_PINS is a literal with exactly these.
	return Object.keys(NODE_PINS) as PinnedPlatform[];
}

/** A piece as the manifest names it. */
export type Piece = { readonly file: string; readonly sha256: string; readonly size: number };

/** What the manifest says, but its format (`MANIFEST_FORMAT`). */
export type Manifest = {
	readonly build: string;
	readonly sha: string;
	readonly node: string;
	readonly piEnv: string;
	readonly pieces: {
		readonly "pi-roam": Piece;
		readonly node: Readonly<Record<string, Piece>>;
		readonly piEnv: Readonly<Record<string, Piece>>;
	};
};

/**
 * The manifest's format: 2 since the build's own piece is `pieces["pi-roam"]`, `pieces.p4` in format 1. A reader that
 * knows neither refuses the manifest rather than missing a piece.
 */
export const MANIFEST_FORMAT = 2;

/**
 * The manifest's text as docs/install.md lays it out, which the `sh` installer reads with `grep` and `sed`: tabs, each
 * piece's object on one line with its keys in the order `file`, `sha256`, `size`, systems in byte order.
 */
export function manifestText(manifest: Manifest): string {
	const piece = (value: Piece): string =>
		`{ "file": ${JSON.stringify(value.file)}, "sha256": ${JSON.stringify(value.sha256)}, "size": ${value.size} }`;
	const systems = (pieces: Readonly<Record<string, Piece>>): string[] =>
		Object.keys(pieces)
			.sort(byBytes)
			.map(
				(system, at, all) =>
					`\t\t\t${JSON.stringify(system)}: ${piece(pieces[system]!)}${at < all.length - 1 ? "," : ""}`,
			);
	return [
		"{",
		`\t"format": ${MANIFEST_FORMAT},`,
		`\t"build": ${JSON.stringify(manifest.build)},`,
		`\t"sha": ${JSON.stringify(manifest.sha)},`,
		`\t"node": ${JSON.stringify(manifest.node)},`,
		`\t"piEnv": ${JSON.stringify(manifest.piEnv)},`,
		'\t"pieces": {',
		`\t\t"pi-roam": ${piece(manifest.pieces["pi-roam"])},`,
		'\t\t"node": {',
		...systems(manifest.pieces.node),
		"\t\t},",
		'\t\t"piEnv": {',
		...systems(manifest.pieces.piEnv),
		"\t\t}",
		"\t}",
		"}",
		"",
	].join("\n");
}

/** Compares two strings by their UTF-8 bytes. */
function byBytes(a: string, b: string): number {
	return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

/**
 * The Node pin: its version and, per platform, the official archive's and its binary's SHA-256 (`bin/node`; on
 * Windows the `.zip` and its `node.exe`).
 */
export type NodePins = {
	readonly version: string;
	readonly hashes: Readonly<Record<PinnedPlatform, { readonly archive: string; readonly binary: string }>>;
};

/**
 * pins.env's Node pins (`KEY=value` lines, other keys ignored): the unsuffixed hashes are darwin-arm64's (the Mac
 * app's), the others' carry the platform as a suffix (`NODE_ARCHIVE_SHA256_LINUX_X64`, `_WINDOWS_X64`).
 */
export function nodePins(text: string): NodePins {
	const values = new Map<string, string>();
	for (const line of text.split("\n")) {
		const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
		if (match !== null) values.set(match[1]!, match[2]!);
	}
	const value = (key: string): string => {
		const found = values.get(key);
		if (found === undefined || found === "") throw new Error(`install-pieces: pins.env has no ${key}`);
		return found;
	};
	const suffix = (platform: PinnedPlatform): string =>
		platform === "darwin-arm64" ? "" : `_${platform.toUpperCase().replace("-", "_")}`;
	const hashes = Object.fromEntries(
		pinnedPlatforms().map((platform) => [
			platform,
			{
				archive: value(`NODE_ARCHIVE_SHA256${suffix(platform)}`),
				binary: value(`NODE_BINARY_SHA256${suffix(platform)}`),
			},
		]),
	) as Record<PinnedPlatform, { readonly archive: string; readonly binary: string }>;
	return { version: value("NODE_VERSION"), hashes };
}

/** The systems pi-env ships a daemon for, as pi-env names them: the keys of the manifest's pi-env pieces. */
export const DAEMON_SYSTEMS = [
	"android-arm64",
	"android-x64",
	"darwin-arm64",
	"darwin-x64",
	"linux-arm64",
	"linux-x64",
	"windows-arm64",
	"windows-x64",
] as const;

/** System `system`'s daemon in pi-env's `bin/`: `pi-env-<system>/pi-env`, `pi-env.exe` on Windows. */
export function daemonPath(system: string): string {
	return `pi-env-${system}/${system.startsWith("windows-") ? "pi-env.exe" : "pi-env"}`;
}

/** The version a daemon's `--version` prints (`pi-env <version>`). */
export function daemonVersion(printed: string): string {
	const version = /^pi-env (\S+)\n?$/.exec(printed)?.[1];
	if (version === undefined)
		throw new Error(`install-pieces: a daemon's --version printed ${JSON.stringify(printed)}`);
	return version;
}

/** The entries of the Pi Roam piece: `bin/pi-roam` (the launcher) and `node_modules/`, as docs/install.md lays it out. */
export async function piRoamEntries(
	nodeModules: string,
	launcher: string,
	esbuild: EsbuildPackages,
): Promise<TarEntry[]> {
	const entries: TarEntry[] = [
		{ kind: "folder", path: "bin" },
		{ kind: "file", path: "bin/pi-roam", source: launcher, executable: true },
		{ kind: "folder", path: "node_modules" },
	];
	await walk(nodeModules, "node_modules", entries);
	// Dangling until the installer makes the build's `pi-env` link: Pi Roam finds the daemons in pi-env's `bin/`
	// (src/daemons.ts), through links.
	entries.push({ kind: "link", path: "node_modules/@earendil-works/pi-env/bin", target: "../../../pi-env" });
	// esbuild resolves `@esbuild/<platform>/bin/esbuild` (its lib/main.js): each platform's package names the binary of
	// the build's Node piece, so the piece holds no platform's binary.
	entries.push({ kind: "folder", path: "node_modules/@esbuild" });
	for (const [platform, folder] of esbuild) {
		const at = `node_modules/@esbuild/${platform}`;
		entries.push(
			{ kind: "folder", path: at },
			{ kind: "file", path: `${at}/package.json`, source: join(folder, "package.json"), executable: false },
			{ kind: "folder", path: `${at}/bin` },
			{ kind: "link", path: `${at}/bin/esbuild`, target: "../../../../node/bin/esbuild" },
		);
	}
	return entries;
}

/** Each platform's unpacked `@esbuild/<platform>` package (its `package/` folder). */
export type EsbuildPackages = ReadonlyMap<NodePlatform, string>;

/**
 * Adds the entries of `folder` (as `path`) to `entries`, but what differs by platform or names something outside:
 * npm's `.bin` links, its hidden lock, pi-env's `bin/` (the daemons) and `@esbuild/` (esbuild's binary). Refuses a link.
 */
async function walk(folder: string, path: string, entries: TarEntry[]): Promise<void> {
	for (const name of (await readdir(folder)).sort(byBytes)) {
		const at = `${path}/${name}`;
		if (name === ".bin" || LEFT_OUT.has(at)) continue;
		const source = join(folder, name);
		const found = await lstat(source);
		if (found.isSymbolicLink())
			throw new Error(`install-pieces: ${source} is a link; the Pi Roam piece holds none of npm's`);
		if (found.isDirectory()) {
			entries.push({ kind: "folder", path: at });
			await walk(source, at, entries);
		} else if (found.isFile()) {
			entries.push({ kind: "file", path: at, source, executable: (found.mode & 0o100) !== 0 });
		} else throw new Error(`install-pieces: ${source} is neither a file nor a folder`);
	}
}

/** What the Pi Roam piece leaves out of the install's `node_modules`, besides every `.bin`. */
const LEFT_OUT = new Set([
	"node_modules/.package-lock.json",
	"node_modules/@earendil-works/pi-env/bin",
	"node_modules/@esbuild",
]);

/**
 * The check of each file of the Pi Roam piece: refuses a native file (a `.node` addon, Mach-O, ELF or PE: one platform's)
 * and a file naming one of `folders` (the release's folder: the install's lock names its temporary tarballs).
 */
export function piRoamFileCheck(folders: readonly string[]): (entry: TarEntry, bytes: Buffer) => void {
	const named = folders.map((folder) => Buffer.from(folder));
	return (entry, bytes) => {
		if (nativeFile(entry.path, bytes)) {
			throw new Error(
				`install-pieces: ${entry.path} is a native file; the Pi Roam piece is the same on every platform`,
			);
		}
		if (named.some((folder) => bytes.includes(folder))) {
			throw new Error(`install-pieces: ${entry.path} names the release's folder`);
		}
	};
}

/** Whether the file at `path` with `bytes` is of one platform: a `.node` addon, Mach-O, ELF or PE. */
export function nativeFile(path: string, bytes: Buffer): boolean {
	return path.endsWith(".node") || NATIVE.some((magic) => bytes.subarray(0, magic.length).equals(magic));
}

/** The first bytes of native executables and libraries: ELF, Mach-O (both byte orders, 32 and 64 bit, fat), PE. */
const NATIVE = ["7f454c46", "feedface", "feedfacf", "cefaedfe", "cffaedfe", "cafebabe", "bebafeca", "4d5a"].map((hex) =>
	Buffer.from(hex, "hex"),
);

/** Downloads are kept here between runs, and checked again at every use. */
const CACHE = join(tmpdir(), "p4-pieces-cache");

/** A download's time limit. */
const DOWNLOAD_MS = 600_000;

/** An unpacking's time limit, in seconds. */
const UNPACK_SECONDS = 300;

/** The file `name` from `url` in the cache, downloaded when it is not there or not what `valid` accepts. */
async function cached(
	url: string,
	name: string,
	valid: (bytes: Buffer) => boolean,
	fallback?: string,
): Promise<string> {
	const file = join(CACHE, name);
	const kept = await readFile(file).catch(() => undefined);
	if (kept !== undefined && valid(kept)) return file;
	await mkdir(CACHE, { recursive: true });
	console.log(`Downloading ${url}`);
	const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
	// Only a removed file warrants trying the archive. Never retry a failed integrity check at another origin.
	if (fallback !== undefined && (response.status === 404 || response.status === 410)) {
		await response.body?.cancel();
		return cached(fallback, name, valid);
	}
	if (!response.ok) throw new Error(`install-pieces: ${url}: ${response.status}`);
	const bytes = Buffer.from(await response.arrayBuffer());
	if (!valid(bytes)) throw new Error(`install-pieces: ${url} is not the pinned file`);
	const part = `${file}.${process.pid}.part`;
	await writeFile(part, bytes);
	await rename(part, file);
	return file;
}

/** `bytes`' SHA-256, hex. */
function sha256(bytes: Buffer): string {
	return createHash("sha256").update(bytes).digest("hex");
}

/** Whether `bytes` are what an npm integrity string (`sha512-<base64>`) names. */
function hasIntegrity(bytes: Buffer, integrity: string): boolean {
	return integrity === `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
}

/** Unpacks `members` (all when none are named) of the archive `file` into `folder`. */
async function unpack(file: string, folder: string, members: readonly string[] = []): Promise<void> {
	await mkdir(folder, { recursive: true });
	await bounded("tar", ["-xf", file, "-C", folder, ...members], { seconds: UNPACK_SECONDS });
}

/** A package of the repository's lock: where npm got it and its integrity. */
type Locked = { readonly version: string; readonly resolved: string; readonly integrity: string };

/** esbuild's binary package for each platform at p4's esbuild version, unpacked into `work`, checked against the lock. */
async function esbuildPackages(
	version: string,
	lock: Readonly<Record<string, Locked>>,
	work: string,
): Promise<EsbuildPackages> {
	const packages = new Map<NodePlatform, string>();
	for (const platform of NODE_PLATFORMS) {
		const locked = lock[`node_modules/@esbuild/${platform}`];
		if (locked?.version !== version) {
			throw new Error(`install-pieces: the lock has no @esbuild/${platform} ${version} (p4's esbuild)`);
		}
		const tgz = await cached(locked.resolved, `esbuild-${platform}-${version}.tgz`, (bytes) =>
			hasIntegrity(bytes, locked.integrity),
		);
		const folder = join(work, `esbuild-${platform}`);
		await unpack(tgz, folder, ["package/package.json", "package/bin/esbuild"]);
		packages.set(platform, join(folder, "package"));
	}
	return packages;
}

/** The official Node archive of `platform`, from the cache or nodejs.org, checked against its pin. */
function nodeArchive(pins: NodePins, platform: NodePlatform): Promise<string> {
	const name = `node-${pins.version}-${platform}.tar.xz`;
	return cached(
		`https://nodejs.org/dist/${pins.version}/${name}`,
		name,
		(bytes) => sha256(bytes) === pins.hashes[platform].archive,
	);
}

// Debian 12's libatomic1 depends only on libc (GLIBC_2.14 on x64, GLIBC_2.17 on arm64), within Node's baseline.
const GCC_VERSION = "12.2.0";
const GCC = `${GCC_VERSION}-14+deb12u1`;
const POOL = "pool/main/g/gcc-12";
const DEBIAN = `https://deb.debian.org/debian/${POOL}`;
// Update with GCC: the snapshot must have both libatomic packages and gcc-12-base.
const SNAPSHOT = `https://snapshot.debian.org/archive/debian/20250601T000000Z/${POOL}`;
const LIBATOMIC = {
	"linux-x64": {
		arch: "amd64",
		triplet: "x86_64-linux-gnu",
		sha256: "fbd4e154a6b444229ea002cc209df099209c0adc09102e5fd21239a3d2b55e2d",
	},
	"linux-arm64": {
		arch: "arm64",
		triplet: "aarch64-linux-gnu",
		sha256: "1693aa13ce2b30d061a519fc28b77b9bab8c8e45804ced5969d99821e1bc2159",
	},
} as const;

/** Debian retires superseded packages from its pool. The same pin applies to the archived copy. */
export function debianPackage(name: string, hash: string): Promise<string> {
	return cached(`${DEBIAN}/${name}`, name, (bytes) => sha256(bytes) === hash, `${SNAPSHOT}/${name}`);
}

/** Extract only the named regular file, never the package's symlinks. No dpkg or installation on the build host. */
async function debFile(folder: string, name: string, hash: string, path: string): Promise<string> {
	const file = await debianPackage(name, hash);
	await mkdir(folder, { recursive: true });
	await bounded("ar", ["x", file, "data.tar.xz"], { cwd: folder, seconds: UNPACK_SECONDS });
	await unpack(join(folder, "data.tar.xz"), folder, [`./${path}`]);
	return join(folder, path);
}

/** One pinned build tool for both architectures, built on the host (macOS or Linux). Only its GPLv3 text ships. */
async function linuxTools(work: string): Promise<{ patchelf: string; notice: string }> {
	const version = "0.19.3";
	const name = `patchelf-${version}.tar.bz2`;
	const archive = await cached(
		`https://github.com/NixOS/patchelf/releases/download/${version}/${name}`,
		name,
		(bytes) => sha256(bytes) === "20dbe23e9dbc4ad769078a867ad002c04297a069ff93c95fb72242dd55d4dd6f",
	);
	await unpack(archive, work);
	const source = join(work, `patchelf-${version}`);
	const patchelf = join(work, "patchelf");
	await bounded("c++", ["-std=c++17", join(source, "src/patchelf.cc"), "-o", patchelf], { seconds: 120 });

	// libatomic1's copyright is a link to gcc-12-base's, including the GCC Runtime Library Exception.
	const copyright = await debFile(
		join(work, "gcc"),
		`gcc-12-base_${GCC}_amd64.deb`,
		"1896a2aacf4ad681ff5eacc24a5b0ca4d5d9c9b9c9e4b6de5197bc1e116ea619",
		"usr/share/doc/gcc-12-base/copyright",
	);
	const notice = join(work, "LICENSE.libatomic");
	await writeFile(
		notice,
		[
			`libatomic.so.1 from Debian libatomic1 ${GCC}, unmodified. GPLv3 or later with GCC Runtime Library Exception 3.1.`,
			`Corresponding source (download the .dsc and both archives, then run dpkg-source -x gcc-12_${GCC}.dsc):`,
			`${DEBIAN}/gcc-12_${GCC}.dsc`,
			`${DEBIAN}/gcc-12_${GCC_VERSION}.orig.tar.gz`,
			`${DEBIAN}/gcc-12_${GCC}.debian.tar.xz`,
			`Archive: https://snapshot.debian.org/package/gcc-12/${GCC}/`,
			await readFile(copyright, "utf8"),
			await readFile(join(source, "COPYING"), "utf8"),
		].join("\n"),
	);
	return { patchelf, notice };
}

/** Node piece of `platform`: the checked Node runtime and esbuild's binary. */
async function nodePiece(
	pins: NodePins,
	platform: NodePlatform,
	esbuild: { readonly version: string; readonly folder: string },
	tools: Awaited<ReturnType<typeof linuxTools>>,
	work: string,
	files: string,
): Promise<Piece> {
	const top = `node-${pins.version}-${platform}`;
	const folder = join(work, "node", platform);
	await unpack(await nodeArchive(pins, platform), folder, [`${top}/bin/node`, `${top}/LICENSE`]);
	const node = join(folder, top, "bin", "node");
	if (sha256(await readFile(node)) !== pins.hashes[platform].binary) {
		throw new Error(`install-pieces: ${platform}'s bin/node is not the pinned binary`);
	}
	const entries: TarEntry[] = [
		{ kind: "file", path: "LICENSE", source: join(folder, top, "LICENSE"), executable: false },
		{ kind: "folder", path: "bin" },
		{ kind: "file", path: "bin/esbuild", source: join(esbuild.folder, "bin", "esbuild"), executable: true },
		{ kind: "file", path: "bin/node", source: node, executable: true },
	];
	const base = `node-${pins.version}-esbuild-${esbuild.version}-${platform}`;
	if (platform === "linux-x64" || platform === "linux-arm64") {
		const pin = LIBATOMIC[platform];
		const library = await debFile(
			folder,
			`libatomic1_${GCC}_${pin.arch}.deb`,
			pin.sha256,
			`usr/lib/${pin.triplet}/libatomic.so.1.2.0`,
		);
		// The installer runs bin/node directly, as do supervisors and workers via process.execPath. A RUNPATH on
		// just this executable works through every symlink without exporting LD_LIBRARY_PATH to agent commands.
		await bounded(tools.patchelf, ["--set-rpath", "$ORIGIN/../lib", node], { seconds: 60 });
		return writeLinuxNodePiece(files, base, entries, library, tools.notice);
	}
	const file = `${base}.tar.gz`;
	return { file, ...(await writeTarGz(join(files, file), entries)) };
}

/** Published names are immutable. Changing the library, notice or ELF rewrite must change the cache key. */
export async function writeLinuxNodePiece(
	files: string,
	base: string,
	entries: readonly TarEntry[],
	library: string,
	notice: string,
): Promise<Piece> {
	const staging = join(files, `${base}.part`);
	const written = await writeTarGz(staging, [
		...entries,
		{ kind: "folder", path: "lib" },
		{ kind: "file", path: "lib/libatomic.so.1", source: library, executable: false },
		{ kind: "file", path: "LICENSE.libatomic", source: notice, executable: false },
	]);
	const file = `${base}-atomic-${written.sha256.slice(0, 24)}.tar.gz`;
	await rename(staging, join(files, file));
	return { file, ...written };
}

/**
 * The pi-env pieces of the daemons in `bin` (pi-env's `bin/` layout), one per system, named by `version`; every system
 * must have its daemon there.
 */
async function piEnvPieces(bin: string, version: string, files: string): Promise<Record<string, Piece>> {
	const pieces: Record<string, Piece> = {};
	for (const system of DAEMON_SYSTEMS) {
		const path = daemonPath(system);
		const found = await lstat(join(bin, path)).catch(() => undefined);
		if (found?.isFile() !== true) throw new Error(`install-pieces: ${join(bin, path)} is missing`);
		const file = `pi-env-${version}-${system}.tar.gz`;
		const written = await writeTarGz(join(files, file), [
			{ kind: "folder", path: `pi-env-${system}` },
			{ kind: "file", path, source: join(bin, path), executable: true },
		]);
		pieces[system] = { file, ...written };
	}
	return pieces;
}

/** The Pi Roam piece of `build`: `release:p4:local`'s install built by `host`'s pinned Node, made the same for every platform. */
async function piRoamPiece(
	build: string,
	host: { readonly pins: NodePins; readonly platform: NodePlatform },
	esbuild: { readonly version: string; readonly packages: EsbuildPackages },
	work: string,
	files: string,
): Promise<Piece> {
	// The whole archive, so the build's npm is the pinned Node's too.
	const folder = join(work, "host-node");
	await unpack(await nodeArchive(host.pins, host.platform), folder);
	const bin = join(folder, `node-${host.pins.version}-${host.platform}`, "bin");
	if (sha256(await readFile(join(bin, "node"))) !== host.pins.hashes[host.platform].binary) {
		throw new Error(`install-pieces: ${host.platform}'s bin/node is not the pinned binary`);
	}
	const release = join(work, "release");
	await bounded("npm", ["run", "release:p4:local", "--", "--out", release, "--force", "--skip-test"], {
		cwd: REPOSITORY,
		env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}` },
		seconds: 1800,
	});
	const nodeModules = join(release, "install", "node_modules");
	const installed = JSON.parse(await readFile(join(nodeModules, "esbuild", "package.json"), "utf8")) as {
		readonly version: string;
	};
	if (installed.version !== esbuild.version) {
		throw new Error(`install-pieces: the release installed esbuild ${installed.version}, not ${esbuild.version}`);
	}
	const entries = await piRoamEntries(nodeModules, join(P4, "scripts", "pi-roam-launcher.sh"), esbuild.packages);
	const file = `pi-roam-${build}.tar.gz`;
	const written = await writeTarGz(join(files, file), entries, piRoamFileCheck([release, await realpath(release)]));
	return { file, ...written };
}

/** The platform with a Node piece this machine is; throws on another. */
function hostPlatform(): NodePlatform {
	const platform = `${process.platform}-${process.arch}`;
	const found = NODE_PLATFORMS.find((candidate) => candidate === platform);
	if (found === undefined) throw new Error(`install-pieces: no Node piece is built for ${platform}, this machine`);
	return found;
}

/** Runs git in the repository and answers its output, trimmed. */
function git(args: readonly string[]): string {
	return execFileSync("git", ["-C", REPOSITORY, ...args], {
		encoding: "utf8",
		env: { ...process.env, TZ: "UTC" },
		timeout: 60_000,
	}).trim();
}

/** What the script writes in its output folder, and so what `--force` removes there: nothing else. */
const MADE = ["manifest.json", "files"];

/**
 * The output folder `out`, ready: made when missing, used when empty, and with `force` cleared of what a previous run
 * made there. Refused: inside the repository or above it, by real paths, and a folder with other content.
 */
async function prepareChannel(out: string, force: boolean): Promise<string> {
	const path = await realOf(resolve(out));
	const repository = await realpath(REPOSITORY);
	if (within(repository, path) || within(path, repository)) {
		throw new Error(`install-pieces: ${path} must be outside the repository, and not above it`);
	}
	await mkdir(path, { recursive: true });
	const present = await readdir(path);
	if (present.some((name) => !MADE.includes(name))) {
		throw new Error(`install-pieces: ${path} holds something else than pieces of this script; not touched`);
	}
	if (present.length > 0 && !force) throw new Error(`install-pieces: ${path} holds pieces (pass --force)`);
	for (const name of MADE) await rm(join(path, name), { recursive: true, force: true });
	await mkdir(join(path, "files"));
	return path;
}

if (import.meta.main) {
	// The modes the pieces give, whatever the caller's umask.
	process.umask(0o022);
	const { values } = parseArgs({
		options: {
			out: { type: "string" },
			force: { type: "boolean", default: false },
			help: { type: "boolean", default: false },
		},
	});
	if (values.help || values.out === undefined) {
		console.log(USAGE);
		process.exit(values.help ? 0 : 2);
	}
	const platform = hostPlatform();
	const pins = join(REPOSITORY, "apps", "p4-mac", "scripts", "pins");
	const node = nodePins(await readFile(join(pins, "pins.env"), "utf8"));
	const daemons = join(REPOSITORY, "packages", "env", "bin");
	// The host's daemon says the version: CI's carry their build's (`<version>-build.<build>`), as every system's of one
	// run does; the Mac workflow's build-pi-roam checks it names this build.
	const piEnvVersion = daemonVersion(
		execFileSync(join(daemons, daemonPath(platform)), ["--version"], { encoding: "utf8", timeout: 60_000 }),
	);
	const p4 = JSON.parse(await readFile(join(P4, "package.json"), "utf8")) as {
		readonly dependencies: Readonly<Record<string, string>>;
	};
	const esbuildVersion = p4.dependencies.esbuild!;
	const lock = JSON.parse(await readFile(join(REPOSITORY, "package-lock.json"), "utf8")) as {
		readonly packages: Readonly<Record<string, Locked>>;
	};
	const build = git(["log", "-1", "--format=%cd", "--date=format-local:%Y%m%d%H%M"]);
	// A build of uncommitted changes says so, as the Mac app's build.json does: release:p4:local builds the working tree.
	const changed = (): boolean => git(["status", "--porcelain", "--untracked-files=normal"]) !== "";
	const head = git(["rev-parse", "HEAD"]);
	const changedBefore = changed();
	const out = await prepareChannel(values.out, values.force);
	const files = join(out, "files");
	const work = await mkdtemp(join(tmpdir(), "p4-pieces-"));
	try {
		const packages = await esbuildPackages(esbuildVersion, lock.packages, work);
		const tools = await linuxTools(work);
		const nodePieces: Record<string, Piece> = {};
		for (const [at, folder] of packages) {
			nodePieces[at] = await nodePiece(node, at, { version: esbuildVersion, folder }, tools, work, files);
		}
		const piEnv = await piEnvPieces(daemons, piEnvVersion, files);
		const built = await piRoamPiece(
			build,
			{ pins: node, platform },
			{ version: esbuildVersion, packages },
			work,
			files,
		);
		// Asked again after the build: one that changed the checkout did not build the commit either.
		const sha = `${head}${changedBefore || changed() ? "-dirty" : ""}`;
		const manifest: Manifest = {
			build,
			sha,
			node: node.version,
			piEnv: piEnvVersion,
			pieces: { "pi-roam": built, node: nodePieces, piEnv },
		};
		await writeFile(join(out, "manifest.json"), manifestText(manifest));
		const sizes = [built, ...Object.values(nodePieces), ...Object.values(piEnv)];
		for (const piece of sizes) console.log(`${piece.file}  ${(piece.size / 1024 / 1024).toFixed(1)} MiB`);
		console.log(`\nPieces of ${build} (${sha}): ${out}`);
	} finally {
		await rm(work, { recursive: true, force: true });
	}
}
