// Feeds the top-level conversations' (the main conversation and its `/tree` branches) and subagents' messages into the
// server index with per-conversation acknowledged catch-up: after the worker's start every conversation with entries
// past its cursor, then only those a commit wrote entries to (feeder.ts).
import { setTimeout as sleep } from "node:timers/promises";
import { type ConversationRecord, ROOT_CONVERSATION_ID } from "@earendil-works/pi-durable";
import { bool } from "@earendil-works/pi-schema";
import { type Ctx, defineFacet, follow, forbidden, isChordError, local, signalOf, until } from "@p2/app/v1";
import { CommitSignal, harnessOf, MainDoc, topLevelConversations } from "@p2/app/v1/worker";
import { Subagents } from "../subagents/contract.worker.ts";
import { IndexScan, SearchFeed } from "./contract.ts";
import { Feeder } from "./feeder.ts";

const Indexer = local("p2.search-indexer", {
	version: 1,
	params: {},
	/** The first full scan since this worker started has committed (an index rebuild waits for it). */
	members: { scanned: bool() },
});

export default defineFacet((host) => {
	host.serve(Indexer, (_params, self) => {
		const harness = harnessOf(self);
		const feed = self.get(SearchFeed, {});
		const scanned = self.writable(false);
		const feeder = new Feeder<Ctx>(
			{
				conversations: async (ctx) => {
					const durable = harness().durable;
					const registry = await durable.snapshot(Subagents, ROOT_CONVERSATION_ID, ctx);
					const ids = [
						...(await topLevelConversations(durable, ctx)),
						...Object.values(registry?.agents ?? {}).map((agent) => agent.conversationId),
					];
					// Records and newest entry IDs are local reads, in one commit (the Session keeps the newest entry IDs it
					// knows): a full pass then catches up only the conversations past their cursors.
					return durable.commit(async (tx) => {
						const found: { id: number; forkedAt: number; newest: number }[] = [];
						for (const id of ids) {
							const record = await tx.conversation(id);
							if (record)
								found.push({
									id: record.id,
									forkedAt: record.parent?.at ?? 0,
									newest: (await tx.latestEntryId(record.id)) ?? 0,
								});
						}
						return found;
					}, ctx);
				},
				conversation: (id, ctx) => harness().durable.conversation(id as ConversationRecord["id"], ctx),
			},
			feed,
			{ subagents: Subagents.definition.kind, main: MainDoc.definition.kind },
		);
		const commits = self.open(
			async () => new CommitSignal(harness().durable, (publication) => feeder.observe(publication.changes)),
			(signal) => signal.close(),
		);
		// A lost connection to the server: its cursors are read again at the next pass.
		self.open(
			async () =>
				follow(feed.state, (state) => {
					if (state.kind !== "live") feeder.invalidate();
				}),
			(stop) => stop(),
		);
		// A watch is not an audit log: the first pass (and every pass after a failure) scans every conversation from the
		// server's cursors, so a crash, a restart or a lost commit cannot lose entries; between them each commit's
		// conversations catch up.
		self.onLive(async (ctx) => {
			const signal = commits.value;
			// Ends quietly when the task is stopped (shutdown, reload).
			const pause = (wait: Promise<unknown>): Promise<boolean> =>
				wait.then(
					() => true,
					() => false,
				);
			while (!signalOf(ctx).aborted) {
				const seen = signal.version;
				try {
					await feeder.pass(ctx);
					scanned.set(true);
				} catch (error) {
					if (signalOf(ctx).aborted) return;
					// The server was unreachable or reloading: the next pass asks for its cursors again.
					if (!isChordError(error) || error.code !== "unavailable")
						console.error("p2 search: indexing failed, retrying:", error);
					await pause(sleep(1000, undefined, { signal: signalOf(ctx) }));
					continue;
				}
				await pause(signal.next(seen, signalOf(ctx)));
			}
		});
		return { scanned: self.derive([scanned], ([value]) => value) };
	});

	host.serve(IndexScan, (_params, principal, self) => {
		if (principal.kind !== "server") throw forbidden("server only");
		const indexer = self.get(Indexer, {});
		return {
			scanned: async (ctx) => {
				await until(indexer.scanned, (done) => done, ctx);
				return null;
			},
		};
	});
});
