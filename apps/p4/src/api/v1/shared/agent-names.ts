// Declared names as a session's agent reads them (target §6, "Names"): a kind's, workspace kind's, interface's or
// contract's name in agent form, `.` written `__` and `-` written `_` (`pi.environments.this-device` is
// `pi__environments__this_device`), and a tool on it `<agent form>__<verb>`. Names are kebab case starting with a letter
// (`plugin()` refuses others at declaration), so an agent form is a JS identifier a code-mode script calls as it is, and
// it reads back: `__` as `.`, a single `_` as `-`. Nothing p4 stores holds an agent form: the harness converts at its
// boundary, a tool's arguments and answers. In `/v1` (not only the worker's) because a tool card on the page is keyed
// by its tool's name.

import type { KindName } from "./ids.ts";

/** A declared name as agents read it: "." written "__", "-" written "_". */
export function agentKind(name: string): string {
	return name.replaceAll(".", "__").replaceAll("-", "_");
}

/** One part of a declared name (or a verb) in agent form: words of `[a-z0-9]` joined by single `_`, a letter first. */
const PART = "[a-z][a-z0-9]*(?:_[a-z0-9]+)*";

/** A verb in agent form. */
const AGENT_PART = new RegExp(`^${PART}$`);

/** A declared name in agent form: at least two parts (the plugin's and the short name) joined by `__`. */
const AGENT_FORM = new RegExp(`^${PART}(?:__${PART})+$`);

/** The declared name an agent form reads back to; `undefined` for a text no declared name gives (a model's typo). */
export function kindOfAgent(form: string): KindName | undefined {
	if (!AGENT_FORM.test(form)) return undefined;
	// The grammar is that of declared names (`plugin()`'s kebab parts, at least the plugin's and the short name).
	return form.replaceAll("__", ".").replaceAll("_", "-") as KindName;
}

/** The name tool `verb` (kebab case) on `name` is installed under: `<agentKind(name)>__<verb, "-" written "_">`. */
export function agentTool(name: string, verb: string): string {
	return `${agentKind(name)}__${verb.replaceAll("-", "_")}`;
}

/** A tool name split back into the declared name and the verb (at its last `__`); `undefined` when it isn't one. */
export function toolOfAgent(tool: string): { readonly name: string; readonly verb: string } | undefined {
	const at = tool.lastIndexOf("__");
	if (at < 0) return undefined;
	const name = kindOfAgent(tool.slice(0, at));
	const verb = tool.slice(at + 2);
	if (name === undefined || !AGENT_PART.test(verb)) return undefined;
	return { name, verb: verb.replaceAll("_", "-") };
}
