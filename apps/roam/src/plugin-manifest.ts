// The reader of a plugin's manifest (`plugin.json`) and of the name its maker (`plugin.ts`) declares, the rules both
// are judged by (plugins.md §1, "The manifest"): what the selection, the scaffold and `pi-roam plugin check` share. The
// files' bytes come from the shared reader (`plugin-files.ts`), bounded there; this module judges their text.

import {
	MANIFEST_BOUNDS,
	type PluginManifest,
	type PluginName,
	type PluginOrigin,
	type RequirementSource,
} from "@earendil-works/pi-roam/v1";
import { arr, map, obj, oneOf, opt, type Schema, str } from "@earendil-works/pi-schema";
import semver from "semver";
import { kebabPart, pluginNameProblem } from "./api/v1/shared/plugin.ts";
import { fixedSource, parseSource, requestOf } from "./plugin-sources/source.ts";

/**
 * A manifest with all it says: `PluginManifest`, whose shape plugins store, and where plugins of `requires` come from, in
 * the file's order; absent when it says none.
 */
export type FullManifest = PluginManifest & { readonly requiresFrom?: readonly RequirementSource[] };

/** `manifest` as a row shows it: what `PluginManifest` has (`PluginRows.requiresFrom` answers the rest). */
export function shownManifest({ requiresFrom: _requiresFrom, ...manifest }: FullManifest): PluginManifest {
	return manifest;
}

/** A manifest's text as read: its manifest with warnings, or why it is refused and the name it says, if any. */
export type ManifestRead =
	| { readonly kind: "read"; readonly manifest: FullManifest; readonly warnings: readonly string[] }
	| { readonly kind: "refused"; readonly error: string; readonly name: PluginName | undefined };

/** What the name check of a maker found: the name it declares, or why it isn't judged. */
export type MakerName =
	| { readonly kind: "name"; readonly name: string }
	| { readonly kind: "declined"; readonly why: string };

/**
 * `plugin.json`'s text read (a trust boundary: the file is anyone's): its manifest with defaults applied and its
 * warnings, or why it is refused. The name is judged first and answered even when another field is refused, so the
 * selection's name rules judge before the other fields'. A shipped plugin (`origin` `"earendil"`) takes Pi Roam's
 * version.
 */
export function readManifest(text: string, origin: PluginOrigin, piRoamVersion: string): ManifestRead {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		return refused(`not JSON (${(error as Error).message})`, undefined);
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
		return refused("not an object", undefined);
	const fields = parsed as Readonly<Record<string, unknown>>;
	const name = fields.name;
	if (name === undefined) return refused("name: missing", undefined);
	if (typeof name !== "string") return refused("name: not a string", undefined);
	const nameProblem = pluginNameProblem(name);
	if (nameProblem !== undefined) return refused(`name: ${quoted(name)}: ${nameProblem}`, undefined);
	// The check above made it a plugin name.
	const pluginName = name as PluginName;
	const warnings: string[] = [];
	const read = readFields(fields, origin, piRoamVersion, warnings);
	if (read.kind === "refused") return refused(read.error, pluginName);
	for (const key of Object.keys(fields)) if (!KNOWN_FIELDS.has(key)) warnings.push(`unknown field ${quoted(key)}`);
	if (fields.$schema !== undefined && typeof fields.$schema !== "string") warnings.push("$schema: not a string");
	return { kind: "read", manifest: { name: pluginName, ...read.fields }, warnings };
}

/** The fields a manifest may hold; any other is a warning, never a refusal. */
const KNOWN_FIELDS: ReadonlySet<string> = new Set([
	"$schema",
	"name",
	"version",
	"title",
	"description",
	"icon",
	"requires",
	"requiresFrom",
	"default",
]);

/**
 * A value of a plugin's files echoed in a problem or warning (a name, a `requires` entry, an icon, an unknown field, the
 * maker's literal): JSON-quoted, cut to the name bound (`MANIFEST_BOUNDS.name`) with "…", so a row's text stays bounded.
 */
export function quoted(value: string): string {
	return JSON.stringify(value.length > MANIFEST_BOUNDS.name ? `${value.slice(0, MANIFEST_BOUNDS.name)}…` : value);
}

/** A manifest's refusal: its text (`plugin.json: <why>`) and the name it says, if it says one. */
function refused(why: string, name: PluginName | undefined): ManifestRead {
	return { kind: "refused", error: `plugin.json: ${why}`, name };
}

