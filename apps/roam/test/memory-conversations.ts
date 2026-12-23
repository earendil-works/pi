// A Durable harness in memory whose main conversation a server test writes into as a session's worker would
// (`test/plugins/transcript-probe/writes.ts`): for a rule about conversations that needs no session.

import { createModels } from "@earendil-works/pi-ai/models";
import { createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/pi-roam/v1";
import { type ProbeWrites, probeClock, probeWrites } from "./plugins/transcript-probe/writes.ts";

/** The harness, its root conversation made, and the writes into it; no model answers (`letAnswer`). Close it. */
export async function memoryConversations(
	context: Context,
): Promise<{ readonly harness: Harness; readonly probe: ProbeWrites; close(context: Context): Promise<void> }> {
	const harness = await Harness.open(
		new MemoryStorage(),
		{ models: createModels(), registry: createRegistry() },
		context,
	);
	await harness.root(context);
	return { harness, probe: probeWrites(async () => harness, probeClock()), close: (ctx) => harness.close(ctx) };
}
