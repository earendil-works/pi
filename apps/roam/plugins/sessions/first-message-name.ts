// A session named from its first message, on the server (target §9, "A session's name").
// It renames as the server (let in on every workspace with every tick), only while the name is still the stand-in, so a
// name someone chose after the make stays; the stand-in is cleared either way. Safe to repeat: after a rename whose
// clear was lost, the name differs and only the clear is written. The read of the name and the rename are two steps: a
// person's rename landing between them is replaced (accepted: closing it needs a rename that checks the name it
// replaces, in the things layer).

import {
	type Ctx,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { AgentStore } from "./store.ts";

/** Names session `session` `name` if it still has its stand-in name (see the file's head), as the server on `host`. */
export async function nameSession(
	store: Reference<typeof AgentStore>,
	host: Host<PiRoamPrincipal>,
	session: SessionId,
	name: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const [row] = (await store.agents.ofSession.page({ session }, 1, ctx)).items;
	if (row === undefined || row.standIn === "") return;
	// No name given: nothing to rename, only the wait ends.
	if (name !== "") {
		await host.root(async (server) => {
			const ref = await server.get(Workspace, { workspace: session });
			try {
				// The server's Rename gives `setName`.
				if (ref.info.value.name === row.standIn) await withTicks(ref, "rename")!.setName({ name }, server);
			} finally {
				ref.release();
			}
		}, ctx);
	}
	await store.named({ agentThing: row.agentThing }, ctx);
}
