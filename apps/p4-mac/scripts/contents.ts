// The contents report of a packaged Pi.app and its diff against an earlier one (ERNDL-1089): what a release holds, file
// by file, checked against the release's rules, and what changed since the nightly before it.
//
//   node scripts/contents.ts report <Pi.app> <out> [--dmg <Pi.dmg>] [--zip <Pi.zip>] [--budget <file>] [--lock <file>]
//   node scripts/contents.ts diff <previous out> <out>
//
// `report` writes into <out>, which must not exist:
//   files.tsv      every file and link: path, kind, component, package, size, mode, sha256 (a link: its target)
//   packages.tsv   every package in the payload's node_modules: its folder there, name, version, whether the checkout's
//                  package-lock.json holds that version ("workspace" for @earendil-works, built from the checkout),
//                  files, bytes
//   native.tsv     every native file (Mach-O, ELF, PE) and architecture: its code's sha256 outside any code signature,
//                  and for Mach-O its signature (identifier, team, authority, flags, entitlements with their values,
//                  timestamp)
//   report.json    the build (runtime/build.json's commit, commit time and Node, each checked for its shape), the app's
//                  team, the totals, each component's bytes and files, the failures and notices
//   summary.md     all of it for people
// It fails (exit 1, after writing everything) when a rule fails:
//   - native code that no list pins (the app's executable, scripts/payload-code.txt, the files of
//     scripts/pi-env-daemons.txt and scripts/sparkle-files.txt), or native code it cannot parse. sign-app.sh refuses
//     unlisted Mach-O files in the payload already; ELF and PE files anywhere, and Mach-O files outside the payload and
//     Sparkle, only this sees;
//   - a file named like a credential store (.env but its .example/.sample/.template, .npmrc, .netrc, .pypirc, id_rsa
//     and kin, .p12, .pfx, .p8, keychains, provisioning profiles), or any file or link target holding text shaped like
//     a private key (PEM, also with its line breaks escaped as in JSON, or PGP) or a token (AWS, GitHub, Anthropic
//     keys and OAuth tokens, OpenAI, Slack, npm, Stripe, Google). A certificate is no key: .pem and .key files are
//     judged by what they hold. A match whose last 20 characters are mostly one character is a placeholder. Only the
//     file and the kind of secret are said, never the match, and nothing a file holds reaches the report but its
//     hash: build.json's fields and package versions are kept only when they have their expected shape;
//   - a component over its budget (scripts/payload-budget.txt, which must name every component and the total).
// It notes the third-party packages at versions the lock does not hold: release:p4:local installs p4's tarball without
// a lock, so npm resolves them on the day of the build. The diff warns on those new since the report before.
//
// `diff` writes <out>/diff.md, comparing two reports, and warns (exit 0) on what a person should look at, most important
// first: the app's team changing; native code added, removed, with another signature (identifier, team, authority,
// flags, entitlements), or with new code in a third-party package at the same version; wasm added or removed, or
// changed in a third-party package at the same version; packages added, removed, at another major version, or newly
// off the lock (one warning each, listing them); a component changed by more than 1 MB and 10 %, or by more than 500
// files; the file count by more than 5 %. It refuses a report folder whose files do not have the shape it writes.
//
// The code hash is equal for two signatures of one build, whoever signed (Node's own signature and the team's match);
// a file signed where the other was not differs, since signing adds a load command.
//
// Failures, notices and warnings print as GitHub's workflow commands (`::error::`, `::notice::`, `::warning::`); an
// error that stops a command prints as one too.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, readlink, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** What a file is: native code and wasm by their bytes, the rest by name. */
type Kind =
	| "mach-o"
	| "elf"
	| "pe"
	| "wasm"
	| "link"
	| "js"
	| "map"
	| "d.ts"
	| "ts"
	| "json"
	| "doc"
	| "css"
	| "font"
	| "image"
	| "other";

/** The parts of the app that budgets and diffs count apart. */
const COMPONENTS = ["app", "sparkle", "runtime", "node", "daemons", "p4", "earendil", "third-party"] as const;

type Component = (typeof COMPONENTS)[number];

/** A file or a link of the app. */
type Entry = {
	readonly path: string;
	readonly kind: Kind;
	readonly component: Component;
	/** Its package's folder in the payload's node_modules, or "-". */
	readonly package: string;
	readonly size: number;
	readonly mode: string;
	/** Its sha256, or a link's target. */
	readonly sha256: string;
};

/** Whether the lock holds a package's version; workspace packages come from the checkout, not the registry. */
type Locked = "yes" | "no" | "workspace";

/** A package of the payload's node_modules. */
type Package = {
	readonly folder: string;
	readonly name: string;
	readonly version: string;
	readonly locked: Locked;
	readonly files: number;
	readonly bytes: number;
};

/** One architecture of a native file. */
type Native = {
	readonly path: string;
	readonly format: "mach-o" | "elf" | "pe";
	readonly arch: string;
	/** The sha256 of its code outside any code signature: equal across signatures of the same build. */
	readonly code: string;
	readonly identifier: string;
	readonly team: string;
	readonly authority: string;
	readonly flags: string;
	/** Its entitlements with their values, `key=<JSON value>` in key order, comma-separated; "-" for none. */
	readonly entitlements: string;
	readonly timestamp: string;
};

type Totals = { readonly bytes: number; readonly files: number };

/** What the report keeps of runtime/build.json: each field only in its expected shape, else "-". */
type Build = { readonly commit: string; readonly committedAt: string; readonly node: string };

/** report.json: the small, structured part of a report. */
type Report = {
	readonly format: typeof FORMAT;
	readonly build: Build;
	/** The app's own Team ID, "not set" (ad hoc) or "-" (unsigned). */
	readonly team: string;
	readonly dmgBytes: number | null;
	readonly zipBytes: number | null;
	readonly total: Totals;
	readonly components: Readonly<Record<Component, Totals>>;
	readonly failures: readonly string[];
	readonly notices: readonly string[];
};

/** The version of the report's files: a diff refuses another, so an old nightly's report is never misread. */
const FORMAT = 1;

const FILE_COLUMNS = ["path", "kind", "component", "package", "size", "mode", "sha256"] as const;

const PACKAGE_COLUMNS = ["folder", "name", "version", "locked", "files", "bytes"] as const;

const NATIVE_COLUMNS = [
	"path",
	"format",
	"arch",
	"code",
	"identifier",
	"team",
	"authority",
	"flags",
	"entitlements",
	"timestamp",
] as const;

const SCRIPTS = dirname(fileURLToPath(import.meta.url));

const RUNTIME = "Contents/Resources/runtime/";

const NODE_MODULES = `${RUNTIME}p4/node_modules/`;

const PI_ENV = `${NODE_MODULES}@earendil-works/pi-env/`;

