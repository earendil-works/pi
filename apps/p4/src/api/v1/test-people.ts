// People for other plugins' tests (`person`, `owner`): a test signs a client or a page in as a person who exists in
// the things store, and some cases need the machine's owner. Both run as the server on the test's server, through the
// things layer's own store, so a plugin's test never imports it. A person made here is put in as the owner would by
// hand (`manual`): no source's cleanup takes them.

import type { Context } from "@earendil-works/chord/context";
import { ThingsStore } from "../../../plugins/things/contract.server.ts";
import type { Rung } from "../../../plugins/things/rungs.ts";
import type { PluginName, WorkspaceId } from "./ids.ts";
import type { PagePerson } from "./open-page.ts";
import type { TestServer } from "./testing.ts";

/** The machine's owner, as a link or a page signs in: `openPage({ as: owner, … })`. */
export function owner(server: Pick<TestServer, "host">, context: Context): Promise<PagePerson> {
	return server.host.root(async (ctx) => {
		const { person, name } = await (await ctx.get(ThingsStore, {})).machineOwner({}, ctx);
		return { kind: "person", person, name };
	}, context);
}

/** What a person made here, and their roles, are written as: by hand. */
const MANUAL = { kind: "manual" } as const;

/** Who sets a test person's roles, as Share's "Why?" names it: the test harness, a plugin. */
const TEST = { kind: "plugin", plugin: "p4.testing" as PluginName } as const;

/**
 * A new person named `name`, given `role` (Editor by default) in each workspace of `in` (none by default), as the owner
 * would by hand;
 * a workspace that doesn't exist rejects with the store's refusal (the person made stays).
 */
export function person(
	server: Pick<TestServer, "host">,
	args: { readonly name: string; readonly in?: readonly WorkspaceId[]; readonly role?: Rung },
	context: Context,
): Promise<PagePerson> {
	const { name, in: workspaces = [] } = args;
	return server.host.root(async (ctx) => {
		const store = await ctx.get(ThingsStore, {});
		const person = await store.createPerson({ name, madeBy: MANUAL }, ctx);
		for (const workspace of workspaces) {
			const party = { kind: "person", person } as const;
			await store.setRole({ workspace, party, role: args.role ?? "editor", source: MANUAL, by: TEST }, ctx);
		}
		return { kind: "person", person, name };
	}, context);
}
