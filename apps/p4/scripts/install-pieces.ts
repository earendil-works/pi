// The pieces of the command-line install (docs/install.md "The pieces", "The manifest") for this checkout, written into
// a folder laid out as a dl channel: `manifest.json` and `files/<file>`. The Node pieces come from nodejs.org's official
// archives checked against apps/p4-mac/scripts/pins/pins.env, each with esbuild's binary of p4's version from npm,
// checked against the repository's package-lock.json; the pi-env pieces from the pinned pi-env release, checked against
// apps/p4-mac/scripts/pins/pi-env-daemons.txt; the p4 piece from `release:p4:local`'s install, built by the pinned
// Node, with what is not the same on every platform taken out and replaced by relative links into the build's folder
// (`pi-env`, `node`), which the installer makes. Downloads are cached in the system's temporary folder and checked
// again at every use; every download and command has a time limit. Run from the repository root (this machine must be
// one of the Node pieces' platforms, and packages/env/bin must hold every daemon, as release:p4:local requires):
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

/** The platforms with a Node piece: those nodejs.org has an official build of that "both" serves. */
export const NODE_PLATFORMS = ["darwin-arm64", "darwin-x64", "linux-x64", "linux-arm64"] as const;

/** A platform with a Node piece. */
export type NodePlatform = (typeof NODE_PLATFORMS)[number];

/**
 * The platforms pins.env pins Node for: those with a Node piece, and Windows, whose `.zip` piece comes later
 * (docs/install.md "Platforms"). Pinned now so the Windows hashes move with the version.
 */
export const PINNED_PLATFORMS = [...NODE_PLATFORMS, "windows-x64", "windows-arm64"] as const;

/** A platform pins.env pins Node for. */
export type PinnedPlatform = (typeof PINNED_PLATFORMS)[number];

/** A piece as the manifest names it. */
export type Piece = { readonly file: string; readonly sha256: string; readonly size: number };

/** What the manifest says, but its format. */
export type Manifest = {
	readonly build: string;
	readonly sha: string;
	readonly node: string;
	readonly piEnv: string;
	readonly pieces: {
		readonly p4: Piece;
		readonly node: Readonly<Record<string, Piece>>;
		readonly piEnv: Readonly<Record<string, Piece>>;
	};
};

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
		'\t"format": 1,',
		`\t"build": ${JSON.stringify(manifest.build)},`,
		`\t"sha": ${JSON.stringify(manifest.sha)},`,
		`\t"node": ${JSON.stringify(manifest.node)},`,
		`\t"piEnv": ${JSON.stringify(manifest.piEnv)},`,
		'\t"pieces": {',
		`\t\t"p4": ${piece(manifest.pieces.p4)},`,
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
		PINNED_PLATFORMS.map((platform) => [
			platform,
			{
				archive: value(`NODE_ARCHIVE_SHA256${suffix(platform)}`),
				binary: value(`NODE_BINARY_SHA256${suffix(platform)}`),
			},
		]),
	) as Record<PinnedPlatform, { readonly archive: string; readonly binary: string }>;
	return { version: value("NODE_VERSION"), hashes };
}

/** pi-env-daemons.txt: the pinned release's version and the listing of its `bin/` (pi-env-daemons.sh's lines). */
export type DaemonPins = { readonly version: string; readonly listing: readonly string[] };

/** The pins of pi-env-daemons.txt: its `version` line and the listing below it, comments left out. */
export function daemonPins(text: string): DaemonPins {
	const lines = text.split("\n").filter((line) => line !== "" && !line.startsWith("#"));
	const version = lines.find((line) => line.startsWith("version "))?.slice("version ".length);
	if (version === undefined) throw new Error("install-pieces: pi-env-daemons.txt has no version line");
	return { version, listing: lines.filter((line) => !line.startsWith("version ")) };
}

