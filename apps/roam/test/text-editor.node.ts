// Who else edits a pad while a component test's page shows it (`text-editor.component.test.tsx`): the machine's owner, Ben
// on a client of his own, a session's agents; each through the pad's real object.

import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { caseServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { PadKind } from "../docs/recipes/rc-pad/contract.ts";
import { stateOfSnapshot } from "../src/things/text-log.ts";

export type Pad = { readonly workspace: WorkspaceId; readonly thing: ThingId };

/** Replaces `from` with `to` in `pad`, as the owner or as `agents`, a session's; a first text goes into an empty one. */
export async function replaces(pad: Pad, from: string, to: string, agents?: SessionId): Promise<void> {
	const server = caseServer();
	const principal: PiRoamPrincipal =
		agents === undefined ? await owner(server, context) : { kind: "worker", session: agents };
	await server.host.root(
		async (ctx) => {
			const ref = await ctx.get(PadKind.contract, pad);
			if (from !== "") return ref.replace!({ edits: [{ old: from, new: to }] }, ctx);
			const { client, snapshot } = await ref.textOpen!({}, ctx);
			const insert = [2, null, 0, `${client.toString(36)}.0`, 0, to] as const;
			return ref.textEdit!({ lineage: snapshot.lineage, client, seq: 1, mutations: [[...insert]] }, ctx);
		},
		context,
		{ principal },
	);
}

/** What `pad` says on the server. */
export async function textOf(pad: Pad): Promise<string> {
	const server = caseServer();
	const principal = await owner(server, context);
	return server.host.root(
		async (ctx) => {
			const { snapshot } = await (await ctx.get(PadKind.contract, pad)).textOpen!({}, ctx);
			return stateOfSnapshot(snapshot).text.text.toString();
		},
		context,
		{ principal },
	);
}

/** Ben, `person`, puts his caret before character `at` of `pad`, on a client that stays open. */
export async function benSelects(pad: Pad, person: PersonId, at: number): Promise<void> {
	const ben = await caseServer().client({ kind: "person", person, name: "Ben" }, context);
	const ref = await ben.get(PadKind.contract, pad, context);
	const { client, snapshot } = await ref.textOpen!({}, context);
	const { bunchId, counter } = stateOfSnapshot(snapshot).text.ids.at(at);
	const selection: [string, number, string, number] = [bunchId, counter, bunchId, counter];
	await ref.textSelect!({ lineage: snapshot.lineage, client, selection }, context);
}
