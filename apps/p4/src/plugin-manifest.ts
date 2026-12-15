// The reader of a plugin's manifest (`plugin.json`) and of the name its maker (`plugin.ts`) declares, the rules both
// are judged by (plugins.md §1, "The manifest"): what the selection, the scaffold and `p4 plugin check` share. The
// files' bytes come from the shared reader (`plugin-files.ts`), bounded there; this module judges their text.

import { MANIFEST_BOUNDS, type PluginManifest, type PluginName, type PluginOrigin } from "@earendil-works/p4/v1";
import { pluginNameProblem } from "./api/v1/shared/plugin.ts";

/** A manifest's text as read: its manifest with warnings, or why it is refused and the name it says, if any. */
export type ManifestRead =
	| { readonly kind: "read"; readonly manifest: PluginManifest; readonly warnings: readonly string[] }
	| { readonly kind: "refused"; readonly error: string; readonly name: PluginName | undefined };

/** What the name check of a maker found: the name it declares, or why it isn't judged. */
export type MakerName =
	| { readonly kind: "name"; readonly name: string }
	| { readonly kind: "declined"; readonly why: string };

/**
 * `plugin.json`'s text read (a trust boundary: the file is anyone's): its manifest with defaults applied and its
 * warnings, or why it is refused. The name is judged first and answered even when another field is refused, so the
 * selection's name rules judge before the other fields'. A shipped plugin (`origin` `"earendil"`) takes p4's version.
 */
export function readManifest(text: string, origin: PluginOrigin, p4Version: string): ManifestRead {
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
	if (nameProblem !== undefined) return refused(`name: ${JSON.stringify(name)}: ${nameProblem}`, undefined);
	// The check above made it a plugin name.
	const pluginName = name as PluginName;
	const warnings: string[] = [];
	const read = readFields(fields, origin, p4Version, warnings);
	if (read.kind === "refused") return refused(read.error, pluginName);
	for (const key of Object.keys(fields))
		if (!KNOWN_FIELDS.has(key)) warnings.push(`unknown field ${JSON.stringify(key)}`);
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
	"default",
]);

/** A manifest's refusal: its text (`plugin.json: <why>`) and the name it says, if it says one. */
function refused(why: string, name: PluginName | undefined): ManifestRead {
	return { kind: "refused", error: `plugin.json: ${why}`, name };
}

/** The fields but the name, each checked against its bound; the first refused field's error. */
function readFields(
	fields: Readonly<Record<string, unknown>>,
	origin: PluginOrigin,
	p4Version: string,
	warnings: string[],
):
	| { readonly kind: "read"; readonly fields: Omit<PluginManifest, "name"> }
	| { readonly kind: "refused"; readonly error: string } {
	const version = versionOf(fields.version, origin, p4Version, warnings);
	if (version.kind === "refused") return version;
	const title = boundedText(fields.title, "title", MANIFEST_BOUNDS.title);
	if (title.kind === "refused") return title;
	const description = boundedText(fields.description, "description", MANIFEST_BOUNDS.description);
	if (description.kind === "refused") return description;
	const icon = iconOf(fields.icon, warnings);
	if (icon.kind === "refused") return icon;
	const requires = requiresOf(fields.requires);
	if (requires.kind === "refused") return requires;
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
			default: fallback.value,
		},
	};
}

/** A field's value, or why it is refused. */
type Field<T> = { readonly kind: "value"; readonly value: T } | { readonly kind: "refused"; readonly error: string };

/** The version: required outside the shipped plugins (at most 256 characters), p4's in them (a written one warns). */
function versionOf(value: unknown, origin: PluginOrigin, p4Version: string, warnings: string[]): Field<string> {
	if (origin === "earendil") {
		if (value !== undefined) warnings.push("version: a shipped plugin's version is p4's; leave it out");
		return { kind: "value", value: p4Version };
	}
	if (value === undefined)
		return { kind: "refused", error: "version: missing (every plugin outside Pi's own has one)" };
	return boundedText(value, "version", MANIFEST_BOUNDS.version);
}

/** A required text field of at least one and at most `max` characters. */
function boundedText(value: unknown, field: string, max: number): Field<string> {
	if (value === undefined) return { kind: "refused", error: `${field}: missing` };
	if (typeof value !== "string") return { kind: "refused", error: `${field}: not a string` };
	if (value.trim() === "") return { kind: "refused", error: `${field}: empty` };
	if (value.length > max) return { kind: "refused", error: `${field}: longer than ${max} characters` };
	return { kind: "value", value };
}

