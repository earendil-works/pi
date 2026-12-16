// `p4 plugin install|remove|update|retry|check-updates|sources` on the server: the control plugin's `ServerCommands`
// over `pi.control.sources`, the owner's alone over the data directory's socket. Each command's arguments are checked
// at that trust boundary; a change answers with its lines and whether it failed (`sourceAnswer`, naming `p4 restart`).

import {
	arr,
	type Context,
	checkValue,
	contribute,
	type FacetHost,
	invalid,
	type JsonValue,
	lit,
	obj,
	opt,
	type P4Principal,
	PluginName,
	PluginSourceKey,
	type Schema,
	type Static,
	type StoreSelf,
	str,
	union,
} from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";
import { sourceAnswer, sourceRowLines } from "./answer.ts";
import { type InstallAnswer, SOURCE_TEXT, type SourceRow, type SourcesChanged } from "./contract.ts";
import { controlPlugin } from "./plugin.ts";
import { SourcesObject } from "./sources-object.ts";

/** A lookup's arguments: the source as written, a relative folder from `base` (the command's working folder). */
const LookUpArgs = obj({ source: SOURCE_TEXT, base: opt(SOURCE_TEXT) });

/** An install's arguments: a looked-up ticket (the person said yes), or a source installed without asking (`--yes`). */
const InstallArgs = union([
	obj({ kind: lit("ticket"), ticket: str({ max: 64 }), turnOn: arr(PluginName) }),
	obj({ kind: lit("source"), source: SOURCE_TEXT, base: opt(SOURCE_TEXT), turnOn: arr(PluginName) }),
]);

/** A command's arguments naming one source. */
const SourceArgs = obj({ source: PluginSourceKey });

/** An update's arguments: one source, or every source with an update (none given). */
const UpdateArgs = obj({ source: opt(PluginSourceKey) });

/** What `p4 restart` is to a change's lines: what applies a restart it needs. */
const RESTART_BY = "p4 restart";

/** Serves the plugin source commands on `host`, one object per command. */
export function serveSourceCommands(host: FacetHost<P4Principal>): void {
	command(host, "plugin-look-up", async (sources, args, ctx) => {
		const { source, base } = checked(LookUpArgs, args);
		return json(await sources.lookUp(base === undefined ? { source } : { source, base }, ctx));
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
	command(host, "plugin-remove", async (sources, args, ctx) =>
		answered(await sources.removeSource(checked(SourceArgs, args), ctx)),
	);
	command(host, "plugin-update", async (sources, args, ctx) =>
		answered(await sources.update(checked(UpdateArgs, args), ctx)),
	);
	command(host, "plugin-retry", async (sources, args, ctx) =>
		answered(await sources.retrySource(checked(SourceArgs, args), ctx)),
	);
	command(host, "plugin-check-updates", async (sources, _args, ctx) => listed(await sources.checkUpdates({}, ctx)));
	command(host, "plugin-sources", async (sources, _args, ctx) => listed(await sources.list({}, ctx)));
}

/** The sources object as a command holds it. */
type Sources = ReturnType<typeof sourcesOf>;

/** `self`'s reference to the sources object. */
function sourcesOf(self: StoreSelf<P4Principal>) {
	return self.get(SourcesObject, {});
}

/** Contributes command `name` running `run` over the sources object. */
function command(
	host: FacetHost<P4Principal>,
	name: string,
	run: (sources: Sources, args: JsonValue | undefined, context: Context) => Promise<JsonValue>,
): void {
	contribute(host, controlPlugin.id(name), (self) => {
		const sources = sourcesOf(self);
		self.contribute(ServerCommands, { name, run: (context, args) => run(sources, args, context) });
	});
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

/** The rows as `p4 plugin sources --json` prints them, with the lines it prints otherwise. */
function listed(rows: readonly SourceRow[]): JsonValue {
	return json({ v: 1, sources: rows, lines: sourceRowLines(rows) });
}

/** `value` as the socket carries it: the schemas' values are JSON (their optional fields' `undefined` is TypeScript's). */
function json(value: unknown): JsonValue {
	return value as JsonValue;
}
