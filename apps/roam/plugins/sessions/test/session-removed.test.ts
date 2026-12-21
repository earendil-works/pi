// A permanent session removal stops the worker before cleanup; a failed step leaves the agent thing's row for retry.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import { eventually } from "../../../test/until.ts";
import { SessionRemoved } from "../contract.server.ts";
import { sessionsServer } from "./sessions.ts";

it("retries a failed cleanup step before removing the agent thing's row", async () => {
	const received: SessionId[] = [];
	let failing = true;
	const s = await sessionsServer(context, [
		{
			name: "test.session-cleanup",
			facet: defineFacet((_host, self) => {
				self.contribute(SessionRemoved, async (session) => {
					received.push(session);
					if (failing) throw new Error("test: cleanup failed");
				});
			}),
		},
	]);
	try {
		const session = await s.session("Robot");
		const agentThing = await s.agentOf(session);
		const row = async () => (await s.store.agents.one.page({ agentThing }, 1, context)).items[0];
		const runner = s.runners.at(-1)!;
		runner.kept.add(session);
		await s.n.things.removeWorkspace({ workspace: session }, context);
		await eventually(
			() => received.length,
			(count) => count > 0,
		);
		assert.ok(!runner.kept.has(session), "cleanup follows removal of the worker's data");
		assert.equal((await row())?.session, session, "the failure leaves the row that identifies the session");

		const attempts = received.length;
		failing = false;
		await eventually(row, (found) => found === undefined);
		assert.ok(received.length > attempts, "retirement retried the step before deleting the row");
		assert.ok(received.every((id) => id === session));
	} finally {
		await s.close();
	}
});
