// A plugin source as people write it (an npm package, a git repository, a folder on this computer: target §21 "Plugin
// sources"): parsed at the trust boundary into a lossless request holding no secret, keyed, labelled, and given the
// name of its symlink in the sources root.

import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import type { PluginSourceKey } from "@earendil-works/pi-roam/v1";
import semver from "semver";
import { KINDS } from "../app.ts";

/** What an npm source asks for: an exact version (pinned), a range, or a dist-tag (`latest` when none was written). */
export type NpmWant =
	| { readonly kind: "version"; readonly version: string }
	| { readonly kind: "range"; readonly range: string }
	| { readonly kind: "tag"; readonly tag: string };

/**
 * What a git source asks for: the remote's `HEAD`, a ref that is a branch or a tag (told when it is resolved), a branch
 * or a tag named so (`heads/<x>`, `tags/<x>`), or a commit (40 hex).
 */
export type GitWant =
	| { readonly kind: "head" }
	| { readonly kind: "ref"; readonly ref: string }
	| { readonly kind: "branch"; readonly branch: string }
	| { readonly kind: "tag"; readonly tag: string }
	| { readonly kind: "commit"; readonly commit: string };

/**
 * How a git source is reached, as written, so the request round-trips: `https://host[:port]/path`,
 * `ssh://[account@]host[:port]/path`, or scp-like `account@host:path`.
 */
export type GitTransport =
	| { readonly kind: "https"; readonly port: number | undefined }
	| { readonly kind: "ssh"; readonly account: string | undefined; readonly port: number | undefined }
	| { readonly kind: "scp"; readonly account: string };

/**
 * A parsed, normalized source: what to fetch and what it follows, never a credential. A git source's host is lower
 * case and its path has no trailing `/` or `.git`; a folder's path is absolute (its real path once the base placed it).
 */
export type SourceSpec =
	| { readonly kind: "npm"; readonly name: string; readonly want: NpmWant }
	| {
			readonly kind: "git";
			readonly transport: GitTransport;
			readonly host: string;
			readonly path: string;
			readonly want: GitWant;
	  }
	| { readonly kind: "dir"; readonly path: string };

/** Why a text is no source. */
export type SourceRefused = { readonly kind: "refused"; readonly why: string };

/**
 * Parses `text` (a trust boundary: a file, the command line, a page, an agent): `npm:<name>[@<version|range|tag>]`,
 * `git:<host>/<path>[@<ref>]`, a git URL (`https://`, `ssh://`, `account@host:path`, each with `@<ref>`, with or
 * without `git:`), or a folder (`/abs`, `~/x`, `./x`, `../x`, a drive path on Windows, or `dir:<abs>`); a relative
 * folder resolves from `base` and is refused without one. Refused: no known form, a credential (a URL's password or
 * user, a query or a fragment), anything that would reach git or npm as an option (a leading `-`).
 */
export function parseSource(text: string, base: string | undefined): SourceSpec | SourceRefused {
	const source = text.trim();
	if (source === "") return refused("the source is empty");
	if (source.startsWith("npm:")) return parseNpm(source.slice("npm:".length));
	if (source.startsWith("dir:")) {
		const path = source.slice("dir:".length);
		return isAbsolute(path) ? { kind: "dir", path: resolve(path) } : refused(`"${path}" is not a full path`);
	}
	if (source.startsWith("git:")) return parseGit(source.slice("git:".length), true);
	if (isFolderText(source)) return parseFolder(source, base);
	if (URL_SCHEME.test(source) || SCP.test(source)) return parseGit(source, false);
	return refused(`"${source}" is no plugin source: write npm:<package>, git:<host>/<path>, a git URL or a folder`);
}

/** The lossless request text of `spec`, what is stored: `parseSource(requestOf(spec))` gives `spec` back. */
export function requestOf(spec: SourceSpec): string {
	switch (spec.kind) {
		case "npm":
			return `npm:${spec.name}${npmWantText(spec.want)}`;
		case "git":
			return `git:${gitAddress(spec)}${gitWantText(spec.want)}`;
		case "dir":
			return `dir:${spec.path}`;
	}
}

