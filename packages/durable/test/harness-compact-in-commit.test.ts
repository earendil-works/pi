import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { CompactionTask, configure, LiveDoc, MemoryStorage } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import { allEntries, chatSetup, openChat, textOf } from "./chat-support.ts";
import { context } from "./session-support.ts";

describe("manual compaction inside the caller's commit", () => {
	it("admits the task and its live status with the host's change to the compaction policy", async () => {
		const setup = chatSetup();
		const { harness, root } = await openChat(new MemoryStorage(), setup);
		setup.faux.setResponses([fauxAssistantMessage("Done."), fauxAssistantMessage("Kept the test names.")]);
		await (await root.submit({ type: "input", content: "Fix the failing tests." }, context)).wait(context);
		const id = await harness.commit(async (tx) => {
			await configure(tx, root.id, { compaction: { keepRecentTokens: 1 } });
			const taskId = await root.admitCompaction(tx, "Keep the test names");
			expect((await tx.doc(LiveDoc, root.id)).compactions).toEqual([
				{ taskId, trigger: "manual", blocking: false, attempt: 1 },
			]);
			return taskId;
		}, context);
		const task = await harness.waitForTask(id, context);
		expect(task.input).toEqual({ reason: "manual", instructions: "Keep the test names" });
		expect(task.state.outcome.status).toBe("completed");
		const last = (await allEntries(root)).at(-1);
		expect(last?.kind).toBe("pi.compaction");
		expect(textOf(last?.model?.[0])).toContain("Kept the test names.");
		await harness.close(context);
	});

	it("rolls back both the task and its live status when the caller throws", async () => {
		const { harness, root } = await openChat(new MemoryStorage(), chatSetup());
		const failed = root.commit(async (tx) => {
			await root.admitCompaction(tx);
			throw new Error("rollback");
		}, context);
		await expect(failed).rejects.toThrow("rollback");
		const tasks = await root.commit((tx) => tx.scanTasks({ kind: CompactionTask.definition.name }, 1), context);
		expect(tasks.items).toHaveLength(0);
		expect((await harness.snapshot(LiveDoc, root.id, context))?.compactions).toBeUndefined();
		await harness.close(context);
	});

	it("enables scheduling without a separate resume or wait", async () => {
		const { harness, root } = await openChat(new MemoryStorage(), chatSetup());
		await root.commit((tx) => root.admitCompaction(tx), context);
		expect((await harness.inspect(context)).scheduling).toBe("running");
		await harness.close(context);
	});

	it("rejects a transaction from another Session before enabling scheduling", async () => {
		const a = await openChat(new MemoryStorage(), chatSetup());
		const b = await openChat(new MemoryStorage(), chatSetup());
		const foreign = b.harness.commit((tx) => a.root.admitCompaction(tx), context);
		await expect(foreign).rejects.toThrow("The transaction belongs to another Session");
		expect((await a.harness.inspect(context)).scheduling).toBe("paused");
		await a.harness.close(context);
		await b.harness.close(context);
	});
});