const SPARKLE = "Contents/Frameworks/Sparkle.framework/";

/** What `report` reads besides the app: the DMG and zip it shipped in, the budgets and the checkout's lock. */
type ReportOptions = { readonly dmg?: string; readonly zip?: string; readonly budget: string; readonly lock: string };

/** Writes the report of the app at `app` into `out` and answers the exit code: 1 when a rule failed. */
async function report(app: string, out: string, options: ReportOptions): Promise<number> {
	if (existsSync(out)) throw new Error(`${out} exists`);
	const budgets = await budgetsOf(options.budget);
	const locked = await lockedVersions(options.lock);
	const pinned = await pinnedNatives();
	const failures: string[] = [];
	const entries: Entry[] = [];
	const natives: Native[] = [];
	for (const path of await walk(app)) {
		if (/[\t\n\r]/.test(path)) {
			failures.push(`a path holds a tab or a line break: ${JSON.stringify(path)}`);
			continue;
		}
		const full = join(app, path);
		const info = await lstat(full);
		const component = componentOf(path);
		const mode = (info.mode & 0o7777).toString(8);
		if (info.isSymbolicLink()) {
			entries.push({
				path,
				kind: "link",
				component,
				package: "-",
				size: 0,
				mode,
				sha256: linkTarget(path, await readlink(full), failures),
			});
			continue;
		}
		if (!info.isFile()) throw new Error(`${path} is neither a file, a folder nor a link`);
		const bytes = await readFile(full);
		const kind = kindOf(path, bytes);
		entries.push({
			path,
			kind,
			component,
			package: packageOf(path),
			size: bytes.length,
			mode,
			sha256: sha256(bytes),
		});
		if (kind === "mach-o" || kind === "elf" || kind === "pe") {
			natives.push(...nativeOf(path, full, kind, bytes, failures));
			if (!pinned.has(path)) failures.push(`${path} is native code (${kind}) that no list pins`);
		}
		const secret = secretIn(bytes);
		if (secret !== undefined) failures.push(`${path} holds text shaped like ${secret}`);
		if (credentialName(basename(path))) failures.push(`${path} is named like a credential store`);
	}
	const total = totalsOf(entries);
	const components = componentTotals(entries);
	failures.push(...overBudget(budgets, components, total));
	const packages = await packagesOf(app, entries, locked);
	const drift = packages.filter(({ locked: state }) => state === "no");
	const notices =
		drift.length === 0
			? []
			: [
					`${drift.length} third-party packages are at versions ${basename(options.lock)} does not hold (summary.md lists them)`,
				];
	const result: Report = {
		format: FORMAT,
		build: await buildOf(app, entries, failures),
		team: natives.find(({ path }) => path === "Contents/MacOS/Pi")?.team ?? "-",
		dmgBytes: options.dmg === undefined ? null : (await stat(options.dmg)).size,
		zipBytes: options.zip === undefined ? null : (await stat(options.zip)).size,
		total,
		components,
		failures,
		notices,
	};
	await mkdir(out, { recursive: true });
	await writeFile(join(out, "files.tsv"), tsv(entries, FILE_COLUMNS));
	await writeFile(join(out, "packages.tsv"), tsv(packages, PACKAGE_COLUMNS));
	await writeFile(join(out, "native.tsv"), tsv(natives, NATIVE_COLUMNS));
	await writeFile(join(out, "report.json"), `${JSON.stringify(result, null, "\t")}\n`);
	await writeFile(join(out, "summary.md"), summary(result, entries, packages, natives, drift));
	for (const failure of failures) console.log(`::error title=Pi.app's contents::${failure}`);
	for (const notice of notices) console.log(`::notice title=Pi.app's contents::${notice}`);
	console.log(`contents: ${total.files} files, ${mb(total.bytes)}; ${failures.length} failures`);
	return failures.length > 0 ? 1 : 0;
}

/** Every file and link under `root`, relative to it, never through a link, in byte order. */
async function walk(root: string): Promise<string[]> {
	const found: string[] = [];
	const visit = async (folder: string): Promise<void> => {
		for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
			const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
			if (entry.isDirectory()) await visit(path);
			else found.push(path);
		}
	};
	await visit("");
	return found.sort(byBytes);
}

function byBytes(a: string, b: string): number {
	return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

/** A link's target as files.tsv keeps it: "-" when it holds a tab, a line break or a secret, which fail the report. */
function linkTarget(path: string, target: string, failures: string[]): string {
	if (/[\t\n\r]/.test(target)) {
		failures.push(`${path} is a link whose target holds a tab or a line break`);
		return "-";
	}
	const secret = secretIn(Buffer.from(target));
	if (secret === undefined) return target;
	failures.push(`${path} is a link whose target is shaped like ${secret}`);
	return "-";
}

/** The paths in the app of the native code the release's lists pin. */
async function pinnedNatives(): Promise<Set<string>> {
	const pinned = new Set(["Contents/MacOS/Pi"]);
	for (const line of await listLines("payload-code.txt")) pinned.add(RUNTIME + line.split("\t")[0]);
	// `<sha256> <mode> <path>` for files; `folder …`, `link …` and `version …` lines name none.
	for (const [list, prefix] of [
		["pi-env-daemons.txt", PI_ENV],
		["sparkle-files.txt", "Contents/Frameworks/"],
	] as const) {
		for (const line of await listLines(list)) {
			const match = /^[0-9a-f]{64} \d+ (.+)$/.exec(line);
			if (match !== null) pinned.add(prefix + match[1]);
		}
	}
	return pinned;
}

/** A list of scripts/ without its comments and blank lines. */
async function listLines(name: string): Promise<string[]> {
	const text = await readFile(join(SCRIPTS, name), "utf8");
	return text.split("\n").filter((line) => line !== "" && !line.startsWith("#"));
}

function componentOf(path: string): Component {
	if (path.startsWith(SPARKLE)) return "sparkle";
	if (!path.startsWith(RUNTIME)) return "app";
	if (path.startsWith(`${RUNTIME}node/`)) return "node";
	if (path.startsWith(`${PI_ENV}bin/`)) return "daemons";
	if (!path.startsWith(NODE_MODULES)) return "runtime";
	const name = packageName(packageOf(path));
	if (name === "@earendil-works/p4") return "p4";
	return name.startsWith("@earendil-works/") ? "earendil" : "third-party";
}

/**
 * The folder of the package holding `path`, from the payload's node_modules (nested packages included), or "-": a file
 * directly in node_modules or in a scope's folder belongs to none.
 */
function packageOf(path: string): string {
	if (!path.startsWith(NODE_MODULES)) return "-";
	const parts = path.slice(NODE_MODULES.length).split("/");
	let end = 0;
	for (let at = 0; ; ) {
		const next = parts[at]!.startsWith("@") ? at + 2 : at + 1;
		// A package folder holds the file: its folder ends before the file's name.
		if (next > parts.length - 1) break;
		end = next;
		if (parts[end] !== "node_modules") break;
		at = end + 1;
	}
	return end === 0 ? "-" : parts.slice(0, end).join("/");
}

/** A package folder's name: its last one or two parts. */
function packageName(folder: string): string {
	const parts = folder.split("/");
	const last = parts.at(-1)!;
	return parts.length > 1 && parts.at(-2)!.startsWith("@") ? `${parts.at(-2)}/${last}` : last;
}

/** The first word of a thin Mach-O file, read big-endian: 32- and 64-bit, either byte order. */
const THIN_MAGICS = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe]);

