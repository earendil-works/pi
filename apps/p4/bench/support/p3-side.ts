// The p3 side of the runner and apply benches (`--app p3`, which `bench:compare --against p3` passes): everything of p3
// they use, in one file that goes when p3 does. p3's command; the bench's plugin with its imports of p4's API rewritten
// to p3's; workers started by the owner's client holding each worker's object on a session made first through p3's
// sessions plugin (p3's route admits nobody, the server neither, to a worker without a session); and p3's apply answer,
// whose hosts are untagged on main.

import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { ownerClient } from "@earendil-works/p3/v1/testing";
import type { Reference } from "@earendil-works/p4/v1";
import { COMMAND } from "../../../p3/src/install.ts";
import { newSession, TMP } from "../../../p3/test/support.ts";
import { BenchWorker } from "../plugins/worker-start/contract.ts";

/** Node's arguments that run this checkout's `p3`. */
export const P3_COMMAND = COMMAND;

/** One host of p3's apply answer on main. */
export type P3Host = {
	readonly host: string;
	readonly failed?: readonly string[];
	readonly stopped?: true;
	readonly error?: string;
};

/** Whether a host of p3's answer reloaded with no plugin failed. */
export function p3Reloaded(host: P3Host): boolean {
	return (host.failed?.length ?? 0) === 0 && host.stopped === undefined && host.error === undefined;
}

/** Makes the bench's plugin copied into `dir` import p3's API instead of p4's. */
export async function forP3(dir: string): Promise<void> {
	for (const file of await readdir(dir)) {
		if (!file.endsWith(".ts")) continue;
		const text = await readFile(join(dir, file), "utf8");
		await writeFile(join(dir, file), text.replaceAll("@earendil-works/p4/", "@earendil-works/p3/"));
	}
}

/** p3's way to start the bench's workers and read what they show, through the owner's client. */
export async function p3Driver(dataDir: string, port: number) {
	const client = await ownerClient(dataDir, port, context, 30_000);
	const held: Reference<typeof BenchWorker>[] = [];
	return {
		start: async (i: number): Promise<number> => {
			const session = await newSession(client, `bench ${i}`, context, TMP);
			const started = performance.now();
			held.push(await client.get(BenchWorker, { session }, context));
			return performance.now() - started;
		},
		versions: async (): Promise<readonly (string | null)[]> =>
			held.map((worker) => (worker.state.value.kind === "live" ? worker.version.value : null)),
		close: () => client.close(context),
	};
}
