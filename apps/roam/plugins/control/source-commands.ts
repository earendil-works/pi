// `pi-roam plugin install|remove|update|retry|check-updates|sources` on the server: the control plugin's
// `ServerCommands` over `pi.control.sources`, the owner's alone over the data directory's socket. Each command's
// arguments are checked at that trust boundary; a change answers with its lines and whether it failed (`sourceAnswer`,
// naming `pi-roam restart`). A source a change names is its key, its label as `pi-roam plugin sources` prints it, or
// what was written to add it (a folder relative to the command's working folder): each read to its key here.

import {
	arr,
	bool,
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	type JsonValue,
	lit,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	PluginName,
	type PluginSourceKey,
	type Schema,
	type Static,
	type StoreSelf,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { type PluginSources, ServerCommands, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { sourceAnswer, sourceRowLines } from "./answer.ts";
import { previewV1, updateV1 } from "./answers-v1.ts";
import { type InstallAnswer, SOURCE_TEXT, type SourceRow, type SourcesChanged } from "./contract.ts";
import { controlPlugin } from "./plugin.ts";
import { SourcesObject } from "./sources-object.ts";

/** A lookup's arguments: the source as written, a relative folder from `base` (the command's working folder). */
const LookUpArgs = obj({ source: SOURCE_TEXT, base: opt(SOURCE_TEXT) });

/** A declined lookup's arguments: its ticket, whose copy goes at once. */
const CancelArgs = obj({ ticket: str({ max: 64 }) });

/** An install's arguments: a looked-up ticket (the person said yes), or a source installed without asking (`--yes`). */
const InstallArgs = union([
	obj({ kind: lit("ticket"), ticket: str({ max: 64 }), turnOn: arr(PluginName) }),
	obj({ kind: lit("source"), source: SOURCE_TEXT, base: opt(SOURCE_TEXT), turnOn: arr(PluginName) }),
]);

/** A command's arguments naming one source as people write it, a relative folder from `base`. */
const SourceArgs = obj({ source: SOURCE_TEXT, base: opt(SOURCE_TEXT) });

/** A removal's arguments; `ask`: the command asks the person first where other plugins need its own. */
const RemoveArgs = obj({ source: SOURCE_TEXT, base: opt(SOURCE_TEXT), ask: opt(bool()) });

/**
 * An update's arguments: one source, or every source with an update (none given). `may`: `ask` where the command shows
 * the preview of one that needs a yes, `yes` where the person gave it already (`--yes`); neither (a command from before
 * updates brought anything along, a script): such a one is left, saying why.
 */
const UpdateArgs = obj({ source: opt(SOURCE_TEXT), base: opt(SOURCE_TEXT), may: opt(oneOf("ask", "yes")) });

/** What `pi-roam restart` is to a change's lines: what applies a restart it needs. */
const RESTART_BY = "pi-roam restart";

/** Serves the plugin source commands on `host`, one object per command. */
export function serveSourceCommands(host: FacetHost<PiRoamPrincipal>): void {
	const lookUp = (sources: Sources, args: JsonValue | undefined, ctx: Context) => {
		const { source, base } = checked(LookUpArgs, args);
		return sources.lookUp(base === undefined ? { source } : { source, base }, ctx);
	};
	command(host, "plugin-preview", async (sources, args, ctx) => json(await lookUp(sources, args, ctx)));
	// The lookup of a command from before installs brought anything along: it prints what comes with it as warnings.
	command(host, "plugin-look-up", async (sources, args, ctx) => json(previewV1(await lookUp(sources, args, ctx))));
	command(host, "plugin-cancel", async (sources, args, ctx) => {
		const { ticket } = checked(CancelArgs, args);
		return json(await sources.cancel({ ticket }, ctx));
	});
	command(host, "plugin-install", async (sources, args, ctx) => {
		const given = checked(InstallArgs, args);
		const answer =
			given.kind === "ticket"
				? await sources.install({ ticket: given.ticket, turnOn: given.turnOn }, ctx)
				: await sources.add(
						{
							source: given.source,
							turnOn: given.turnOn,
							...(given.base === undefined ? {} : { base: given.base }),
						},
						ctx,
					);
		return answered(answer);
	});
	command(host, "plugin-remove", async (sources, args, ctx, request) => {
		const { source: text, base, ask } = checked(RemoveArgs, args);
		const source = await keyOf(sources, request, text, base, ctx);
		const needed = ask === true ? await sources.neededBy({ source }, ctx) : [];
		if (needed.length === 0) return answered(await sources.removeSource({ source }, ctx));
		return json({ kind: "asks", lines: needed.map(({ plugin, requires }) => `${plugin} needs ${requires}`) });
	});
	command(host, "plugin-update", async (sources, args, ctx, request) => {
		const { source, base, may } = checked(UpdateArgs, args);
		const named = source === undefined ? {} : { source: await keyOf(sources, request, source, base, ctx) };
		const answer = await sources.update({ ...named, ...(may === "yes" ? { yes: true } : {}) }, ctx);
		// What it did as every change's answer, with its notes.
		if (answer.kind === "updated")
			return json({ ...answer.changed, notes: answer.notes, ...sourceAnswer(answer, RESTART_BY) });
		if (may === "ask") return json(answer);
		await sources.cancel({ ticket: answer.preview.ticket }, ctx);
		return answered(updateV1(answer, "run it in a terminal, or add --yes"));
	});
	command(host, "plugin-retry", async (sources, args, ctx, request) => {
		const { source, base } = checked(SourceArgs, args);
		return answered(await sources.retrySource({ source: await keyOf(sources, request, source, base, ctx) }, ctx));
	});
	command(host, "plugin-check-updates", async (sources, _args, ctx) => listed(await sources.checkUpdates({}, ctx)));
	command(host, "plugin-sources", async (sources, _args, ctx) => listed(await sources.list({}, ctx)));
}

/** The sources object as a command holds it. */
type Sources = ReturnType<typeof sourcesOf>;

/** `self`'s reference to the sources object. */
function sourcesOf(self: StoreSelf<PiRoamPrincipal>) {
	return self.get(SourcesObject, {});
}

/** The base's reading of a source's text: its key, or why it names no source. */
type Request = PluginSources["request"];

/** Contributes command `name` running `run` over the sources object (and the base's reading of a source's text). */
function command(
	host: FacetHost<PiRoamPrincipal>,
	name: string,
	run: (sources: Sources, args: JsonValue | undefined, context: Context, request: Request) => Promise<JsonValue>,
): void {
	contribute(host, controlPlugin.id(name), (self) => {
		const sources = sourcesOf(self);
		const runtime = self.registry(ServerRuntime);
		const request: Request = (text, base) => runtime.value.plugins.sources.request(text, base);
		self.contribute(ServerCommands, { name, run: (context, args) => run(sources, args, context, request) });
	});
}

/**
 * The key of the source `text` names: a listed source by its key or its label, else what `text` reads as (a relative
 * folder from `base`); a text naming no source refused with why. A key no source has is the change's to refuse.
 */
async function keyOf(
	sources: Sources,
	request: Request,
	text: string,
	base: string | undefined,
	context: Context,
): Promise<PluginSourceKey> {
	const listed = (await sources.list({}, context)).find((row) => row.source === text || row.label === text);
	if (listed !== undefined) return listed.source;
	const read = request(text, base);
	if (read.kind === "refused") throw invalid("args", `control: ${read.why}`);
	return read.source;
}

/** `args` as `schema` says, refused otherwise (a trust boundary: the command line's words, over the socket). */
function checked<S extends Schema>(schema: S, args: JsonValue | undefined): Static<S> {
	const wrong = checkValue(schema, args ?? {});
	if (wrong !== undefined) throw invalid("args", `control: ${wrong}`);
	// Checked against `schema` just now.
	return (args ?? {}) as Static<S>;
}

/** A change's answer with its lines and whether it failed, as the command prints it. */
function answered(answer: InstallAnswer | SourcesChanged): JsonValue {
	return json({ ...answer, ...sourceAnswer(answer, RESTART_BY) });
}

/** The rows as `pi-roam plugin sources --json` prints them, with the lines it prints otherwise. */
function listed(rows: readonly SourceRow[]): JsonValue {
	return json({ v: 1, sources: rows, lines: sourceRowLines(rows) });
}

/** `value` as the socket carries it: the schemas' values are JSON (their optional fields' `undefined` is TypeScript's). */
function json(value: unknown): JsonValue {
	return value as JsonValue;
}