/** The fields but the name, each checked against its bound; the first refused field's error. */
function readFields(
	fields: Readonly<Record<string, unknown>>,
	origin: PluginOrigin,
	piRoamVersion: string,
	warnings: string[],
):
	| { readonly kind: "read"; readonly fields: Omit<FullManifest, "name"> }
	| { readonly kind: "refused"; readonly error: string } {
	const version = versionOf(fields.version, origin, piRoamVersion, warnings);
	if (version.kind === "refused") return version;
	const title = boundedText(fields.title, "title", MANIFEST_BOUNDS.title);
	if (title.kind === "refused") return title;
	const description = boundedText(fields.description, "description", MANIFEST_BOUNDS.description);
	if (description.kind === "refused") return description;
	const icon = iconOf(fields.icon, warnings);
	if (icon.kind === "refused") return icon;
	const requires = requiresOf(fields.requires);
	if (requires.kind === "refused") return requires;
	const requiresFrom = requiresFromOf(fields.requiresFrom, requires.value, warnings);
	if (requiresFrom.kind === "refused") return requiresFrom;
	const fallback = defaultOf(fields.default);
	if (fallback.kind === "refused") return fallback;
	return {
		kind: "read",
		fields: {
			version: version.value,
			title: title.value,
			description: description.value,
			icon: icon.value,
			requires: requires.value,
			...(requiresFrom.value.length === 0 ? {} : { requiresFrom: requiresFrom.value }),
			default: fallback.value,
		},
	};
}

/** A field's value, or why it is refused. */
type Field<T> = { readonly kind: "value"; readonly value: T } | { readonly kind: "refused"; readonly error: string };

/**
 * The version: required outside the shipped plugins (at most 256 characters), Pi Roam's in them (a written one warns).
 */
function versionOf(value: unknown, origin: PluginOrigin, piRoamVersion: string, warnings: string[]): Field<string> {
	if (origin === "earendil") {
		if (value !== undefined) warnings.push("version: a shipped plugin's version is Pi Roam's; leave it out");
		return { kind: "value", value: piRoamVersion };
	}
	if (value === undefined)
		return { kind: "refused", error: "version: missing (every plugin outside Pi Roam's own has one)" };
	return boundedText(value, "version", MANIFEST_BOUNDS.version);
}

/**
 * A required text field of at least one and at most `max` characters, counted as code points (as JSON Schema's
 * `maxLength` counts them, so the published schema says the same).
 */
function boundedText(value: unknown, field: string, max: number): Field<string> {
	if (value === undefined) return { kind: "refused", error: `${field}: missing` };
	if (typeof value !== "string") return { kind: "refused", error: `${field}: not a string` };
	if (value.trim() === "") return { kind: "refused", error: `${field}: empty` };
	if (codePoints(value) > max) return { kind: "refused", error: `${field}: longer than ${max} characters` };
	return { kind: "value", value };
}

/** How many code points `text` holds: a character outside the Basic Multilingual Plane counts once. */
function codePoints(text: string): number {
	let count = 0;
	for (const _ of text) count++;
	return count;
}

/** The icon: a name of Pi Roam's set; an unknown name warns and shows the default icon (`null`). */
function iconOf(value: unknown, warnings: string[]): Field<string | null> {
	if (value === undefined) return { kind: "value", value: null };
	if (typeof value !== "string") return { kind: "refused", error: "icon: not a string" };
	if (PLUGIN_ICONS.has(value)) return { kind: "value", value };
	warnings.push(`icon: ${quoted(value)} is no icon of Pi Roam's set; the default icon shows`);
	return { kind: "value", value: null };
}

/** The plugins it requires: plugin names, none twice. */
function requiresOf(value: unknown): Field<PluginName[]> {
	if (value === undefined) return { kind: "value", value: [] };
	if (!Array.isArray(value)) return { kind: "refused", error: "requires: not a list of plugin names" };
	const names = new Set<string>();
	for (const name of value) {
		if (typeof name !== "string") return { kind: "refused", error: "requires: not a list of plugin names" };
		const problem = pluginNameProblem(name);
		if (problem !== undefined) return { kind: "refused", error: `requires: ${quoted(name)}: ${problem}` };
		if (names.has(name)) return { kind: "refused", error: `requires: ${quoted(name)} twice` };
		names.add(name);
	}
	// Each was checked above to be a plugin name.
	return { kind: "value", value: [...names] as PluginName[] };
}

/**
 * Where the plugins of `requires` come from: an object of `{ source, atLeast? }` by plugin name, each name one of
 * `requires`, each source an npm package or a git repository (a folder is the author's own machine's) without a version
 * (`fixedSource`), kept as its lossless request; an entry's unknown field warns. A source's text is never quoted: it
 * may hold a credential.
 */
