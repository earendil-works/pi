// Full paths on a machine, by its system's rules (`POSIX_PATHS`, `WINDOWS_PATHS`): a location's folder, a file Files
// names, a path an answer wrote. A path keeps its machine's spelling (`/home/anna`, `C:\Users\anna`), as the machine's
// environment answers it; its own spelling says whose rules it follows, so the page, which knows no machine's system,
// takes it apart, joins and shortens it as the server does. POSIX: a root `/`, names split by `/`, case kept. Windows:
// a drive's root (`C:\`, `C:/`) or a share's (`\\server\share`), names split by `\` or `/`, case ignored; joined with
// `\`. A path starting with `/` is POSIX's: on Windows it is rooted on the current drive, which only the machine knows,
// so Files' and the tools' placing decides it there. The address's piece of a path (`pathSegments`) is its names, a
// Windows path's root first as its own segment (`C:`, `\\server\share`). A placed path (`PLACED_PATH_PATTERN`, `FolderPath`'s)
// is the machine's own spelling, which only the machine gives (`placedFolder`, `/v1/server`): every path p4 stores or
// compares is one, so two spellings of one folder never meet, and equality is `===`.

/** How a system spells full paths (see the file's head). */
export type PathRules = {
	/** Which system's rules: a machine's platform names the same two. */
	readonly system: "posix" | "windows";
	/** What a path joined by these rules puts between two names. */
	readonly separator: "/" | "\\";
	/** The length of `path`'s root when it is a full path by these rules, else 0. */
	rootLength(path: string): number;
	/** Whether `char` separates two names. */
	separates(char: string): boolean;
	/** Whether two spellings of a name or a path name the same (Windows ignores case). */
	same(a: string, b: string): boolean;
};

/** POSIX's rules: a root `/`, names split by `/`, case kept. */
export const POSIX_PATHS: PathRules = {
	system: "posix",
	separator: "/",
	rootLength: (path) => (path.startsWith("/") ? 1 : 0),
	separates: (char) => char === "/",
	same: (a, b) => a === b,
};

/** A Windows root: a drive's (`C:\`, `C:/`), or a share's (`\\server\share`, then a separator or the end). */
const WINDOWS_ROOT_PATTERN = "[A-Za-z]:[\\\\/]|\\\\\\\\[^\\\\/]+\\\\[^\\\\/]+(?:[\\\\/]|$)";

/** A Windows root at a path's start (`WINDOWS_ROOT_PATTERN`). */
const WINDOWS_ROOT = new RegExp(`^(?:${WINDOWS_ROOT_PATTERN})`);

/** Windows' rules: a drive's or a share's root, names split by `\` or `/`, joined with `\`, case ignored. */
export const WINDOWS_PATHS: PathRules = {
	system: "windows",
	separator: "\\",
	rootLength: (path) => WINDOWS_ROOT.exec(path)?.[0].length ?? 0,
	separates: (char) => char === "\\" || char === "/",
	same: (a, b) => a === b || a.toLowerCase() === b.toLowerCase(),
};

/**
 * A full path's spelling on either system, as the wire's schemas check it (`FolderPath`, Files' `FilePath`): POSIX's
 * `/`, a Windows drive's root or a share's.
 */
export const FULL_PATH_PATTERN = `^(?:/|${WINDOWS_ROOT_PATTERN})`;

/** A POSIX path as its system joins one: `/`, or each name after a `/`, never empty, `.` or `..`. */
const POSIX_PLACED = "^(?:/|(?:/(?!\\.\\.?(?:/|$))[^/\\x00]+)+)$";

/**
 * A Windows path as its system joins one: a drive's (`C:`) or a share's (`\\server\share`) root and a `\`, then
 * names split by `\` alone, never empty, `.` or `..`.
 */
const WINDOWS_PLACED =
	"^(?:[A-Za-z]:|\\\\\\\\[^\\\\/\\x00]+\\\\[^\\\\/\\x00]+)\\\\(?:(?!\\.\\.?(?:\\\\|$))[^\\\\/\\x00]+(?:\\\\(?!\\.\\.?(?:\\\\|$))[^\\\\/\\x00]+)*)?$";

/**
 * A full path as its system joins one (`pathOf` of its parts: one separator between names, none at the end but a
 * root's), the spelling of a placed path (`FolderPath`) and of a file mention's: the strict pattern a stored or
 * answered path checks against, a tripwire for one that skipped the machine.
 */
export const PLACED_PATH_PATTERN = `${POSIX_PLACED}|${WINDOWS_PLACED}`;

/** The rules full path `path` follows, by its spelling; none for a path full by neither (a relative one, `~/…`). */
export function pathRules(path: string): PathRules | undefined {
	if (POSIX_PATHS.rootLength(path) > 0) return POSIX_PATHS;
	return WINDOWS_PATHS.rootLength(path) > 0 ? WINDOWS_PATHS : undefined;
}

/** Whether `path` is a full path on either system. */
export function isFullPath(path: string): boolean {
	return pathRules(path) !== undefined;
}

/** A full path taken apart: its rules, its root as spelled for a join (`/`, `C:\`, `\\server\share\`) and its names. */
export type PathParts = { readonly rules: PathRules; readonly root: string; readonly names: readonly string[] };

/**
 * Full path `path` taken apart by its rules (`.` and `..` resolved, a `..` at the root staying there), `relative` read
 * in it (split by the same rules; by its own when it is full itself, `path` then unread); none when neither is full.
 */
