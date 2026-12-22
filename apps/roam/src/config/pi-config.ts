// `pi.json`: the Pi's own file and the device policy's (target §28; overall design §6). One format, two schemas: the
// Pi's is open where the base owns a section (an unknown key, or a restriction only device policy may set, is dropped
// and reported by `pi.config`); the device policy's is closed, so a typo fails closed, and validated whole on every
// observation (`adminProblems`: matcher URLs by a real parse, matcher folders full and made canonical, a Radius pin
// refused). Who reports each section is `PiConfigFile.reporters`; the base's own entries are `piConfigReport`.

import { arr, bool, int, map, oneOf, opt, type Static, str, union, unknown } from "@earendil-works/chord";
import type { JsonValue } from "@earendil-works/chord/json";
import { obj } from "@earendil-works/pi-schema";
import { type ConfigSource, configSourceText } from "../api/v1/shared/config-layer.ts";
import { pathOf, pathParts } from "../api/v1/shared/full-paths.ts";
import {
	type ConfigEntryReport,
	type ConfigFileDef,
	type ConfigState,
	declaredFile,
	type Refined,
} from "./config-file.ts";
import { type ConfigDisplay, segmentsOf, shownPointer, shownValue } from "./display.ts";
import { codeOf } from "./walk.ts";

/** A device policy matcher in the file's shape: an address prefix, or a program with its arguments and folder. */
export const FileMatcher = union([
	obj({ url: str() }),
	obj({ command: str({ min: 1 }), args: opt(arr(str())), folder: opt(str()) }),
]);

/** A device policy matcher (see the schema); its meaning checked by `adminProblems` on every observation. */
export type FileMatcher = Static<typeof FileMatcher>;

/** The addresses a Pi's server may listen on: loopback alone (the default), or every IPv4 interface. */
export const LISTEN_HOSTS = ["127.0.0.1", "0.0.0.0"] as const;

/** One of `LISTEN_HOSTS`. */
export type ListenHost = (typeof LISTEN_HOSTS)[number];

/** Where a running server listens: `pi.config` reports `/host` and `/port` against it. */
export type Listening = { readonly host: ListenHost; readonly port: number };

/**
 * The Pi's own `pi.json`: its port and listen address, its plugins section (sources to install, plugins turned off and
 * on, update checks) and its kinds' values and locks; `open`: each object takes undeclared keys too.
 */
function piConfigOf(open: boolean) {
	const plugins = obj(
		{ sources: opt(arr(str())), off: opt(arr(str())), on: opt(arr(str())), updateChecks: opt(bool()) },
		{ open },
	);
	const kind = obj({ value: opt(map(unknown())), lock: opt(bool()) }, { open });
	return obj(
		{
			port: opt(int({ min: 1, max: 65535 })),
			host: opt(oneOf(...LISTEN_HOSTS)),
			plugins: opt(plugins),
			kinds: opt(map(kind)),
		},
		{ open },
	);
}

/**
 * The Pi's own `pi.json` as the file may hold it: open, so an undeclared key (unknown, or one only device policy may
 * set) is reported and dropped by the refinement (`piKeys`), the rest still applying.
 */
export const PiConfig = piConfigOf(true);

/** The Pi's own `pi.json` as its refinement leaves it, every object closed: what a report shows of the Pi's layer. */
const RefinedPiConfig = piConfigOf(false);

/** The Pi's own `pi.json` (see the schema). */
export type PiConfig = Static<typeof PiConfig>;

/** One `allowSources` entry of the device policy, matched against a source's key, never its version or ref. */
export const SourcePattern = union([
	obj({ npm: str() }), // "@acme/*", "@acme/polls", "polls": `*` within one part
	obj({ git: str() }), // "github.com/acme/*": host, then path segments; `*` within one segment
	obj({ folder: str() }), // "/opt/acme": absolute; this real path and below
]);

/**
 * The device policy's `plugins` section (`plugin-policy.ts` compiles it): closed, so any other key is a schema error
 * that refuses the start.
 */
export const AdminPluginsSection = obj({
	ownFolder: opt(bool()),
	sources: opt(arr(str())),
	allowSources: opt(arr(SourcePattern)),
	required: opt(arr(str())),
	deny: opt(arr(str())),
});

/** The device policy's plugins section as read (see the schema). */
export type AdminPluginsSection = Static<typeof AdminPluginsSection>;

const AdminKindEntry = obj({
	value: opt(map(unknown())),
	lock: opt(bool()),
	make: opt(oneOf("kind", "listed", "none")),
	allow: opt(arr(FileMatcher)),
	deny: opt(arr(FileMatcher)),
});

/**
 * The device policy's `pi.json`: closed. `radius` is declared only to be refused with its own text: a pin nothing
 * enforces must not look accepted.
 */