/** A universal file's first word: 32- and 64-bit headers. */
const FAT_MAGIC = 0xcafebabe;

const FAT_MAGIC_64 = 0xcafebabf;

const ELF_MAGIC = 0x7f454c46;

const WASM_MAGIC = 0x0061736d;

function kindOf(path: string, bytes: Buffer): Kind {
	const magic = bytes.length >= 4 ? bytes.readUInt32BE(0) : 0;
	if (THIN_MAGICS.has(magic)) return "mach-o";
	// Java's class files share the universal magic; their next word is a version (45 or more), a universal file's its
	// slice count.
	if ((magic === FAT_MAGIC || magic === FAT_MAGIC_64) && bytes.length >= 8 && bytes.readUInt32BE(4) <= 20) {
		return "mach-o";
	}
	if (magic === ELF_MAGIC) return "elf";
	if (peMachine(bytes) !== undefined) return "pe";
	if (magic === WASM_MAGIC) return "wasm";
	const name = basename(path).toLowerCase();
	if (/\.(?:js|mjs|cjs|jsx)$/.test(name)) return "js";
	if (name.endsWith(".map")) return "map";
	if (/\.d\.[mc]?ts$/.test(name)) return "d.ts";
	if (/\.(?:ts|tsx|mts|cts)$/.test(name)) return "ts";
	if (name.endsWith(".json")) return "json";
	if (/\.(?:md|markdown|txt|html)$/.test(name) || /^(?:readme|changelog|history|license|licence|notice)/.test(name)) {
		return "doc";
	}
	if (/\.(?:css|scss)$/.test(name)) return "css";
	if (/\.(?:woff2?|ttf|otf)$/.test(name)) return "font";
	if (/\.(?:png|jpe?g|gif|svg|icns|webp|car)$/.test(name)) return "image";
	return "other";
}

/** A PE file's machine, or undefined for another file. */
function peMachine(bytes: Buffer): number | undefined {
	if (bytes.length < 0x40 || bytes.toString("latin1", 0, 2) !== "MZ") return undefined;
	const header = bytes.readUInt32LE(0x3c);
	if (header + 6 > bytes.length || bytes.readUInt32BE(header) !== 0x50450000) return undefined;
	return bytes.readUInt16LE(header + 4);
}

/**
 * The rows of a native file, one per architecture, with its Mach-O signature as codesign shows it. A file it cannot
 * parse gets one row, its whole sha256 as its code, and a failure.
 */
function nativeOf(path: string, full: string, format: Native["format"], bytes: Buffer, failures: string[]): Native[] {
	const unsigned = { identifier: "-", team: "-", authority: "-", flags: "-", entitlements: "-", timestamp: "-" };
	const malformed = (why: string): Native[] => {
		failures.push(`${path} is native code (${format}) that cannot be parsed: ${why}`);
		return [{ path, format, arch: "?", code: sha256(bytes), ...unsigned }];
	};
	if (format === "elf") {
		// e_ident[EI_DATA] says the byte order of e_machine, at 18.
		if (bytes.length < 20 || (bytes[5] !== 1 && bytes[5] !== 2)) return malformed("a short or unknown ELF header");
		const machine = bytes[5] === 1 ? bytes.readUInt16LE(18) : bytes.readUInt16BE(18);
		const arch = machine === 62 ? "x86_64" : machine === 183 ? "arm64" : `machine-${machine}`;
		return [{ path, format, arch, code: sha256(bytes), ...unsigned }];
	}
	if (format === "pe") {
		const machine = peMachine(bytes)!;
		const arch = machine === 0x8664 ? "x86_64" : machine === 0xaa64 ? "arm64" : `machine-${machine.toString(16)}`;
		return [{ path, format, arch, code: sha256(bytes), ...unsigned }];
	}
	const slices = machOSlices(bytes);
	if (typeof slices === "string") return malformed(slices);
	// lipo names the slices in their order, also subtypes this script has no name for (arm64e.x1), and codesign takes
	// its names; it refuses a file whose slices it cannot read.
	const named = spawnSync("lipo", ["-archs", full], { encoding: "utf8" });
	const archs = named.status === 0 ? named.stdout.trim().split(/\s+/) : [];
	if (archs.length !== slices.length)
		return malformed(`lipo names ${archs.length} slices, the header ${slices.length}`);
	return slices.map((slice, index) => ({
		path,
		format,
		arch: archs[index]!,
		code: codeOutsideSignature(slice),
		...signatureOf(full, archs[index]!),
	}));
}

/** A Mach-O file's slices, each within the file and not empty, or why it has none. */
function machOSlices(bytes: Buffer): Buffer[] | string {
	const magic = bytes.readUInt32BE(0);
	if (THIN_MAGICS.has(magic)) return bytes.length < 28 ? "a short header" : [bytes];
	const wide = magic === FAT_MAGIC_64;
	const size = wide ? 32 : 20;
	const count = bytes.readUInt32BE(4);
	if (count === 0 || bytes.length < 8 + count * size) return "a short universal header";
	const slices: Buffer[] = [];
	for (let index = 0, at = 8; index < count; index++, at += size) {
		const offset = wide ? Number(bytes.readBigUInt64BE(at + 8)) : bytes.readUInt32BE(at + 8);
		const length = wide ? Number(bytes.readBigUInt64BE(at + 16)) : bytes.readUInt32BE(at + 12);
		if (length === 0 || offset + length > bytes.length) return `slice ${index + 1} lies outside the file`;
		slices.push(bytes.subarray(offset, offset + length));
	}
	return slices;
}

const LC_SEGMENT = 0x1;

const LC_SEGMENT_64 = 0x19;

const LC_CODE_SIGNATURE = 0x1d;

/**
 * The sha256 of a little-endian Mach-O slice's bytes before its code signature, with the three fields a signature
 * changes zeroed (the signature's size, __LINKEDIT's vmsize and filesize): equal for two signatures of the same build,
 * so a diff tells new code from a new signature. Any other slice, or one whose load commands do not fit, is hashed
 * whole.
 */