/** The icon: a name of p4's set; an unknown name warns and shows the default icon (`null`). */
function iconOf(value: unknown, warnings: string[]): Field<string | null> {
	if (value === undefined) return { kind: "value", value: null };
	if (typeof value !== "string") return { kind: "refused", error: "icon: not a string" };
	if (PLUGIN_ICONS.has(value)) return { kind: "value", value };
	warnings.push(`icon: ${JSON.stringify(value.slice(0, 64))} is no icon of p4's set; the default icon shows`);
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
		if (problem !== undefined) return { kind: "refused", error: `requires: ${JSON.stringify(name)}: ${problem}` };
		if (names.has(name)) return { kind: "refused", error: `requires: ${JSON.stringify(name)} twice` };
		names.add(name);
	}
	// Each was checked above to be a plugin name.
	return { kind: "value", value: [...names] as PluginName[] };
}

/** Whether the plugin is on unless switched: `"on"` (the default) or `"off"`. */
function defaultOf(value: unknown): Field<"on" | "off"> {
	if (value === undefined || value === "on") return { kind: "value", value: "on" };
	if (value === "off") return { kind: "value", value: "off" };
	return { kind: "refused", error: 'default: neither "on" nor "off"' };
}

/**
 * The name a maker declares (rule 6), or why it isn't judged. Complete `/* … *\/` spans and `//` lines are removed
 * first (a `/*` left open declines); then exactly one `export const <identifier> = plugin("<name>")` must remain, with
 * no other `plugin(` call. Whitespace and newlines are free between the tokens, a comma may end the call and the
 * semicolon is optional: `npm run format` splits a long declaration over lines, and that is the same declaration.
 */
export function pluginTsName(text: string): MakerName {
	let code = "";
	for (let at = 0; at < text.length; ) {
		const open = text.indexOf("/*", at);
		if (open === -1) {
			code += text.slice(at);
			break;
		}
		const close = text.indexOf("*/", open + 2);
		if (close === -1) return { kind: "declined", why: "a comment is left open" };
		code += text.slice(at, open);
		at = close + 2;
	}
	code = code
		.split("\n")
		.filter((line) => !LINE_COMMENT.test(line))
		.join("\n");
	const calls = code.match(PLUGIN_CALL)?.length ?? 0;
	const declarations = [...code.matchAll(DECLARATION)];
	if (declarations.length === 0) return { kind: "declined", why: 'no export const … = plugin("…")' };
	if (declarations.length > 1 || calls > 1) return { kind: "declined", why: "more than one plugin(…) call" };
	return { kind: "name", name: declarations[0]![1]! };
}

/** A line that is a `//` comment. */
const LINE_COMMENT = /^\s*\/\//;

/** A call of `plugin(`. */
const PLUGIN_CALL = /\bplugin\(/g;

/** The one declaration: `export const <identifier> = plugin("<name>")`, the name one double-quoted string on one line. */
const DECLARATION = /(?<![\w$])export\s+const\s+[A-Za-z_$][\w$]*\s*=\s*plugin\(\s*"([^"\\\n]+)"\s*,?\s*\)/g;

/** Whether `name` is reserved for Pi's shipped plugins: `earendil`, or under `pi` or `earendil`. */
export function reservedName(name: PluginName): boolean {
	const first = name.split(".")[0];
	return first === "pi" || first === "earendil";
}

/**
 * p4's icon set by Material name: the icons `/v1/web` exports (`HowToVoteIcon` is `how_to_vote`), the only ones a page
 * draws. A manifest naming another warns and shows the default icon.
 */
export const PLUGIN_ICONS: ReadonlySet<string> = new Set([
	"add",
	"apps",
	"archive",
	"arrow_back",
	"arrow_downward",
	"arrow_upward",
	"auto_awesome",
	"build",
	"calendar_month",
	"chat_bubble",
	"check",
	"chevron_left",
	"chevron_right",
	"close",
	"close_small",
	"cloud",
	"code",
	"compress",
	"computer",
	"data_object",
	"delete",
	"description",
	"dock_to_right",
	"download",
	"draft",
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
	"info",
	"keyboard_arrow_down",
	"keyboard",
	"key",
	"lan",
	"layers",
	"link",
	"lock",
	"logout",
	"menu",
	"more_horiz",
	"move_up",
	"person_add",
	"person",
	"person_remove",
	"refresh",
	"reply",
	"restart_alt",
	"search",
	"settings",
	"shapes",
	"smart_toy",
	"steps",
	"stop_circle",
	"terminal",
	"unarchive",
	"upload_file",
	"visibility",
	"visibility_off",
	"warning",
]);