export const AdminPiConfig = obj({
	plugins: opt(AdminPluginsSection),
	kinds: opt(map(AdminKindEntry)),
	radius: opt(unknown()),
});

/** The device policy's `pi.json` (see the schema). */
export type AdminPiConfig = Static<typeof AdminPiConfig>;

/** What `pi-roam config` shows of `pi.json`; open parts (a kind's `value`, matchers) only as set. */
const PI_DISPLAY: ConfigDisplay = {
	"/port": "value",
	"/host": "value",
	"/plugins/on": "value",
	"/plugins/off": "value",
	"/plugins/updateChecks": "value",
	"/plugins/sources": "present",
	// The device policy's plugins section: names, a switch and patterns, no secret.
	"/plugins/ownFolder": "value",
	"/plugins/allowSources": "value",
	"/plugins/required": "value",
	"/plugins/deny": "value",
	"/kinds/*/value": "present",
	"/kinds/*/lock": "value",
	"/kinds/*/make": "value",
	"/kinds/*/allow": "present",
	"/kinds/*/deny": "present",
};

/**
 * `pointer` into `pi.json` as an owner reads it (target §28, "What may be shown"): cut back to the deepest part the
 * file's display shows; none (`""`, a whole file's problem) stays none.
 */
export function shownPiPointer(pointer: string): string {
	return pointer === "" ? pointer : shownPointer(pointer, PI_DISPLAY);
}

/** The base's reporter of `pi.json`: the port, and keys the Pi's file may not set. */
export const PI_CONFIG_REPORTER = "pi.config";

/** The base's plugin sources' reporter of `pi.json`: `/plugins/sources/<i>` and `/plugins/updateChecks`. */
export const SOURCES_REPORTER = "pi.plugin-sources";

/** The things store's reporter of `pi.json`: device policy's restrictions, `/kinds/<kind>/make`, `allow` and `deny`. */
export const POLICY_REPORTER = "pi.things.policy";

/** The things store's reporter of `pi.json`'s values and locks of seeded kinds (`policy-values-report.ts`). */
export const POLICY_VALUES_REPORTER = "pi.things.policy-values";

/** The reporter of the Pi's `/plugins/off` and `/plugins/on` (`plugin-state-report.ts`). */
export const PLUGIN_STATE_REPORTER = "pi.plugin-state";

/** The reporter of the device policy's `/plugins/*` fields (`plugin-policy.ts`). */
export const PLUGIN_POLICY_REPORTER = "pi.plugin-policy";

/** Hints the device policy's unknown keys get, by pointer: what the Pi's own file sets instead. */
export const ADMIN_HINTS: Readonly<Record<string, string>> = {
	"/port": "the port is per Pi: set it in the Pi's pi.json",
	"/host": "the listen address is per Pi: set it in the Pi's pi.json",
	"/plugins/on": "use required (always loads); only the Pi's own pi.json has on and off",
	"/plugins/off": "use deny (never loads); only the Pi's own pi.json has on and off",
	"/plugins/updateChecks": "updateChecks is the Pi's own setting, in its pi.json",
};

/** `pi.json`: the base's own file, declared by the base. */
export const PiConfigFile: ConfigFileDef<PiConfig, AdminPiConfig> = declaredFile({
	name: "pi.json",
	format: "jsonc",
	schema: PiConfig,
	adminSchema: AdminPiConfig,
	shown: [RefinedPiConfig, AdminPiConfig],
	display: PI_DISPLAY,
	reporters: [
		{ id: PI_CONFIG_REPORTER, by: "base" },
		// The plugin sources (`src/plugin-sources/`) and device policy's restrictions (the things store's install,
		// `policy-store.ts`): a running server's.
		{ id: SOURCES_REPORTER, by: "server" },
		{ id: POLICY_REPORTER, by: "server" },
		// A seeded kind's values and locks (the things store's pushers, `policy-values-report.ts`): a running server's.
		{ id: POLICY_VALUES_REPORTER, by: "server" },
		// The Pi's `plugins.off` and `plugins.on` (`plugin-state-report.ts`): a running server's, at each generation's turn.
		{ id: PLUGIN_STATE_REPORTER, by: "server" },
		// The device policy's plugins section (`plugin-policy.ts`): a running server's, and the offline check's.
		{ id: PLUGIN_POLICY_REPORTER, by: "base" },
	],
	refine: (layer, value, source, realpath) =>
		layer === "admin" ? adminProblems(value, source, realpath) : Promise.resolve(piKeys(value)),
	hints: ADMIN_HINTS,
});

/** The keys the base owns in the Pi's file (`pi.json`'s top level, its plugins section, a kind's entry). */
const PI_KEYS = {
	top: new Set(["port", "host", "plugins", "kinds"]),
	plugins: new Set(["sources", "off", "on", "updateChecks"]),
	kind: new Set(["value", "lock"]),
};