function requiresFromOf(
	value: unknown,
	requires: readonly PluginName[],
	warnings: string[],
): Field<RequirementSource[]> {
	if (value === undefined) return { kind: "value", value: [] };
	const refused = (why: string) => ({ kind: "refused", error: `requiresFrom: ${why}` }) as const;
	if (typeof value !== "object" || value === null || Array.isArray(value))
		return refused("not an object of sources by plugin name");
	const sources: RequirementSource[] = [];
	for (const [name, entry] of Object.entries(value) as [string, unknown][]) {
		const plugin = requires.find((each) => each === name);
		if (plugin === undefined) return refused(`${quoted(name)}: not in requires`);
		if (typeof entry !== "object" || entry === null || Array.isArray(entry))
			return refused(`${quoted(name)}: not { "source": …, "atLeast": … }`);
		const { source, atLeast, ...others } = entry as Readonly<Record<string, unknown>>;
		const spec = typeof source === "string" ? parseSource(source, undefined) : undefined;
		if (typeof source !== "string" || spec === undefined || spec.kind === "refused")
			return refused(`${quoted(name)}: source: write npm:<package>, git:<host>/<path> or a git URL`);
		const fixed = fixedSource(source, spec);
		if (fixed !== undefined) return refused(`${quoted(name)}: source: ${fixed}`);
		if (atLeast !== undefined && (typeof atLeast !== "string" || semver.valid(atLeast) !== atLeast))
			return refused(`${quoted(name)}: atLeast: not a full version (1.2.0)`);
		for (const key of Object.keys(others))
			warnings.push(`requiresFrom: ${quoted(name)}: unknown field ${quoted(key)}`);
		sources.push({ plugin, source: requestOf(spec), ...(atLeast === undefined ? {} : { atLeast }) });
	}
	return { kind: "value", value: sources };
}

/** Whether two manifests' sources of their required plugins are the same, in the same order. */
export function sameRequiresFrom(x: readonly RequirementSource[], y: readonly RequirementSource[]): boolean {
	return (
		x.length === y.length &&
		x.every(({ plugin, source, atLeast }, at) => {
			const other = y[at];
			return other?.plugin === plugin && other.source === source && other.atLeast === atLeast;
		})
	);
}

/** Whether the plugin is on unless switched: `"on"` (the default) or `"off"`. */
function defaultOf(value: unknown): Field<"on" | "off"> {
	if (value === undefined || value === "on") return { kind: "value", value: "on" };
	if (value === "off") return { kind: "value", value: "off" };
	return { kind: "refused", error: 'default: neither "on" nor "off"' };
}

/**
 * The name a maker declares (rule 6), or why it isn't judged. The text is read as tokens: comments (`//` to the line's
 * end, `/* … *\/`) separate tokens and are dropped, a string or template is one token. Exactly one
 * `export const <identifier> = plugin("<name>")` must be there and no other `plugin(` call: whitespace, newlines and
 * comments are free between the tokens, a comma may end the call and the semicolon is optional (`npm run format`
 * splits a long declaration over lines, and that is the same declaration). The name is one double-quoted string on one
 * line. What can't be read for certain declines: a comment or string left open, a `plugin(` call inside a string or
 * template, a template with a substitution (`$` and `{`), a slash outside a comment or string (a regular expression's
 * text would read as code).
 */
export function pluginTsName(text: string): MakerName {
	const tokens = tokensOf(text);
	if (tokens.kind === "declined") return tokens;
	let calls = 0;
	const names: string[] = [];
	tokens.tokens.forEach((token, at) => {
		if (token.kind === "word" && token.text === "plugin" && isCall(tokens.tokens[at + 1])) calls++;
		const name = declaredAt(tokens.tokens, at);
		if (name !== undefined) names.push(name);
	});
	if (names.length === 0) return { kind: "declined", why: 'no export const … = plugin("…")' };
	if (names.length > 1 || calls > 1) return { kind: "declined", why: "more than one plugin(…) call" };
	return { kind: "name", name: names[0]! };
}

/** A token of a maker: a word (an identifier or keyword), a string or template (its source, quotes included), or a mark. */
type Token =
	| { readonly kind: "word"; readonly text: string }
	| { readonly kind: "string"; readonly text: string }
	| { readonly kind: "mark"; readonly text: string };

/** An identifier or keyword: JavaScript's identifier characters. */
const WORD = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy;