/** The key of `spec`, what a source is listed by: the one maker of `PluginSourceKey` (no transport, account or want). */
export function sourceKey(spec: SourceSpec): PluginSourceKey {
	switch (spec.kind) {
		case "npm":
			return `npm:${spec.name}` as PluginSourceKey;
		case "git":
			return `git:${gitPlace(spec)}` as PluginSourceKey;
		case "dir":
			return `dir:${spec.path}` as PluginSourceKey;
	}
}

/**
 * Why `text`, read as `spec`, can't say where a required plugin comes from (`requiresFrom`), if it can't: one version
 * of a plugin runs in a Pi, and the newest serves whoever needs an older one, so only what moves on is taken: a
 * package's newest version, a repository's default branch or one it names. A ref written alone may still be a tag: told
 * once it is resolved.
 */
export function fixedSource(text: string, spec: SourceSpec): string | undefined {
	switch (spec.kind) {
		case "npm":
			// Also `@latest`, which reads as none.
			return text.trim() === `npm:${spec.name}`
				? undefined
				: 'takes no version, range or tag: the newest is installed, "atLeast" says the lowest that will do';
		case "git":
			return spec.want.kind === "tag" || spec.want.kind === "commit"
				? 'takes no tag or commit: a branch\'s newest is installed, "atLeast" says the lowest version that will do'
				: undefined;
		case "dir":
			return "write npm:<package>, git:<host>/<path> or a git URL";
	}
}

/** Whether two requests of one source follow the same: the package's newest, or the same branch as written. */
export function sameFollowed(a: SourceSpec, b: SourceSpec): boolean {
	if (a.kind !== "git" || b.kind !== "git") return true;
	return gitWantText(a.want) === gitWantText(b.want);
}

/**
 * The one text a source is shown and answered as, on every page, command, card, tool, report and start failure:
 * `npm:@acme/polls@^1.2`, `git:github.com/acme/suite@v3`, `~/code/my-plugin` (a folder under `home` shortened).
 */
export function sourceLabel(spec: SourceSpec, home: string): string {
	switch (spec.kind) {
		case "npm":
			return requestOf(spec);
		case "git":
			return `git:${gitPlace(spec)}${gitWantText(spec.want)}`;
		case "dir":
			return homeShortened(spec.path, home);
	}
}

/**
 * Why an entry is no source, free of its text (a refusal's own words may quote it, and an entry may hold a
 * credential): what a file's entry that doesn't parse is reported with.
 */
export const NOT_A_SOURCE = "no plugin source: write npm:<package>, git:<host>/<path>, a git URL or a folder";

/** What a raw entry that is no source is shown as: never its text, which may hold a credential. */
const INVALID_SOURCE = "invalid source";

/**
 * The labels of raw `pi.json` entries (a trust boundary: `/plugins/sources`), as the configuration's display shows them
 * without knowing which file listed them: each entry's `sourceLabel`, a relative folder as written (unresolved), and
 * "invalid source" for one `parseSource` refuses; none when `values` is no list.
 */
export function sourceLabels(values: unknown, home: string): string[] {
	if (!Array.isArray(values)) return [];
	return values.map((value) => {
		if (typeof value !== "string") return INVALID_SOURCE;
		const text = value.trim();
		if (RELATIVE_FOLDER.test(text)) return text;
		const spec = parseSource(text, undefined);
		return spec.kind === "refused" ? INVALID_SOURCE : sourceLabel(spec, home);
	});
}

/**
 * The name of `key`'s symlink in the sources root, `<kind>-<slug>-<hash>`: the slug the key's last segment in lower
 * case, every run outside `[a-z0-9]` one `-`, at most 32 characters; the hash the first 13 base32 characters (65 bits)
 * of the key's SHA-256. Bounded, lower case (no aliases on a case-insensitive volume), one level, a Chord plugin name.
 */
export function symlinkName(key: PluginSourceKey): string {
	const colon = key.indexOf(":");
	const kind = key.slice(0, colon);
	const last =
		key
			.slice(colon + 1)
			.split(/[\\/]/)
			.pop() ?? "";
	const slug = last
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, SLUG_MAX)
		.replace(/^-+|-+$/g, "");
	return `${kind}-${slug}-${base32(createHash("sha256").update(key).digest()).slice(0, HASH_CHARS)}`;
}

/** A source symlink's slug's length at most. */
const SLUG_MAX = 32;

/** A source symlink's hash's length: 13 base32 characters, 65 bits. */
const HASH_CHARS = 13;