export function pathParts(path: string, relative = ""): PathParts | undefined {
	const full = isFullPath(relative);
	const base = full ? relative : path;
	const rules = pathRules(base);
	if (rules === undefined) return undefined;
	const length = rules.rootLength(base);
	const names: string[] = [];
	for (const part of full ? [base.slice(length)] : [base.slice(length), relative]) {
		for (const name of split(part, rules)) {
			if (name === "" || name === ".") continue;
			if (name === "..") names.pop();
			else names.push(name);
		}
	}
	return { rules, root: rootOf(base.slice(0, length), rules), names };
}

/** A root as a join spells it: a Windows one ending in `\` (`C:/` as `C:\`, `\\server\share` as `\\server\share\`). */
function rootOf(spelled: string, rules: PathRules): string {
	if (rules.system === "posix") return "/";
	const bare = rules.separates(spelled.at(-1) ?? "") ? spelled.slice(0, -1) : spelled;
	return `${bare}\\`;
}

/** Windows' separators, either of them. */
const WINDOWS_SEPARATORS = /[\\/]/;

/** `text` split at each of `rules`' separators. */
function split(text: string, rules: PathRules): string[] {
	return rules.system === "posix" ? text.split("/") : text.split(WINDOWS_SEPARATORS);
}

/** The full path `parts` spell: the root, then the names joined by the rules' separator. */
export function pathOf({ rules, root, names }: PathParts): string {
	return root + names.join(rules.separator);
}

/**
 * Path `relative` read in full folder `folder` (as a full path itself when it is one), its `.` and `..` resolved, by
 * the rules its result follows; none when `folder` is no full path.
 */
export function resolvedPath(folder: string, relative: string): string | undefined {
	const parts = pathParts(folder, relative);
	return parts === undefined ? undefined : pathOf(parts);
}

/** Full path `path` normalized (`.`, `..`, doubled and trailing separators gone, a Windows one joined with `\`). */
export function normalPath(path: string): string | undefined {
	const parts = pathParts(path);
	return parts === undefined ? undefined : pathOf(parts);
}

/** The folder holding full path `path` (the root holds itself); none for a path full by neither system. */
export function parentPath(path: string): string | undefined {
	const parts = pathParts(path);
	return parts === undefined ? undefined : pathOf({ ...parts, names: parts.names.slice(0, -1) });
}

/** Path `path`'s last name (a full or a relative path, by either system's separators); "" for a root. */
export function lastName(path: string): string {
	const rules = pathRules(path) ?? WINDOWS_PATHS;
	return split(path.slice(rules.rootLength(path)), rules).findLast((name) => name !== "") ?? "";
}

/**
 * The names of full path `path` below full folder `folder` (none for the folder itself); `undefined` when it is not
 * there (another root, another system, outside it). Both are taken normalized; Windows' compare ignoring case.
 */
export function pathBelow(folder: string, path: string): readonly string[] | undefined {
	const [outer, inner] = [pathParts(folder), pathParts(path)];
	if (outer === undefined || inner === undefined || outer.rules !== inner.rules) return undefined;
	const { rules } = outer;
	if (!rules.same(outer.root, inner.root) || inner.names.length < outer.names.length) return undefined;
	if (!outer.names.every((name, at) => rules.same(name, inner.names[at]!))) return undefined;
	return inner.names.slice(outer.names.length);
}

/** How a machine's home folder reads. */
const HOME = "~";

/**
 * Full path `path` as said from full folder `home`: `~` for it, `~` and the names below it joined by their rules'
 * separator (`~/code`, `~\code`); none outside it, or for a home at a root (it would say every path so).
 */
export function fromHome(path: string, home: string): string | undefined {
	const parts = pathParts(home);
	if (parts === undefined || parts.names.length === 0) return undefined;
	const below = pathBelow(home, path);
	if (below === undefined) return undefined;
	return below.length === 0 ? HOME : `${HOME}${parts.rules.separator}${below.join(parts.rules.separator)}`;
}

/** Full path `path`'s segments in an address: its names, a Windows root first as its own (`C:`, `\\server\share`). */
export function pathSegments(path: string): readonly string[] {
	const parts = pathParts(path);
	if (parts === undefined) return [];
	return parts.rules.system === "posix" ? parts.names : [parts.root.slice(0, -1), ...parts.names];
}

/**
 * The path a `file:` URL names, decoded: its own path, a Windows drive's without the slash before it
 * (`file:///C:/Users` is `C:/Users`). Throws for a path that doesn't decode.
 */
export function fileUrlPath(url: URL): string {
	const path = decodeURIComponent(url.pathname);
	return /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path;
}

/** A Windows root as an address's first segment: a drive (`C:`) or a share (`\\server\share`). */
const WINDOWS_ROOT_SEGMENT = /^(?:[A-Za-z]:|\\\\[^\\/]+\\[^\\/]+)$/;

/**
 * The full path an address's segments name (`pathSegments` reversed): a Windows root first makes a Windows path, else
 * a POSIX one (no segment: `/`); none when a name is empty, `.` or `..`, or holds a separator of its rules.
 */
export function segmentsPath(segments: readonly string[]): string | undefined {
	const [first, ...rest] = segments;
	const windows = first !== undefined && WINDOWS_ROOT_SEGMENT.test(first);
	const rules = windows ? WINDOWS_PATHS : POSIX_PATHS;
	const names = windows ? rest : segments;
	if (names.some((name) => name === "" || name === "." || name === ".." || [...name].some(rules.separates)))
		return undefined;
	return pathOf({ rules, root: windows ? `${first}\\` : "/", names });
}