/** A `plugin(` call as text: the same whitespace rule as a call in code. */
const CALL_IN_TEXT = /(?<![\p{ID_Continue}$])plugin\s*[(<]/u;

/** A line's end as JavaScript reads one: LF, CR (CRLF's too), U+2028 or U+2029. */
const LINE_END = /[\n\r\u2028\u2029]/g;

/** `text`'s tokens, or why they can't be read for certain. */
function tokensOf(
	text: string,
):
	| { readonly kind: "tokens"; readonly tokens: readonly Token[] }
	| { readonly kind: "declined"; readonly why: string } {
	const tokens: Token[] = [];
	let at = 0;
	while (at < text.length) {
		const char = text[at]!;
		if (/\s/u.test(char)) at++;
		else if (text.startsWith("//", at)) {
			LINE_END.lastIndex = at;
			at = LINE_END.exec(text) === null ? text.length : LINE_END.lastIndex;
		} else if (text.startsWith("/*", at)) {
			const end = text.indexOf("*/", at + 2);
			if (end === -1) return { kind: "declined", why: "a comment is left open" };
			at = end + 2;
		} else if (char === '"' || char === "'" || char === "`") {
			const end = stringEnd(text, at);
			if (end === -1) return { kind: "declined", why: "a string is left open" };
			const source = text.slice(at, end);
			if (CALL_IN_TEXT.test(source)) return { kind: "declined", why: "a plugin(…) call inside a string" };
			if (char === "`" && source.includes("${")) return { kind: "declined", why: "a template with a substitution" };
			tokens.push({ kind: "string", text: source });
			at = end;
		} else if (char === "/") {
			// A slash that opens no comment starts a regular expression or divides: neither is a maker's, and a regular
			// expression's text would read as code.
			return { kind: "declined", why: "a regular expression or a division" };
		} else {
			WORD.lastIndex = at;
			const word = WORD.exec(text);
			if (word === null) {
				tokens.push({ kind: "mark", text: char });
				at++;
			} else {
				tokens.push({ kind: "word", text: word[0] });
				at += word[0].length;
			}
		}
	}
	return { kind: "tokens", tokens };
}

/** Where the string or template starting at `start` ends (past its closing quote); -1 if it is left open. */
function stringEnd(text: string, start: number): number {
	const quote = text[start];
	for (let at = start + 1; at < text.length; at++) {
		const char = text[at];
		if (char === "\\") at++;
		else if (char === quote) return at + 1;
		else if ((char === "\n" || char === "\r") && quote !== "`") return -1;
	}
	return -1;
}

/** Whether `next` makes the `plugin` before it a call: `(`, or `<` of a call with type arguments. */
function isCall(next: Token | undefined): boolean {
	return next?.kind === "mark" && (next.text === "(" || next.text === "<");
}

/** A double-quoted name on one line, without escapes. */
const NAME_STRING = /^"([^"\\\n]+)"$/;

/** The name of the declaration `export const <identifier> = plugin("<name>"[,])` starting at token `at`, if one does. */
function declaredAt(tokens: readonly Token[], at: number): string | undefined {
	const is = (offset: number, kind: Token["kind"], text?: string) => {
		const token = tokens[at + offset];
		return token?.kind === kind && (text === undefined || token.text === text);
	};
	if (!(is(0, "word", "export") && is(1, "word", "const") && is(2, "word") && is(3, "mark", "="))) return undefined;
	if (!(is(4, "word", "plugin") && is(5, "mark", "(") && is(6, "string"))) return undefined;
	const close = is(7, "mark", ",") ? 8 : 7;
	if (!is(close, "mark", ")")) return undefined;
	return NAME_STRING.exec(tokens[at + 6]!.text)?.[1];
}

/** Whether `name` is reserved for Pi Roam's shipped plugins: `earendil`, or under `pi` or `earendil`. */
export function reservedName(name: PluginName): boolean {
	const first = name.split(".")[0];
	return first === "pi" || first === "earendil";
}

/**
 * Pi Roam's icon set by Material name: the icons `/v1/web` exports (`HowToVoteIcon` is `how_to_vote`), the only ones a
 * page draws. A manifest naming another warns and shows the default icon.
 */