/** Keys only device policy may set, where the Pi's file has them. */
const RESTRICTING = {
	plugins: new Set(["ownFolder", "allowSources", "required", "deny"]),
	kind: new Set(["make", "allow", "deny"]),
};

const UNKNOWN_KEY = "unknown key, ignored";
const ONLY_POLICY = "only device policy may restrict";

/** The Pi's file with the keys it may not have dropped, each reported; the rest applies. */
function piKeys(value: JsonValue): Refined {
	const dropped: { at: string; text: string }[] = [];
	// The schema passed: an object, its sections objects.
	const top = { ...(value as Record<string, JsonValue>) };
	for (const key of Object.keys(top)) {
		if (PI_KEYS.top.has(key)) continue;
		dropped.push({ at: `/${escaped(key)}`, text: UNKNOWN_KEY });
		delete top[key];
	}
	if (top.plugins !== undefined) {
		const plugins = { ...(top.plugins as Record<string, JsonValue>) };
		for (const key of Object.keys(plugins)) {
			if (PI_KEYS.plugins.has(key)) continue;
			dropped.push({
				at: `/plugins/${escaped(key)}`,
				text: RESTRICTING.plugins.has(key) ? ONLY_POLICY : UNKNOWN_KEY,
			});
			delete plugins[key];
		}
		top.plugins = plugins;
	}
	if (top.kinds !== undefined) {
		const kinds: Record<string, JsonValue> = {};
		for (const [kind, entry] of Object.entries(top.kinds as Record<string, Record<string, JsonValue>>)) {
			const kept = { ...entry };
			for (const key of Object.keys(kept)) {
				if (PI_KEYS.kind.has(key)) continue;
				const at = `/kinds/${escaped(kind)}/${escaped(key)}`;
				dropped.push({ at, text: RESTRICTING.kind.has(key) ? ONLY_POLICY : UNKNOWN_KEY });
				delete kept[key];
			}
			kinds[kind] = kept;
		}
		top.kinds = kinds;
	}
	return { ok: true, value: top, dropped };
}

/** The server's system: matcher folders are full paths by its rules. */
const SYSTEM = process.platform === "win32" ? "windows" : "posix";

/**
 * The device policy's file checked whole: a Radius pin refused, every matcher's URL a real http(s) address without
 * query, fragment or user part, every folder full and made canonical (`realpath`; one that doesn't exist yet keeps its
 * lexically normal spelling, any other failure refuses).
 */
async function adminProblems(
	value: JsonValue,
	source: ConfigSource,
	realpath: (path: string) => Promise<string>,
): Promise<Refined> {
	const admin = value as AdminPiConfig;
	const problems: { at: string; text: string }[] = [];
	if (admin.radius !== undefined) {
		problems.push({
			at: "/radius",
			text: `the Radius pin isn't supported yet: remove \`radius\` from ${configSourceText(source)}`,
		});
	}
	const kinds: Record<string, JsonValue> = {};
	for (const [kind, entry] of Object.entries(admin.kinds ?? {})) {
		const checked: Record<string, JsonValue> = { ...(entry as Record<string, JsonValue>) };
		for (const list of ["allow", "deny"] as const) {
			const matchers = entry[list];
			if (matchers === undefined) continue;
			const made: JsonValue[] = [];
			for (const [i, matcher] of matchers.entries()) {
				const at = `/kinds/${escaped(kind)}/${list}/${i}`;
				const result = await checkedMatcher(matcher, realpath);
				if (result.ok) made.push(result.matcher);
				else problems.push({ at: result.folder ? `${at}/folder` : `${at}/url`, text: result.text });
			}
			checked[list] = made;
		}
		kinds[kind] = checked;
	}
	if (problems.length > 0) return { ok: false, problems };
	const checkedValue: Record<string, JsonValue> = { ...(value as Record<string, JsonValue>) };
	if (admin.kinds !== undefined) checkedValue.kinds = kinds;
	return { ok: true, value: checkedValue, dropped: [] };
}

