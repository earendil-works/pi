// A session named from its first message, on the server (target §9, "A session's name"): its worker hands the name
// the first input gives (`naming.ts`; `""`: none); while A's row keeps the session's stand-in name, the session is
// renamed, as the server (let in on every workspace with every tick, as the coding app's starter is), if its name is
// still that stand-in, and the stand-in is cleared either way. A name someone chose after the make differs from the
// stand-in and stays. Safe to repeat: after a rename whose clear was lost, the name differs and only the clear is
// written. The read of the name and the rename are two steps: a person's rename landing between them is replaced
// (accepted, main session: closing it needs a rename that checks the name it replaces, in the things layer).

import {
	type Ctx,
	type Host,
	type P4Principal,
	type Reference,
	type SessionId,
	Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import type { AgentStore } from "./store.ts";

/** Names session `session` `name` if it still has its stand-in name (see the file's head), as the server on `host`. */
export async function nameSession(
	store: Reference<typeof AgentStore>,
	host: Host<P4Principal>,
	session: SessionId,
	name: string,
	ctx: Ctx<P4Principal>,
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