/** The names reserved for source symlinks, and for their temporary links while one is published. */
const RESERVED = /^(?:npm|git|dir)-[a-z0-9-]*-[a-z2-7]{13}$/;
const RESERVED_TEMP = /^\.(?:npm|git|dir)-[a-z0-9-]*-[a-z2-7]{13}\.[^./\\]+\.tmp$/;

/** Whether `name` is in the namespace reserved for source symlinks (and their temporary links). */
export function reservedSourceName(name: string): boolean {
	return RESERVED.test(name) || RESERVED_TEMP.test(name);
}

/**
 * `spec` placed on this machine: a folder source at its real path (what its key, request and label are made of); a
 * folder that can't be looked at now (gone, a path through a file, a loop, no access) at its written absolute path,
 * listed missing and refused by the staging with the reason, placed again at the next `pi.json` generation; any other
 * as it is. Never throws: one bad entry is that entry's problem alone. Synchronous, one `realpath` call: a `pi.json`
 * generation's entries are placed as it is taken, so the list never trails the generation it is judged by.
 */
export function placeSource(spec: SourceSpec): SourceSpec {
	if (spec.kind !== "dir") return spec;
	try {
		return { kind: "dir", path: realpathSync.native(spec.path) };
	} catch {
		return spec;
	}
}

/**
 * Whether `folder` (a real path) is one repository (a `package.json` or a facet file at its top or in its `src/`), a
 * folder of several (no repository itself, and at least one of its folders is one), or neither.
 */
export async function folderKind(folder: string, context: Context): Promise<"repository" | "repositories" | "none"> {
	if (await isRepository(folder, context)) return "repository";
	const entries = await readdir(folder, { withFileTypes: true });
	for (const entry of entries) {
		if (
			entry.isDirectory() &&
			!entry.name.startsWith(".") &&
			(await isRepository(join(folder, entry.name), context))
		) {
			return "repositories";
		}
	}
	return "none";
}

/** The files that make a folder a repository: `package.json`, or a facet file of one of the app's kinds. */
const REPOSITORY_FILES = [
	"package.json",
	...Object.keys(KINDS).flatMap((kind) => [".ts", ".tsx", ".js", ".mjs"].map((extension) => `${kind}${extension}`)),
];

/** Whether `folder` has a `package.json` or a facet file at its top or in its `src/`. */
async function isRepository(folder: string, context: Context): Promise<boolean> {
	for (const dir of [folder, join(folder, "src")]) {
		for (const file of REPOSITORY_FILES) {
			context.abortSignal?.throwIfAborted();
			const info = await stat(join(dir, file)).catch(() => undefined);
			if (info?.isFile() === true) return true;
		}
	}
	return false;
}

/** A refusal saying `why`. */
function refused(why: string): SourceRefused {
	return { kind: "refused", why };
}

/** What every credential in a source is refused with. */
const CREDENTIALS = "credentials go in git's credential helper or your ssh agent, never in the source";