/** A matcher checked, its folder made canonical. */
async function checkedMatcher(
	matcher: FileMatcher,
	realpath: (path: string) => Promise<string>,
): Promise<{ ok: true; matcher: JsonValue } | { ok: false; folder: boolean; text: string }> {
	if ("url" in matcher) {
		// The file's frozen format tells its two matchers apart by their keys (a tag would change what admins write).
		const url = URL.parse(matcher.url);
		const fine =
			url !== null &&
			(url.protocol === "http:" || url.protocol === "https:") &&
			url.search === "" &&
			url.hash === "" &&
			url.username === "" &&
			url.password === "";
		return fine
			? { ok: true, matcher: { url: matcher.url } }
			: { ok: false, folder: false, text: "not an http(s) address without query, fragment or user part" };
	}
	if (matcher.folder === undefined) return { ok: true, matcher: { ...matcher } };
	const parts = pathParts(matcher.folder);
	if (parts === undefined || parts.rules.system !== SYSTEM)
		return { ok: false, folder: true, text: "not a full path" };
	const normal = pathOf(parts);
	try {
		return { ok: true, matcher: { ...matcher, folder: await realpath(normal) } };
	} catch (error) {
		const code = codeOf(error);
		if (code === "ENOENT") return { ok: true, matcher: { ...matcher, folder: normal } };
		return {
			ok: false,
			folder: true,
			text: code === "EACCES" || code === "EPERM" ? "can't be resolved: no access" : `can't be resolved (${code})`,
		};
	}
}

/**
 * The base's report of `pi.json` for state `state`: each key the Pi's file may not set (`dropped`), and the port and
 * listen address, each applying at the next start when it differs from where the server listens (`running`; none
 * offline).
 */
export function piConfigReport(
	state: ConfigState<PiConfig, AdminPiConfig>,
	dropped: readonly { readonly at: string; readonly text: string }[],
	running: Listening | undefined,
): ConfigEntryReport[] {
	const entries: ConfigEntryReport[] = dropped.map(({ at, text }) => ({
		at,
		layer: "pi",
		status: "not-applied",
		text,
	}));
	const pi = state.layers.pi;
	const value = pi.kind === "read" ? pi.value : pi.kind === "unreadable" ? pi.held?.value : undefined;
	if (value?.port !== undefined) entries.push(listenEntry("/port", "the port", value.port, running?.port, PORT));
	if (value?.host !== undefined)
		entries.push(listenEntry("/host", "the listen address", value.host, running?.host, HOST));
	return entries;
}

/**
 * `pi.json`'s entry at `at` (`text`) set to `value`: applied when the server listens with it or does not run (`running`
 * undefined), else at the next start.
 */
function listenEntry(
	at: string,
	text: string,
	value: number | string,
	running: number | string | undefined,
	schema: typeof PORT | typeof HOST,
): ConfigEntryReport {
	const effective = shownValue(value, schema)!;
	if (running === undefined || running === value) return { at, layer: "pi", status: "applied", effective, text };
	const now = shownValue(running, schema)!;
	return { at, layer: "pi", status: "next-start", effective, running: now, text: `${text}, at the next start` };
}

const PORT = int({ min: 0, max: 65535 });

const HOST = oneOf(...LISTEN_HOSTS);

/**
 * Each reporter's part of `pi.json`, one owner per pointer (an owner of a pointer owns everything below it), judged on
 * the entry's own layer and pointer: an entry with no layer is about the effective value and fits any layer's part.
 */
const PARTS: Readonly<Record<string, (layer: ConfigEntryReport["layer"], segments: readonly string[]) => boolean>> = {
	"pi.plugin-policy": (layer, [section, key]) =>
		layer !== "pi" &&
		section === "plugins" &&
		["ownFolder", "sources", "allowSources", "required", "deny"].includes(key ?? ""),
	"pi.plugin-state": (layer, [section, key]) =>
		layer !== "admin" && section === "plugins" && (key === "on" || key === "off"),
	"pi.plugin-sources": (layer, [section, key]) =>
		layer !== "admin" && section === "plugins" && (key === "sources" || key === "updateChecks"),
	"pi.things.policy-values": (_layer, [section, kind, field]) =>
		section === "kinds" && kind !== undefined && (field === undefined || field === "value" || field === "lock"),
	"pi.things.policy": (_layer, [section, kind, field]) =>
		section === "kinds" && kind !== undefined && (field === "make" || field === "allow" || field === "deny"),
};

/**
 * Whether `entry` lies in `reporter`'s part of `pi.json`. `pi.config` (the base) owns `/port`, `/host`, `/radius` and
 * every key the schemas drop: what no other reporter's part holds.
 */
export function reporterOwns(reporter: string, entry: ConfigEntryReport): boolean {
	return ownsPointer(reporter, entry.layer, segmentsOf(entry.at));
}

/** Whether the pointer `segments` of `layer` (none: the effective value) lies in `reporter`'s part of `pi.json`. */
export function ownsPointer(reporter: string, layer: ConfigEntryReport["layer"], segments: readonly string[]): boolean {
	if (reporter !== PI_CONFIG_REPORTER) return PARTS[reporter]?.(layer, segments) ?? false;
	return !Object.values(PARTS).some((owns) => owns(layer, segments));
}

/** A key as a JSON pointer segment. */
function escaped(key: string): string {
	return key.replaceAll("~", "~0").replaceAll("/", "~1");
}