export const PLUGIN_ICONS: ReadonlySet<string> = new Set([
	"add",
	"add_to_home_screen",
	"apps",
	"archive",
	"arrow_back",
	"arrow_downward",
	"arrow_upward",
	"auto_awesome",
	"bolt",
	"build",
	"calendar_month",
	"call_split",
	"chat_bubble",
	"check",
	"chevron_left",
	"chevron_right",
	"close",
	"close_small",
	"cloud",
	"cloud_off",
	"cloud_sync",
	"code",
	"compress",
	"computer",
	"data_object",
	"delete",
	"description",
	"dock_to_right",
	"download",
	"draft",
	"draw",
	"edit",
	"edit_square",
	"error",
	"expand_less",
	"expand_more",
	"folder",
	"folder_open",
	"forum",
	"group",
	"history",
	"home",
	"how_to_vote",
	"image",
	"inbox",
	"info",
	"ink_eraser",
	"keep",
	"keep_off",
	"keyboard_arrow_down",
	"keyboard_command_key",
	"keyboard",
	"key",
	"lan",
	"layers",
	"link",
	"lock",
	"logout",
	"memory",
	"menu_book",
	"menu",
	"monitoring",
	"more_horiz",
	"move_up",
	"neurology",
	"open_in_full",
	"open_in_new",
	"person_add",
	"person",
	"person_remove",
	"plug_connect",
	"policy",
	"public",
	"published_with_changes",
	"redo",
	"refresh",
	"reply",
	"restart_alt",
	"search",
	"settings_ethernet",
	"settings",
	"shapes",
	"smart_toy",
	"steps",
	"stop_circle",
	"subdirectory_arrow_right",
	"task_alt",
	"terminal",
	"title",
	"unarchive",
	"undo",
	"upload_file",
	"view_agenda",
	"view_column_2",
	"visibility",
	"visibility_off",
	"warning",
]);

/** A plugin name as `pluginNameProblem` takes one: dot-separated kebab-case parts, not `pi`, nothing under `mcp`. */
const NAME_PATTERN = `^(?!pi$)(?!mcp(\\.|$))${kebabPart()}(\\.${kebabPart()})*$`;

/** A required text of at most `max` characters with something besides white space in it. */
function textField(max: number, description: string): Schema<string> {
	return str({ minLength: 1, maxLength: max, pattern: "\\S", description });
}

/** A git or npm source as an install takes one, by how it starts: an editor's check, the reader parses the whole. */
const REMOTE_SOURCE_PATTERN = "^(npm:|git:|https://|ssh://|[^/\\\\@:\\s]+@[^/\\\\@:\\s]+:)";

/** A version as `atLeast` takes one: semver's three numbers and its prerelease, without build metadata. */
const VERSION_PATTERN = "^(0|[1-9]\\d*)(\\.(0|[1-9]\\d*)){2}(-[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$";

/**
 * `plugin.json` as written, before defaults: what the reader reads with no warning, for the published
 * `pi-roam-plugin.schema.json` (`scripts/generate-schemas.ts`), so an editor flags what Pi Roam refuses or warns on.
 * What it can't say, since it doesn't know where the file sits: `version` is required outside Pi Roam's shipped plugins
 * and left out in them, and a name under `pi` or `earendil` is refused outside them (`reservedName`); nor does it bound
 * the file's bytes (`MANIFEST_BOUNDS.file`), hold `requiresFrom`'s names to those of `requires`, or parse a source.
 */
export const PluginManifestFile = obj({
	name: str({
		maxLength: MANIFEST_BOUNDS.name,
		pattern: NAME_PATTERN,
		description: "The plugin's name: its identity, which every name it makes starts with (acme.polls).",
	}),
	version: opt(
		textField(
			MANIFEST_BOUNDS.version,
			"Required outside Pi Roam's shipped plugins; a shipped plugin's version is Pi Roam's.",
		),
	),
	title: textField(MANIFEST_BOUNDS.title, "The plugin's title, as the Plugins page shows it."),
	description: textField(MANIFEST_BOUNDS.description, "One or two sentences: the plugin's summary."),
	icon: opt(oneOf([...PLUGIN_ICONS].sort(), { description: "A Material name of Pi Roam's icon set." })),
	requires: opt(
		arr(str({ maxLength: MANIFEST_BOUNDS.name, pattern: NAME_PATTERN }), {
			uniqueItems: true,
			description: "The plugins it can't work without.",
		}),
	),
	requiresFrom: opt({
		...map(
			obj({
				source: str({
					pattern: REMOTE_SOURCE_PATTERN,
					description:
						"Its npm package or git repository, without a version (npm:@acme/votes, git:github.com/acme/votes, or a branch: git:github.com/acme/votes@next).",
				}),
				atLeast: opt(
					str({ pattern: VERSION_PATTERN, description: "The lowest version of it that will do (1.2.0)." }),
				),
			}),
			{
				description:
					"Where plugins of `requires` come from, by name: an install brings one that isn't there, and updates one older than `atLeast`.",
			},
		),
		propertyNames: { maxLength: MANIFEST_BOUNDS.name, pattern: NAME_PATTERN },
	}),
	default: opt(oneOf(["on", "off"], { description: "Whether it is on until switched (on unless said)." })),
});