function codeOutsideSignature(slice: Buffer): string {
	const magic = slice.readUInt32LE(0);
	if (magic !== 0xfeedfacf && magic !== 0xfeedface) return sha256(slice);
	const wide = magic === 0xfeedfacf;
	const start = wide ? 32 : 28;
	if (slice.length < start || start + slice.readUInt32LE(20) > slice.length) return sha256(slice);
	const header = Buffer.from(slice.subarray(0, start + slice.readUInt32LE(20)));
	let end = slice.length;
	for (let index = 0, at = start; index < slice.readUInt32LE(16) && at + 8 <= header.length; index++) {
		const command = header.readUInt32LE(at);
		const size = header.readUInt32LE(at + 4);
		if (size < 8 || at + size > header.length) return sha256(slice);
		const linkedit = size >= 56 && header.toString("latin1", at + 8, at + 24).replace(/\0+$/, "") === "__LINKEDIT";
		if (command === LC_CODE_SIGNATURE && size >= 16) {
			end = header.readUInt32LE(at + 8);
			header.writeUInt32LE(0, at + 12);
		} else if (command === LC_SEGMENT_64 && linkedit && size >= 72) {
			header.writeBigUInt64LE(0n, at + 32);
			header.writeBigUInt64LE(0n, at + 48);
		} else if (command === LC_SEGMENT && linkedit) {
			header.writeUInt32LE(0, at + 28);
			header.writeUInt32LE(0, at + 36);
		}
		at += size;
	}
	if (end < header.length || end > slice.length) return sha256(slice);
	return createHash("sha256").update(header).update(slice.subarray(header.length, end)).digest("hex");
}

/** One architecture's signature as codesign shows it; "-" for what it lacks. */
function signatureOf(full: string, arch: string): Omit<Native, "path" | "format" | "arch" | "code"> {
	const shown = spawnSync("codesign", ["-dvv", "--arch", arch, full], { encoding: "utf8" });
	const details = `${shown.stdout}${shown.stderr}`;
	const field = (name: string): string => cell(new RegExp(`^${name}=(.*)$`, "m").exec(details)?.[1] ?? "-");
	if (shown.status !== 0) {
		return { identifier: "unsigned", team: "-", authority: "-", flags: "-", entitlements: "-", timestamp: "-" };
	}
	return {
		identifier: field("Identifier"),
		team: field("TeamIdentifier"),
		authority: field("Authority"),
		flags: cell(/^CodeDirectory .*flags=[^(]*\(([^)]*)\)/m.exec(details)?.[1] ?? "-"),
		entitlements: entitlementsOf(full, arch),
		timestamp: field("Timestamp"),
	};
}

/** A signed slice's entitlements with their values, in key order; "-" for none, "unreadable" when codesign fails. */
function entitlementsOf(full: string, arch: string): string {
	const shown = spawnSync("codesign", ["-d", "--entitlements", "-", "--xml", "--arch", arch, full], {
		encoding: "utf8",
	});
	if (shown.status !== 0) return "unreadable";
	if (shown.stdout.trim() === "") return "-";
	const json = spawnSync("plutil", ["-convert", "json", "-o", "-", "-"], { input: shown.stdout, encoding: "utf8" });
	let values: Record<string, unknown>;
	try {
		values = JSON.parse(json.stdout) as Record<string, unknown>;
	} catch {
		return "unreadable";
	}
	if (json.status !== 0) return "unreadable";
	const keys = Object.keys(values).sort();
	return keys.length === 0 ? "-" : cell(keys.map((key) => `${key}=${JSON.stringify(values[key])}`).join(","));
}

/** A value for a TSV cell: its tabs and line breaks replaced, so it stays one cell of one line. */
function cell(value: string): string {
	return value.replace(/[\t\r\n]/g, " ");
}

/** Whether a file of this name is a credential store; example and template .env files are not. */
function credentialName(name: string): boolean {
	const lower = name.toLowerCase();
	if (/^\.env(?:\..+)?$/.test(lower)) return !/\.(?:example|sample|template)$/.test(lower);
	return /^(?:\.npmrc|\.netrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)|.+\.(?:p12|pfx|p8|keychain|keychain-db|mobileprovision))$/.test(
		lower,
	);
}

/** A line break in a file, or written as an escape in JSON or JS. */
const BREAK = String.raw`(?:\r?\n|\\(?:r\\)?n)`;