/** An npm package name, scoped or not (npm's rules: lower case, at most 214 characters). */
const NPM_NAME = /^(?:@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/;
const NPM_NAME_MAX = 214;

/** A dist-tag's name. */
const NPM_TAG = /^[a-z0-9][a-z0-9._-]*$/;

/** `npm:<name>[@<want>]` after its `npm:`. */
function parseNpm(text: string): SourceSpec | SourceRefused {
	// The scope's `@` is the first character; the want's is the last one after it.
	const at = text.indexOf("@", 1);
	const name = at === -1 ? text : text.slice(0, at);
	if (name.length > NPM_NAME_MAX || !NPM_NAME.test(name)) return refused(`"${name}" is not an npm package name`);
	if (at === -1) return { kind: "npm", name, want: { kind: "tag", tag: "latest" } };
	const want = text.slice(at + 1).trim();
	if (want === "" || want.startsWith("-")) return refused(`"${want}" is no version, range or tag of ${name}`);
	if (semver.valid(want) !== null) return { kind: "npm", name, want: { kind: "version", version: want } };
	if (semver.validRange(want) !== null) return { kind: "npm", name, want: { kind: "range", range: want } };
	if (NPM_TAG.test(want)) return { kind: "npm", name, want: { kind: "tag", tag: want } };
	return refused(`"${want}" is no version, range or tag of ${name}`);
}

/** The `@<want>` of an npm request: none for the tag `latest`, which an npm source follows when none is written. */
function npmWantText(want: NpmWant): string {
	switch (want.kind) {
		case "version":
			return `@${want.version}`;
		case "range":
			return `@${want.range}`;
		case "tag":
			return want.tag === "latest" ? "" : `@${want.tag}`;
	}
}

/** A URL's scheme: what makes a text a URL. */
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

/** An scp-like git address, `account@host:path`. */
const SCP = /^[^/\\@:\s]+@[^/\\@:\s]+:/;

/** A host name (lower case once parsed). */
const HOST = /^[a-z0-9][a-z0-9.-]*$/;

/** An ssh account (a user name: a password never). */
const ACCOUNT = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;

/** A repository path's segment. */
const PATH_SEGMENT = /^[A-Za-z0-9_~.+][A-Za-z0-9._~+-]*$/;

/** A git ref as written (a branch, a tag, `heads/<x>`, `tags/<x>`, a commit). */
const REF = /^[A-Za-z0-9_.+][A-Za-z0-9._+/-]*$/;

/** A full commit. */
const COMMIT = /^[0-9a-f]{40}$/i;

/**
 * A git source after its `git:` (`prefixed`: shorthand `host[:port]/path` is https) or as written (a URL or scp-like):
 * its transport, host, path and ref.
 */
function parseGit(text: string, prefixed: boolean): SourceSpec | SourceRefused {
	if (/[?#\s]/.test(text)) return refused(/\s/.test(text) ? `"${text}" holds a space` : CREDENTIALS);
	const scheme = URL_SCHEME.exec(text)?.[0].toLowerCase();
	if (scheme === undefined) {
		if (SCP.test(text)) return parseScp(text);
		if (!prefixed) return refused(`"${text}" is no git URL`);
		return parseUrl("https", text);
	}
	if (scheme === "https://") return parseUrl("https", text.slice(scheme.length));
	if (scheme === "ssh://") return parseUrl("ssh", text.slice(scheme.length));
	return refused(`${scheme} is not supported: use https://, ssh:// or account@host:path`);
}

/** `[account@]host[:port]/path[@ref]` of an https (no account) or ssh URL. */
function parseUrl(scheme: "https" | "ssh", text: string): SourceSpec | SourceRefused {
	const slash = text.indexOf("/");
	if (slash === -1) return refused(`"${text}" names no repository path`);
	let authority = text.slice(0, slash);
	let account: string | undefined;
	const at = authority.lastIndexOf("@");
	if (at !== -1) {
		if (scheme === "https") return refused(CREDENTIALS);
		account = authority.slice(0, at);
		if (!ACCOUNT.test(account))
			return refused(account.includes(":") ? CREDENTIALS : `"${account}" is no account name`);
		authority = authority.slice(at + 1);
	}
	const [host = "", portText, ...extra] = authority.split(":");
	if (extra.length > 0) return refused(`"${authority}" is no host`);
	let port: number | undefined;
	if (portText !== undefined) {
		port = Number(portText);
		if (!/^\d+$/.test(portText) || port < 1 || port > 65535) return refused(`"${portText}" is no port`);
	}
	const transport: GitTransport = scheme === "https" ? { kind: "https", port } : { kind: "ssh", account, port };
	return gitSpec(transport, host, text.slice(slash + 1));
}

/** `account@host:path[@ref]`. */
function parseScp(text: string): SourceSpec | SourceRefused {
	const at = text.indexOf("@");
	const colon = text.indexOf(":", at);
	const account = text.slice(0, at);
	if (!ACCOUNT.test(account)) return refused(`"${account}" is no account name`);
	return gitSpec({ kind: "scp", account }, text.slice(at + 1, colon), text.slice(colon + 1));
}

/** The spec of a git source reached by `transport` at `host`, `rest` its path and `@<ref>`. */
function gitSpec(transport: GitTransport, hostText: string, rest: string): SourceSpec | SourceRefused {
	const host = hostText.toLowerCase();
	if (!HOST.test(host)) return refused(`"${hostText}" is no host`);
	const at = rest.lastIndexOf("@");
	const written = at === -1 ? rest : rest.slice(0, at);
	const path = written.replace(/\/+$/, "").replace(/\.git$/, "");
	// machine-paths: a repository's path on its git host, never a path on a machine.
	const segments = transport.kind === "scp" && path.startsWith("/") ? path.slice(1).split("/") : path.split("/");
	if (path === "" || !segments.every((segment) => PATH_SEGMENT.test(segment) && segment !== "..")) {
		return refused(`"${written}" is no repository path`);
	}
	const want = gitWant(at === -1 ? undefined : rest.slice(at + 1));
	if (want.kind === "refused") return want;
	return { kind: "git", transport, host, path, want };
}

/** The want a git ref as written asks for: the remote's `HEAD` when none is written. */
function gitWant(ref: string | undefined): GitWant | SourceRefused {
	if (ref === undefined || ref === "HEAD") return { kind: "head" };
	if (!REF.test(ref) || ref.includes("..") || ref.endsWith("/") || ref.endsWith(".lock")) {
		return refused(`"${ref}" is no git ref`);
	}
	if (COMMIT.test(ref)) return { kind: "commit", commit: ref.toLowerCase() };
	if (ref.startsWith("heads/") && ref.length > "heads/".length) return { kind: "branch", branch: ref.slice(6) };
	if (ref.startsWith("tags/") && ref.length > "tags/".length) return { kind: "tag", tag: ref.slice(5) };
	return { kind: "ref", ref };
}

/** The `@<ref>` of a git request or label: none for the remote's `HEAD`. */
function gitWantText(want: GitWant): string {
	switch (want.kind) {
		case "head":
			return "";
		case "ref":
			return `@${want.ref}`;
		case "branch":
			return `@heads/${want.branch}`;
		case "tag":
			return `@tags/${want.tag}`;
		case "commit":
			return `@${want.commit}`;
	}
}

/** Where a git source is reached, as written: its URL (or scp-like address), with its account, never a password. */
export function gitAddress(spec: Extract<SourceSpec, { kind: "git" }>): string {
	const { transport, host, path } = spec;
	switch (transport.kind) {
		case "https":
			return `https://${host}${portText(transport.port)}/${path}`;
		case "ssh":
			return `ssh://${transport.account === undefined ? "" : `${transport.account}@`}${host}${portText(transport.port)}/${path}`;
		case "scp":
			return `${transport.account}@${host}:${path}`;
	}
}

/** What a git source names, whatever reaches it: `host[:port]/path` (the key's and the label's part). */
function gitPlace(spec: Extract<SourceSpec, { kind: "git" }>): string {
	const port = spec.transport.kind === "scp" ? undefined : spec.transport.port;
	return `${spec.host}${portText(port)}/${spec.path.replace(/^\/+/, "")}`;
}

/** `:<port>` when a port was written. */
function portText(port: number | undefined): string {
	return port === undefined ? "" : `:${port}`;
}

/** A folder as written: absolute, from home, relative, or a Windows drive path. */
function isFolderText(text: string): boolean {
	return (
		text.startsWith("/") || text === "~" || text.startsWith("~/") || RELATIVE_FOLDER.test(text) || DRIVE.test(text)
	);
}

/** A relative folder as written: `.`, `..`, `./x`, `../x` (either separator). */
const RELATIVE_FOLDER = /^\.\.?(?:$|[/\\])/;

/** A Windows drive path. */
const DRIVE = /^[A-Za-z]:[/\\]/;

/** A folder: `~` from home, a relative one from `base`, made absolute and normalized. */
function parseFolder(text: string, base: string | undefined): SourceSpec | SourceRefused {
	if (text === "~" || text.startsWith("~/")) return { kind: "dir", path: resolve(homedir(), text.slice(2)) };
	if (RELATIVE_FOLDER.test(text)) {
		if (base === undefined) return refused(`"${text}" is relative: give a full path or ~/…`);
		return { kind: "dir", path: resolve(base, text) };
	}
	if (!isAbsolute(text)) return refused(`"${text}" is not a full path on this computer`);
	return { kind: "dir", path: resolve(text) };
}

/** `path` with `home` at its start written `~`. */
function homeShortened(path: string, home: string): string {
	if (path === home) return "~";
	return path.startsWith(home + sep) ? `~${sep}${path.slice(home.length + 1)}` : path;
}

/** RFC 4648's base32 alphabet in lower case. */
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/** `bytes` in lower-case base32, no padding. */
function base32(bytes: Uint8Array): string {
	let out = "";
	let bits = 0;
	let value = 0;
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += BASE32[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
		value &= (1 << bits) - 1;
	}
	if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
	return out;
}