/** Every system's daemon of a pinned listing: the system as pi-env names it and the daemon's path in `bin/`. */
export function pinnedDaemons(listing: readonly string[]): { readonly system: string; readonly path: string }[] {
	return listing.flatMap((line) => {
		const match = /^[0-9a-f]{64} 755 bin\/pi-env-([a-z]+-[a-z0-9]+)\/(pi-env(?:\.exe)?)$/.exec(line);
		return match === null ? [] : [{ system: match[1]!, path: `pi-env-${match[1]}/${match[2]}` }];
	});
}

/** The entries of the p4 piece: `bin/p4` (the launcher) and `node_modules/`, as docs/install.md lays it out. */
export async function p4Entries(nodeModules: string, launcher: string, esbuild: EsbuildPackages): Promise<TarEntry[]> {
	const entries: TarEntry[] = [
		{ kind: "folder", path: "bin" },
		{ kind: "file", path: "bin/p4", source: launcher, executable: true },
		{ kind: "folder", path: "node_modules" },
	];
	await walk(nodeModules, "node_modules", entries);
	// Dangling until the installer makes the build's `pi-env` link: p4 finds the daemons in pi-env's `bin/`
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
			throw new Error(`install-pieces: ${source} is a link; the p4 piece holds none of npm's`);
		if (found.isDirectory()) {
			entries.push({ kind: "folder", path: at });
			await walk(source, at, entries);
		} else if (found.isFile()) {
			entries.push({ kind: "file", path: at, source, executable: (found.mode & 0o100) !== 0 });
		} else throw new Error(`install-pieces: ${source} is neither a file nor a folder`);
	}
}

/** What the p4 piece leaves out of the install's `node_modules`, besides every `.bin`. */
const LEFT_OUT = new Set([
	"node_modules/.package-lock.json",
	"node_modules/@earendil-works/pi-env/bin",
	"node_modules/@esbuild",
]);

/**
 * The check of each file of the p4 piece: refuses a native file (a `.node` addon, Mach-O, ELF or PE: one platform's)
 * and a file naming one of `folders` (the release's folder: the install's lock names its temporary tarballs).
 */