/** Text shaped like a key or a token, by what it would be. */
const SECRETS: readonly { readonly name: string; readonly pattern: RegExp }[] = [
	{
		name: "a private key",
		// PEM's own header lines (Proc-Type: …) and PGP's blank line may come before the key's base64.
		pattern: new RegExp(
			String.raw`-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----(?:${BREAK}(?:[A-Za-z-]+: [^\r\n\\]*)?){1,6}[A-Za-z0-9+/=]{40}`,
			"g",
		),
	},
	// AWS's documentation uses AKIAIOSFODNN7EXAMPLE, which its SDKs ship in their docs.
	{ name: "an AWS access key", pattern: /\b(?:AKIA|ASIA)(?![0-9A-Z]{9}EXAMPLE)[0-9A-Z]{16}\b/g },
	{ name: "a GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{80,})/g },
	{ name: "an Anthropic key or token", pattern: /\bsk-ant-(?:api|admin|oat|ort)\d\d-[A-Za-z0-9_-]{40,}/g },
	{
		name: "an OpenAI key",
		pattern: /\bsk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{40,}|[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20})/g,
	},
	{ name: "a Slack token", pattern: /\bxox[abposr]-\d{6,}-[A-Za-z0-9-]{10,}/g },
	{ name: "an npm token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
	{ name: "a Stripe key", pattern: /\b[rs]k_live_[A-Za-z0-9]{20,}/g },
	{ name: "a Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
];

/** What secret the bytes seem to hold, or undefined. Placeholders (ghp_xxxx…) are none. */
function secretIn(bytes: Buffer): string | undefined {
	const text = bytes.toString("latin1");
	for (const { name, pattern } of SECRETS) {
		for (const [match] of text.matchAll(pattern)) {
			if (new Set(match.slice(-20)).size >= 6) return name;
		}
	}
	return undefined;
}

function totalsOf(entries: readonly Entry[]): Totals {
	return { bytes: entries.reduce((sum, { size }) => sum + size, 0), files: entries.length };
}

function componentTotals(entries: readonly Entry[]): Record<Component, Totals> {
	const totals = Object.fromEntries(COMPONENTS.map((name) => [name, { bytes: 0, files: 0 }])) as Record<
		Component,
		{ bytes: number; files: number }
	>;
	for (const { component, size } of entries) {
		totals[component].bytes += size;
		totals[component].files += 1;
	}
	return totals;
}

/** A budget: at most `bytes` and `files` (scripts/payload-budget.txt). */
type Budget = { readonly name: string; readonly bytes: number; readonly files: number };

/** The budgets of the file at `path`: one for each component and one for the total, none twice. */
async function budgetsOf(path: string): Promise<Budget[]> {
	const budgets: Budget[] = [];
	for (const line of (await readFile(path, "utf8")).split("\n")) {
		if (line === "" || line.startsWith("#")) continue;
		const match = /^(\S+)\s+(\d+(?:\.\d+)?)\s+(\d+)$/.exec(line);
		if (match === null || (match[1] !== "total" && !COMPONENTS.includes(match[1] as Component))) {
			throw new Error(`${path}: not a budget: ${line}`);
		}
		if (budgets.some(({ name }) => name === match[1])) throw new Error(`${path}: ${match[1]} has two budgets`);
		budgets.push({ name: match[1]!, bytes: Number(match[2]) * 1e6, files: Number(match[3]) });
	}
	const missing = [...COMPONENTS, "total"].filter((name) => !budgets.some((budget) => budget.name === name));
	if (missing.length > 0) throw new Error(`${path}: no budget for ${missing.join(", ")}`);
	return budgets;
}

/** The budgets the totals exceed, said. */
function overBudget(budgets: readonly Budget[], components: Record<Component, Totals>, total: Totals): string[] {
	const over: string[] = [];
	for (const budget of budgets) {
		const found = budget.name === "total" ? total : components[budget.name as Component];
		if (found.bytes > budget.bytes || found.files > budget.files) {
			over.push(
				`${budget.name} is ${mb(found.bytes)} in ${found.files} files, over its budget of ${mb(budget.bytes)} in ` +
					`${budget.files} files (scripts/payload-budget.txt: raise it in the change that means the growth)`,
			);
		}
	}
	return over;
}

/** Every version the lock at `path` holds of each package name. */
async function lockedVersions(path: string): Promise<Map<string, Set<string>>> {
	let lock: { packages?: Record<string, { version?: string }> };
	try {
		lock = JSON.parse(await readFile(path, "utf8")) as typeof lock;
	} catch {
		throw new Error(`${path} is not a readable package-lock.json`);
	}
	const locked = new Map<string, Set<string>>();
	for (const [key, { version }] of Object.entries(lock.packages ?? {})) {
		const at = key.lastIndexOf("node_modules/");
		if (at < 0 || version === undefined) continue;
		const name = key.slice(at + "node_modules/".length);
		locked.set(name, (locked.get(name) ?? new Set()).add(version));
	}
	return locked;
}

/** A version as npm writes one; anything else a package.json says is kept as "-". */
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/;

/**
 * The packages of the payload's node_modules, with their versions from their package.json, read only when the walk
 * found it as a file (never through a link), and whether the lock holds them.
 */
async function packagesOf(
	app: string,
	entries: readonly Entry[],
	locked: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<Package[]> {
	const sizes = new Map<string, { files: number; bytes: number }>();
	const files = new Set(entries.filter(({ kind }) => kind !== "link").map(({ path }) => path));
	for (const { package: folder, size } of entries) {
		if (folder === "-") continue;
		const found = sizes.get(folder) ?? { files: 0, bytes: 0 };
		found.files += 1;
		found.bytes += size;
		sizes.set(folder, found);
	}
	const packages: Package[] = [];
	for (const [folder, { files: count, bytes }] of sizes) {
		const manifest = `${NODE_MODULES}${folder}/package.json`;
		const version = files.has(manifest) ? versionIn(await readFile(join(app, manifest), "utf8")) : "-";
		const name = packageName(folder);
		const state: Locked = name.startsWith("@earendil-works/")
			? "workspace"
			: (locked.get(name)?.has(version) ?? false)
				? "yes"
				: "no";
		packages.push({ folder, name, version, locked: state, files: count, bytes });
	}
	return packages.sort((a, b) => byBytes(a.folder, b.folder));
}

/** A package.json's version (a leading byte order mark allowed, as npm allows it), or "-". */
function versionIn(text: string): string {
	try {
		const version: unknown = (JSON.parse(text.replace(/^\uFEFF/, "")) as { version?: unknown }).version;
		return typeof version === "string" && VERSION.test(version) ? version : "-";
	} catch {
		return "-";
	}
}

const NO_BUILD: Build = { commit: "-", committedAt: "-", node: "-" };

/** The fields of build.json the report keeps, each checked for its shape: no other text of the app reaches report.json. */
const BUILD_SHAPES: Readonly<Record<keyof Build, RegExp>> = {
	commit: /^[0-9a-f]{40}(?:-dirty)?$/,
	committedAt: /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/,
	node: /^v\d+\.\d+\.\d+$/,
};

/** runtime/build.json as the report keeps it, read only when the walk found it as a file. */
async function buildOf(app: string, entries: readonly Entry[], failures: string[]): Promise<Build> {
	const path = `${RUNTIME}build.json`;
	if (!entries.some((entry) => entry.path === path && entry.kind !== "link")) return NO_BUILD;
	let raw: Record<string, unknown>;
	try {
		raw = JSON.parse(await readFile(join(app, path), "utf8")) as Record<string, unknown>;
	} catch {
		failures.push(`${path} is not valid JSON`);
		return NO_BUILD;
	}
	return shaped(raw, BUILD_SHAPES);
}

/** The fields of `raw` that have their shape; "-" for the others. */
function shaped(raw: Record<string, unknown>, shapes: Readonly<Record<keyof Build, RegExp>>): Build {
	const field = (name: keyof Build): string => {
		const value = raw[name];
		return typeof value === "string" && shapes[name].test(value) ? value : "-";
	};
	return { commit: field("commit"), committedAt: field("committedAt"), node: field("node") };
}

function sha256(bytes: Buffer): string {
	return createHash("sha256").update(bytes).digest("hex");
}

/** A TSV file of the rows. Every cell is a path checked at the walk or a value made one cell by `cell`. */
function tsv<Row extends Record<string, unknown>>(
	rows: readonly Row[],
	columns: readonly (keyof Row & string)[],
): string {
	const lines = [columns.join("\t"), ...rows.map((row) => columns.map((column) => String(row[column])).join("\t"))];
	return `${lines.join("\n")}\n`;
}

function mb(bytes: number): string {
	return `${(bytes / 1e6).toFixed(2)} MB`;
}

function signedMb(bytes: number): string {
	return `${bytes >= 0 ? "+" : "−"}${mb(Math.abs(bytes))}`;
}

function signed(count: number): string {
	return count >= 0 ? `+${count}` : `−${-count}`;
}

/** summary.md: the report for people. */
function summary(
	result: Report,
	entries: readonly Entry[],
	packages: readonly Package[],
	natives: readonly Native[],
	drift: readonly Package[],
): string {
	const lines = [`## Pi.app ${result.build.commit}`, ""];
	const sizes = [`${result.total.files} files`, `${mb(result.total.bytes)} uncompressed`];
	if (result.dmgBytes !== null) sizes.push(`Pi.dmg ${mb(result.dmgBytes)}`);
	if (result.zipBytes !== null) sizes.push(`Pi.zip ${mb(result.zipBytes)}`);
	lines.push(`${sizes.join(", ")}; signed by team ${result.team}; Node ${result.build.node}.`, "");
	if (result.failures.length > 0) {
		lines.push("**Failed:**", "", ...result.failures.map((failure) => `- ${failure}`), "");
	}
	if (result.notices.length > 0) lines.push(...result.notices.map((notice) => `Note: ${notice}.`), "");
	lines.push("| Component | Size | Files |", "| -- | --: | --: |");
	for (const name of COMPONENTS) {
		const { bytes, files } = result.components[name];
		lines.push(`| ${name} | ${mb(bytes)} | ${files} |`);
	}
	lines.push(`| total | ${mb(result.total.bytes)} | ${result.total.files} |`, "");
	lines.push(
		"Native code:",
		"",
		"| File | Arch | Code | Identifier | Team | Flags | Entitlements |",
		"| -- | -- | -- | -- | -- | -- | -- |",
	);
	for (const native of natives) {
		lines.push(
			`| ${shortPath(native.path)} | ${native.arch} | ${native.code.slice(0, 12)} | ${native.identifier} | ` +
				`${native.team} | ${native.flags} | ${native.entitlements} |`,
		);
	}
	const wasm = entries.filter(({ kind }) => kind === "wasm");
	const listed = wasm.map(({ path, size }) => `${shortPath(path)} (${mb(size)})`).join(", ");
	lines.push("", `WebAssembly: ${listed || "none"}.`, "");
	lines.push("Largest packages:", "", "| Package | Version | Size | Files |", "| -- | -- | --: | --: |");
	for (const { folder, version, bytes, files } of [...packages].sort((a, b) => b.bytes - a.bytes).slice(0, 20)) {
		lines.push(`| ${folder} | ${version} | ${mb(bytes)} | ${files} |`);
	}
	const kinds = new Map<Kind, Totals>();
	for (const { kind, size, package: folder } of entries) {
		if (folder === "-") continue;
		const found = kinds.get(kind) ?? { bytes: 0, files: 0 };
		kinds.set(kind, { bytes: found.bytes + size, files: found.files + 1 });
	}
	lines.push("", "node_modules by kind of file:", "", "| Kind | Size | Files |", "| -- | --: | --: |");
	for (const [kind, { bytes, files }] of [...kinds].sort((a, b) => b[1].bytes - a[1].bytes)) {
		lines.push(`| ${kind} | ${mb(bytes)} | ${files} |`);
	}
	if (drift.length > 0) {
		lines.push("", `<details><summary>${drift.length} packages at versions the lock does not hold</summary>`, "");
		lines.push(...drift.map(({ folder, version }) => `- ${folder} ${version}`), "", "</details>");
	}
	return `${lines.join("\n")}\n`;
}

/** A path of the app with the payload's long prefixes shortened. */
function shortPath(path: string): string {
	return path.replace(NODE_MODULES, "node_modules/").replace(RUNTIME, "runtime/");
}

/** Thresholds of the diff's warnings. */
const GROWTH_BYTES = 1e6;

const GROWTH_SHARE = 0.1;

const GROWTH_FILES = 500;

const FILE_COUNT_SHARE = 0.05;

/** A TSV row by its columns. */
type Row = Readonly<Record<string, string>>;

/** The parts of a report a diff reads. */
type Loaded = {
	readonly report: Report;
	readonly files: ReadonlyMap<string, Row>;
	readonly packages: ReadonlyMap<string, Row>;
	readonly natives: ReadonlyMap<string, Row>;
};

/**
 * A diff's warning: rank 0 for native code, signatures and wasm, 1 for packages, 2 for sizes. They print in rank
 * order: GitHub shows only the first few annotations of a step.
 */
type Warning = { readonly rank: 0 | 1 | 2; readonly text: string };

/** Writes `current`/diff.md, comparing the report in `previous` with the one in `current`, and prints its warnings. */
async function diff(previous: string, current: string): Promise<void> {
	const before = await load(previous);
	const after = await load(current);
	const warnings: Warning[] = [];
	const from = before.report.build.commit;
	const to = after.report.build.commit;
	const repository = process.env.GITHUB_REPOSITORY ?? "earendil-works/pi";
	const table = ["| | Before | Now | Change |", "| -- | --: | --: | --: |"];
	const row = (name: string, was: Totals, now: Totals): string =>
		`| ${name} | ${mb(was.bytes)}, ${was.files} files | ${mb(now.bytes)}, ${now.files} files | ` +
		`${signedMb(now.bytes - was.bytes)}, ${signed(now.files - was.files)} files |`;
	for (const name of COMPONENTS) {
		const was = before.report.components[name];
		const now = after.report.components[name];
		table.push(row(name, was, now));
		const bytes = Math.abs(now.bytes - was.bytes);
		if (
			(bytes > GROWTH_BYTES && bytes > GROWTH_SHARE * was.bytes) ||
			Math.abs(now.files - was.files) > GROWTH_FILES
		) {
			const text = `${name} changed by ${signedMb(now.bytes - was.bytes)} and ${signed(now.files - was.files)} files`;
			warnings.push({ rank: 2, text });
		}
	}
	table.push(row("total", before.report.total, after.report.total));
	for (const [name, was, now] of [
		["Pi.dmg", before.report.dmgBytes, after.report.dmgBytes],
		["Pi.zip", before.report.zipBytes, after.report.zipBytes],
	] as const) {
		if (was !== null && now !== null) table.push(`| ${name} | ${mb(was)} | ${mb(now)} | ${signedMb(now - was)} |`);
	}
	const files = after.report.total.files - before.report.total.files;
	if (Math.abs(files) > FILE_COUNT_SHARE * before.report.total.files) {
		warnings.push({
			rank: 2,
			text: `the file count changed by ${signed(files)} (${before.report.total.files} before)`,
		});
	}
	const sections = [
		...nativeChanges(before, after, warnings),
		"",
		...packageChanges(before, after, warnings),
		"",
		...fileChanges(before, after, warnings),
	];
	const ordered = [...warnings].sort((a, b) => a.rank - b.rank).map(({ text }) => text);
	const text = [
		`## Changes since ${from.slice(0, 9)}`,
		"",
		`[${from.slice(0, 9)}...${to.slice(0, 9)}](https://github.com/${repository}/compare/${from}...${to})`,
		"",
		...(ordered.length > 0
			? ["**Look at:**", "", ...ordered.map((warning) => `- ${warning}`)]
			: ["Nothing to look at."]),
		"",
		...table,
		"",
		...sections,
	];
	await writeFile(join(current, "diff.md"), `${text.join("\n")}\n`);
	for (const warning of ordered) console.log(`::warning title=Pi.app changed since ${from.slice(0, 9)}::${warning}`);
	console.log(`contents: diff against ${from.slice(0, 9)}: ${ordered.length} warnings`);
}

/** A report folder's files, refused unless each has the shape `report` writes: an artifact of another run is input. */
async function load(folder: string): Promise<Loaded> {
	let raw: unknown;
	try {
		raw = JSON.parse(await readFile(join(folder, "report.json"), "utf8"));
	} catch {
		throw new Error(`${folder}/report.json is not a readable report`);
	}
	return {
		report: reportOf(raw, folder),
		files: await rows(join(folder, "files.tsv"), FILE_COLUMNS, ["size"], (row) => row.path!),
		packages: await rows(join(folder, "packages.tsv"), PACKAGE_COLUMNS, ["files", "bytes"], (row) => row.folder!),
		natives: await rows(join(folder, "native.tsv"), NATIVE_COLUMNS, [], (row) => `${row.path}\t${row.arch}`),
	};
}

/** report.json's value checked field by field: the fields a diff reads, with their types and shapes. */
function reportOf(raw: unknown, folder: string): Report {
	const refuse = (why: string): never => {
		throw new Error(`${folder}/report.json: ${why}`);
	};
	if (typeof raw !== "object" || raw === null) return refuse("not an object");
	const value = raw as Record<string, unknown>;
	if (value.format !== FORMAT) return refuse(`a report of format ${String(value.format)}, not ${FORMAT}`);
	const count = (found: unknown, name: string): number =>
		typeof found === "number" && Number.isSafeInteger(found) && found >= 0 ? found : refuse(`${name} is no count`);
	const totals = (found: unknown, name: string): Totals => {
		const fields = (typeof found === "object" && found !== null ? found : {}) as Record<string, unknown>;
		return { bytes: count(fields.bytes, `${name}.bytes`), files: count(fields.files, `${name}.files`) };
	};
	const optional = (found: unknown, name: string): number | null => (found === null ? null : count(found, name));
	const components = (
		typeof value.components === "object" && value.components !== null ? value.components : {}
	) as Record<string, unknown>;
	const build = (typeof value.build === "object" && value.build !== null ? value.build : {}) as Record<
		string,
		unknown
	>;
	const team = typeof value.team === "string" && /^(?:[A-Z0-9]{10}|not set|-)$/.test(value.team) ? value.team : "-";
	return {
		format: FORMAT,
		build: shaped(build, BUILD_SHAPES),
		team,
		dmgBytes: optional(value.dmgBytes, "dmgBytes"),
		zipBytes: optional(value.zipBytes, "zipBytes"),
		total: totals(value.total, "total"),
		components: Object.fromEntries(COMPONENTS.map((name) => [name, totals(components[name], name)])) as Record<
			Component,
			Totals
		>,
		failures: [],
		notices: [],
	};
}

/**
 * A TSV file's rows by the key `keyOf` gives, refused unless its header is `columns`, each line has a cell for each,
 * the `counts` columns hold counts and no key comes twice.
 */
async function rows(
	path: string,
	columns: readonly string[],
	counts: readonly string[],
	keyOf: (row: Row) => string,
): Promise<Map<string, Row>> {
	const [header, ...lines] = (await readFile(path, "utf8")).split("\n").filter((line) => line !== "");
	if (header !== columns.join("\t")) throw new Error(`${path} has not the columns ${columns.join(", ")}`);
	const found = new Map<string, Row>();
	for (const [index, line] of lines.entries()) {
		const cells = line.split("\t");
		const row = Object.fromEntries(columns.map((column, at) => [column, cells[at] ?? ""]));
		if (cells.length !== columns.length || counts.some((column) => !/^\d+$/.test(row[column]!))) {
			throw new Error(`${path}: line ${index + 2} is not a row of it`);
		}
		const key = keyOf(row);
		if (found.has(key)) throw new Error(`${path}: line ${index + 2} repeats a row`);
		found.set(key, row);
	}
	return found;
}

/** At most `limit` names of a list, and how many more. */
function some(names: readonly string[], limit = 8): string {
	return names.length <= limit
		? names.join(", ")
		: `${names.slice(0, limit).join(", ")} and ${names.length - limit} more`;
}

function packageChanges(before: Loaded, after: Loaded, warnings: Warning[]): string[] {
	const lines: string[] = [];
	const added: string[] = [];
	const removed: string[] = [];
	const majors: string[] = [];
	const drifted: string[] = [];
	for (const [folder, now] of after.packages) {
		const was = before.packages.get(folder);
		if (now.locked === "no" && was?.locked !== "no") drifted.push(`${folder} ${now.version}`);
		if (was === undefined) {
			lines.push(`- added ${folder} ${now.version} (${mb(Number(now.bytes))}, ${now.files} files)`);
			added.push(`${folder} ${now.version}`);
		} else if (was.version !== now.version) {
			const major = was.version!.split(".")[0] !== now.version!.split(".")[0];
			lines.push(`- ${folder} ${was.version} → ${now.version}${major ? " (major)" : ""}`);
			if (major) majors.push(`${folder} ${was.version} → ${now.version}`);
		}
	}
	for (const [folder, was] of before.packages) {
		if (after.packages.has(folder)) continue;
		lines.push(`- removed ${folder} ${was.version} (${mb(Number(was.bytes))}, ${was.files} files)`);
		removed.push(`${folder} ${was.version}`);
	}
	for (const [list, said] of [
		[added, "added"],
		[removed, "removed"],
		[majors, "at another major version"],
		[drifted, "newly at versions the lock does not hold"],
	] as const) {
		if (list.length > 0) warnings.push({ rank: 1, text: `${list.length} packages ${said}: ${some(list)}` });
	}
	return ["Packages:", "", ...(lines.length > 0 ? lines : ["- no package added, removed or at another version"])];
}

/** Whether a Team ID is one: an app signed ad hoc or not at all has none. */
function isTeam(team: string): boolean {
	return /^[A-Z0-9]{10}$/.test(team);
}

function nativeChanges(before: Loaded, after: Loaded, warnings: Warning[]): string[] {
	const lines: string[] = [];
	const was = before.report.team;
	const now = after.report.team;
	if (isTeam(was) && isTeam(now) && was !== now) {
		warnings.push({ rank: 0, text: `the app's team changed: ${was} → ${now}` });
	}
	// Signatures compare within one team; a release against an ad hoc build, or across a change of team, would differ in
	// each file.
	const sameTeam = was === now;
	for (const [key, row] of after.natives) {
		const old = before.natives.get(key);
		const name = `${shortPath(row.path!)} (${row.arch})`;
		if (old === undefined) {
			lines.push(`- added ${name}`);
			warnings.push({ rank: 0, text: `native code added: ${name}` });
			continue;
		}
		const changed = (["identifier", "team", "authority", "flags", "entitlements"] as const).filter(
			(field) => old[field] !== row[field],
		);
		if (sameTeam && changed.length > 0) {
			const said = changed.map((field) => `${field} ${old[field]} → ${row[field]}`).join("; ");
			lines.push(`- ${name}: signature changed: ${said}`);
			warnings.push({ rank: 0, text: `${name}'s signature changed: ${said}` });
		}
		const same = old.code === row.code;
		lines.push(`- ${name}: ${same ? "the same code" : "new code"}`);
		if (!same && sameVersion(before, after, row.path!)) {
			warnings.push({ rank: 0, text: `native code changed in a package at the same version: ${name}` });
		}
	}
	for (const [key, row] of before.natives) {
		if (after.natives.has(key)) continue;
		lines.push(`- removed ${shortPath(row.path!)} (${row.arch})`);
		warnings.push({ rank: 0, text: `native code removed: ${shortPath(row.path!)} (${row.arch})` });
	}
	return ["Native code (its bytes outside the signature):", "", ...lines];
}

/** Whether the file at `path` belongs to a third-party package at the same version in both reports. */
function sameVersion(before: Loaded, after: Loaded, path: string): boolean {
	const now = after.files.get(path);
	const was = before.files.get(path);
	if (now === undefined || was === undefined || now.component !== "third-party" || now.package === "-") return false;
	const version = after.packages.get(now.package!)?.version;
	return version !== undefined && version !== "-" && before.packages.get(was.package!)?.version === version;
}

function fileChanges(before: Loaded, after: Loaded, warnings: Warning[]): string[] {
	const added = [...after.files.values()].filter(({ path }) => !before.files.has(path!));
	const removed = [...before.files.values()].filter(({ path }) => !after.files.has(path!));
	const resigned = new Set([...after.files.keys()].filter((path) => signedAgain(before, after, path)));
	const changed = [...after.files.values()].filter(({ path, sha256: hash, mode }) => {
		const was = before.files.get(path!);
		return was !== undefined && (was.sha256 !== hash || was.mode !== mode) && !resigned.has(path!);
	});
	const wasm = (files: Loaded["files"]): Set<string> =>
		new Set([...files.values()].filter(({ kind }) => kind === "wasm").map(({ path }) => path!));
	const wasmBefore = wasm(before.files);
	const wasmAfter = wasm(after.files);
	for (const path of wasmAfter) {
		if (!wasmBefore.has(path)) warnings.push({ rank: 0, text: `wasm added: ${shortPath(path)}` });
		else if (before.files.get(path)!.sha256 !== after.files.get(path)!.sha256 && sameVersion(before, after, path)) {
			warnings.push({ rank: 0, text: `wasm changed in a package at the same version: ${shortPath(path)}` });
		}
	}
	for (const path of wasmBefore) {
		if (!wasmAfter.has(path)) warnings.push({ rank: 0, text: `wasm removed: ${shortPath(path)}` });
	}
	return [
		`Files: ${added.length} added, ${removed.length} removed, ${changed.length} changed (content or mode); ` +
			`${resigned.size} native files only signed again.`,
		"",
		...grouped("Added", added),
		...grouped("Removed", removed),
		...grouped("Changed", changed),
	];
}

/**
 * Whether the native file at `path` was only signed again: other bytes, the same mode, the same architectures, each
 * with the same code. Each release signs anew, so this is no change to look at.
 */
function signedAgain(before: Loaded, after: Loaded, path: string): boolean {
	const was = before.files.get(path);
	const now = after.files.get(path)!;
	if (was === undefined || was.sha256 === now.sha256 || was.mode !== now.mode) return false;
	const slices = (natives: Loaded["natives"]): Map<string, string> =>
		new Map([...natives.values()].filter((row) => row.path === path).map((row) => [row.arch!, row.code!]));
	const old = slices(before.natives);
	const current = slices(after.natives);
	return current.size > 0 && current.size === old.size && [...current].every(([arch, code]) => old.get(arch) === code);
}

/** Files grouped by their package, or by their folder outside node_modules: the largest groups first. */
function grouped(title: string, files: readonly Row[]): string[] {
	if (files.length === 0) return [];
	const groups = new Map<string, Totals>();
	for (const { path, package: folder, size } of files) {
		const group = folder !== "-" ? `node_modules/${folder}` : shortPath(dirname(path!));
		const found = groups.get(group) ?? { bytes: 0, files: 0 };
		groups.set(group, { bytes: found.bytes + Number(size), files: found.files + 1 });
	}
	const sorted = [...groups].sort((a, b) => b[1].bytes - a[1].bytes || b[1].files - a[1].files);
	const lines = [`<details><summary>${title}: ${files.length} files in ${groups.size} places</summary>`, ""];
	lines.push(
		...sorted.slice(0, 40).map(([group, { bytes, files: count }]) => `- ${group}: ${count} files, ${mb(bytes)}`),
	);
	if (sorted.length > 40) lines.push(`- and ${sorted.length - 40} more places`);
	return [...lines, "", "</details>", ""];
}

// Last, so every declaration above is initialized when a command runs.
const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		dmg: { type: "string" },
		zip: { type: "string" },
		budget: { type: "string", default: join(SCRIPTS, "payload-budget.txt") },
		lock: { type: "string", default: join(SCRIPTS, "..", "..", "..", "package-lock.json") },
	},
});
const [command, first, second] = positionals;
try {
	if (command === "report" && first !== undefined && second !== undefined && positionals.length === 3) {
		process.exitCode = await report(first, second, values);
	} else if (command === "diff" && first !== undefined && second !== undefined && positionals.length === 3) {
		await diff(first, second);
	} else {
		console.error(
			"usage: contents.ts report <Pi.app> <out> [--dmg <file>] [--zip <file>] [--budget <file>] [--lock <file>]\n" +
				"       contents.ts diff <previous out> <out>",
		);
		process.exitCode = 2;
	}
} catch (error) {
	// Our own messages: none quotes what a file holds (JSON's parse errors would, so they are caught where they occur).
	// A report that cannot be made fails the job; a diff that cannot be made is contents.sh's warning.
	const message = error instanceof Error ? error.message : String(error);
	console.log(command === "report" ? `::error title=Pi.app's contents::contents: ${message}` : `contents: ${message}`);
	process.exitCode = 1;
}
