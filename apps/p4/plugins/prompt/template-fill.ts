// The prompt templates at a send on the session's worker (target §6, "Mentions"; §18, the prompt templates paragraph):
// the slash rewrite (`SlashRewrites`) of a said text starting with `/name`, as pi's `expandPromptTemplate`. The
// templates thing in effect (the nearest the agents hold) and its switches decide: with none, or none it may read, no
// template is used. The list of the location the conversation's tools work at (`TemplatesList`) is held for this send
// only, as the agents (its first look awaited, released when the call settles), kept to what the switches turn on,
// and the name looked up there; the template's file is read through the conversation's tools' environment at every
// send (a change on disk reaches the next one) and filled in (`template-args.ts`), replacing the whole text. A chip
// in the arguments moves to where the fill put it. No template of that name, no machine for the tools, a list the
// agents may not hold, or a file that can't be read: the text is sent as typed, as pi sends a name it doesn't know.

import {
	type Ctx,
	isChordError,
	type NativeWatchable,
	type P4Principal,
	type Reference,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import type { PlacedMention } from "@earendil-works/p4/v1/harness";
import type { Holding } from "@earendil-works/p4/v1/worker/harness";
import type { ExpandAt, Said, SlashRewrite, ToolsAt } from "@earendil-works/p4/v1/worker/mentions";
import { TemplatesKind } from "./contract.ts";
import { fillTemplate } from "./template-args.ts";
import { templateFile } from "./template-file.ts";
import { type Template, TemplatesList } from "./templates-list.ts";

/** A said text naming a template: `/`, the name, whitespace, then the arguments to the end (pi's pattern). */
const COMMAND = /^\/(\S+)(?:\s+([\s\S]*))?$/;

/** The slash rewrite filling in prompt templates, by the templates thing the agents hold in `held`. */
export function templateRewrite(held: NativeWatchable<Holding | undefined | null>): SlashRewrite {
	return async (said, at, ctx) => {
		const command = COMMAND.exec(said.text);
		if (command === null) return undefined;
		const args = command[2] ?? "";
		const argsAt = said.text.length - args.length;
		// A chip in the name makes no name a file has: not a template.
		if (said.mentions.some((mention) => mention.at < argsAt)) return undefined;
		const template = await templateAt(command[1]!, held, at, ctx);
		if (template === undefined) return undefined;
		const text = await template.env.readTextFile(template.path, ctx);
		if (!text.ok) return undefined;
		return filled(templateFile(text.value).body, args, argsAt, said.mentions);
	};
}

/** Template `name` as the session's agents may use it where the conversation of `at` works, with its tools' env. */
async function templateAt(
	name: string,
	held: NativeWatchable<Holding | undefined | null>,
	at: ExpandAt,
	ctx: Ctx<P4Principal>,
): Promise<(Template & { readonly env: ToolsAt["env"] }) | undefined> {
	// An `override` kind: the nearest held applies (held nearest last). The holding gives a kind's slot only things of
	// that kind: of its contract.
	const nearest = held.value?.things.get(TemplatesKind.name)?.at(-1)?.ref as
		| Reference<typeof TemplatesKind.contract>
		| undefined;
	const read = nearest === undefined ? undefined : withTicks(nearest, "read");
	if (read === undefined) return undefined;
	const switches = { user: read.user.value, project: read.project.value };
	const tools = await at.tools(ctx);
	if (tools === undefined) return undefined;
	const { machine, folder } = tools.location;
	const workspace = at.objects.here.info.value.workspace;
	let list: Reference<typeof TemplatesList>;
	try {
		list = await ctx.get(TemplatesList, { workspace, machine, folder });
	} catch (error) {
		// No Work on the machine: no templates there for the agents.
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
	const found = await until(list.templates, (value) => value.kind !== "reading", ctx);
	if (found.kind !== "found") return undefined;
	const template = found.templates.find((one) => one.name === name && switches[one.source]);
	return template === undefined ? undefined : { ...template, env: tools.env };
}

/**
 * `body` filled in from `args` (at `argsAt` in the said text), the said text's `mentions` (all in `args`) moved to
 * where the fill put their words, in the new text's order.
 */
function filled(body: string, args: string, argsAt: number, mentions: readonly PlacedMention[]): Said {
	const fill = fillTemplate(
		body,
		args,
		mentions.map(({ at, end }) => ({ at: at - argsAt, end: end - argsAt })),
	);
	const moved = mentions.map((mention, index) => {
		const at = fill.spans[index]!;
		return { ...mention, at, end: at + mention.end - mention.at };
	});
	return { text: fill.text, mentions: moved.sort((a, b) => a.at - b.at) };
}