export function p4FileCheck(folders: readonly string[]): (entry: TarEntry, bytes: Buffer) => void {
	const named = folders.map((folder) => Buffer.from(folder));
	return (entry, bytes) => {
		if (nativeFile(entry.path, bytes)) {
			throw new Error(`install-pieces: ${entry.path} is a native file; the p4 piece is the same on every platform`);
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
async function cached(url: string, name: string, valid: (bytes: Buffer) => boolean): Promise<string> {
	const file = join(CACHE, name);
	const kept = await readFile(file).catch(() => undefined);
	if (kept !== undefined && valid(kept)) return file;
	await mkdir(CACHE, { recursive: true });
	console.log(`Downloading ${url}`);
	const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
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

/** Node piece of `platform`: `bin/node` and `LICENSE` of the official build, and esbuild's binary as `bin/esbuild`. */
async function nodePiece(
	pins: NodePins,
	platform: NodePlatform,
	esbuild: { readonly version: string; readonly folder: string },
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
	const file = `node-${pins.version}-esbuild-${esbuild.version}-${platform}.tar.gz`;
	const written = await writeTarGz(join(files, file), [
		{ kind: "file", path: "LICENSE", source: join(folder, top, "LICENSE"), executable: false },
		{ kind: "folder", path: "bin" },
		{ kind: "file", path: "bin/esbuild", source: join(esbuild.folder, "bin", "esbuild"), executable: true },
		{ kind: "file", path: "bin/node", source: node, executable: true },
	]);
	return { file, ...written };
}

/** The pi-env pieces, one per system the pinned release ships a daemon for, checked against the pins. */
async function piEnvPieces(pins: DaemonPins, work: string, files: string): Promise<Record<string, Piece>> {
	const url = `https://registry.npmjs.org/@earendil-works/pi-env/${pins.version}`;
	const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
	if (!response.ok) throw new Error(`install-pieces: ${url}: ${response.status}`);
	// The registry's answer: a trust boundary, checked for what is used.
	const dist = ((await response.json()) as { dist?: { tarball?: unknown; integrity?: unknown } }).dist;
	if (typeof dist?.tarball !== "string" || typeof dist.integrity !== "string") {
		throw new Error(`install-pieces: ${url} names no tarball with an integrity`);
	}
	const integrity = dist.integrity;
	const tgz = await cached(dist.tarball, `pi-env-${pins.version}.tgz`, (bytes) => hasIntegrity(bytes, integrity));
	const folder = join(work, "pi-env");
	await unpack(tgz, folder);
	const listing = await binListing(join(folder, "package"));
	if (listing.join("\n") !== pins.listing.join("\n")) {
		throw new Error(`install-pieces: pi-env ${pins.version}'s bin/ is not what pi-env-daemons.txt pins`);
	}
	const pieces: Record<string, Piece> = {};
	for (const { system, path } of pinnedDaemons(pins.listing)) {
		const file = `pi-env-${pins.version}-${system}.tar.gz`;
		const written = await writeTarGz(join(files, file), [
			{ kind: "folder", path: `pi-env-${system}` },
			{ kind: "file", path, source: join(folder, "package", "bin", path), executable: true },
		]);
		pieces[system] = { file, ...written };
	}
	return pieces;
}

/**
 * A package's `bin/` listed as apps/p4-mac/scripts/pi-env-daemons.sh lists it: `<sha256> <mode> <path>` per file and
 * `folder <mode> <path>/` per folder, in byte order of the path.
 */
async function binListing(packageFolder: string): Promise<string[]> {
	const lines: { readonly path: string; readonly line: string }[] = [];
	const visit = async (path: string): Promise<void> => {
		const found = await lstat(join(packageFolder, path));
		const mode = (found.mode & 0o7777).toString(8);
		if (found.isDirectory()) {
			lines.push({ path: `${path}/`, line: `folder ${mode} ${path}/` });
			for (const name of await readdir(join(packageFolder, path))) await visit(`${path}/${name}`);
		} else {
			const hash = found.isFile() ? sha256(await readFile(join(packageFolder, path))) : "not-a-file";
			lines.push({ path, line: `${hash} ${mode} ${path}` });
		}
	};
	await visit("bin");
	return lines.sort((a, b) => byBytes(a.path, b.path)).map(({ line }) => line);
}

/** The p4 piece of `build`: `release:p4:local`'s install built by `host`'s pinned Node, made the same for every platform. */
async function p4Piece(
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
	const entries = await p4Entries(nodeModules, join(P4, "scripts", "p4-launcher.sh"), esbuild.packages);
	const file = `p4-${build}.tar.gz`;
	const written = await writeTarGz(join(files, file), entries, p4FileCheck([release, await realpath(release)]));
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
	// The modes the pins and the pieces give, whatever the caller's umask: tar makes a folder an archive does not list
	// (the pi-env package's bin/) with this process's umask, and pi-env-daemons.txt pins `folder 755 bin/`.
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
	const daemons = daemonPins(await readFile(join(pins, "pi-env-daemons.txt"), "utf8"));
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
		const nodePieces: Record<string, Piece> = {};
		for (const [at, folder] of packages) {
			nodePieces[at] = await nodePiece(node, at, { version: esbuildVersion, folder }, work, files);
		}
		const piEnv = await piEnvPieces(daemons, work, files);
		const p4Built = await p4Piece(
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
			piEnv: daemons.version,
			pieces: { p4: p4Built, node: nodePieces, piEnv },
		};
		await writeFile(join(out, "manifest.json"), manifestText(manifest));
		const sizes = [p4Built, ...Object.values(nodePieces), ...Object.values(piEnv)];
		for (const piece of sizes) console.log(`${piece.file}  ${(piece.size / 1024 / 1024).toFixed(1)} MiB`);
		console.log(`\nPieces of ${build} (${sha}): ${out}`);
	} finally {
		await rm(work, { recursive: true, force: true });
	}
}
