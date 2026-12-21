import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { SqliteSessionStorage } from "@earendil-works/pi-storage-sqlite-node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodingAgentSqliteSessionRepository } from "../src/core/sqlite-session-repository.ts";

function createUserMessage(text: string): AgentMessage {
	return { role: "user", content: [{ type: "text", text }], timestamp: Date.now() };
}

function createAssistantMessage(text: string): AgentMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		api: "anthropic-messages",
		provider: "anthropic",
		model: "test-model",
		usage: {
			input: 1,
			output: 1,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 2,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: Date.now(),
	};
}

const appendEntry = SqliteSessionStorage.prototype.appendEntry;

describe("CodingAgentSqliteSessionRepository", () => {
	let root: string;
	let databasePath: string;
	let repo: CodingAgentSqliteSessionRepository;

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "pi-coding-sqlite-"));
		databasePath = join(root, "custom", "sessions.sqlite");
		repo = new CodingAgentSqliteSessionRepository(databasePath);
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	it("creates, lists, opens, and closes a durable session", async () => {
		const cwd = join(root, "project");
		const session = await repo.create({ cwd, id: "session-1" });
		await session.appendMessage(createUserMessage("one"));
		await session.appendMessage(createAssistantMessage("two"));
		const metadata = await session.getMetadata();
		expect(repo.toReference(metadata)).toEqual({
			backend: "sqlite",
			id: "session-1",
			storagePath: databasePath,
		});
		await session.close();
		await session.close();

		expect((await repo.list(cwd)).map((item) => item.id)).toEqual(["session-1"]);
		const [info] = await repo.listSessionInfo(cwd);
		expect(info).toMatchObject({
			id: "session-1",
			messageCount: 2,
			firstMessage: "one",
			allMessagesText: "one two",
		});
		expect(info?.modified.getTime()).toBeGreaterThanOrEqual(info?.created.getTime() ?? 0);
		expect(await repo.list(join(root, "other"))).toEqual([]);
		const reopened = await repo.openById("session-1");
		expect((await reopened.buildContext()).messages.map((message) => message.role)).toEqual(["user", "assistant"]);
		await reopened.close();
	});

	it("continues the most recent cwd session or creates one", async () => {
		const cwd = join(root, "project");
		const created = await repo.continueRecent(cwd);
		const createdId = (await created.getMetadata()).id;
		await created.appendMessage(createUserMessage("persisted"));
		await created.close();

		const continued = await repo.continueRecent(cwd);
		expect((await continued.getMetadata()).id).toBe(createdId);
		expect((await continued.buildContext()).messages).toHaveLength(1);
		await continued.close();
	});

	it("forks and deletes sessions by id", async () => {
		const source = await repo.create({ cwd: root, id: "source" });
		await source.appendMessage(createUserMessage("one"));
		await source.appendMessage(createAssistantMessage("two"));
		await source.close();

		const fork = await repo.fork("source", { cwd: root, id: "fork" });
		expect((await fork.buildContext()).messages.map((message) => message.role)).toEqual(["user", "assistant"]);
		await fork.close();
		await repo.deleteById("source");
		expect((await repo.list()).map((item) => item.id)).toEqual(["fork"]);
		await expect(repo.openById("source")).rejects.toMatchObject({ code: "not_found" });
	});

	it("forks at an entry behind a compaction with the whole history and no dangling parent", async () => {
		const source = await repo.create({ cwd: root, id: "source" });
		const earlier = await source.appendMessage(createUserMessage("earlier"));
		const kept = await source.appendMessage(createAssistantMessage("first kept"));
		await source.appendCompaction("summary", kept, 500);
		const quoted = await source.appendMessage(createAssistantMessage("quote here"));
		const tip = await source.appendMessage(createUserMessage("later"));
		await source.close();

		for (const [id, entryId, copied] of [
			["mid", quoted, 4],
			["tip", tip, 5],
			["before", tip, 4],
		] as const) {
			const fork = await repo.fork("source", {
				cwd: root,
				id,
				entryId,
				position: id === "before" ? "before" : "at",
			});
			const entries = await fork.getEntries();
			expect(entries).toHaveLength(copied);
			expect(entries[0]).toMatchObject({ id: earlier, parentId: null });
			expect(await fork.getLeafId()).toBe(id === "before" ? quoted : entryId);
			// The context is still the compacted one: summary, kept tail, then what followed.
			const roles = (await fork.buildContext()).messages.map((message) => message.role);
			expect(roles).toEqual(
				id === "tip"
					? ["compactionSummary", "assistant", "assistant", "user"]
					: ["compactionSummary", "assistant", "assistant"],
			);
			// The copy is a usable session: it reopens and takes new entries.
			await fork.appendMessage(createUserMessage("follow-up"));
			await fork.close();
			const reopened = await repo.openById(id);
			expect(await reopened.getEntries()).toHaveLength(copied + 1);
			await reopened.close();
		}

		// A fork of a fork keeps the history too.
		const nested = await repo.fork("mid", { cwd: root, id: "nested", entryId: quoted, position: "at" });
		expect((await nested.getEntries()).map((entry) => entry.id)).toContain(earlier);
		expect(await nested.getLeafId()).toBe(quoted);
		await nested.close();
	});

	it("forks at a tool result in uncompacted history", async () => {
		const source = await repo.create({ cwd: root, id: "source" });
		await source.appendMessage(createUserMessage("one"));
		await source.appendMessage(createAssistantMessage("calls a tool"));
		const result = await source.appendMessage({
			role: "toolResult",
			toolCallId: "call-1",
			toolName: "bash",
			content: [{ type: "text", text: "done" }],
			isError: false,
			timestamp: Date.now(),
		});
		await source.appendMessage(createAssistantMessage("after the tool"));
		await source.close();

		const fork = await repo.fork("source", { cwd: root, id: "fork", entryId: result, position: "at" });
		expect((await fork.buildContext()).messages.map((message) => message.role)).toEqual([
			"user",
			"assistant",
			"toolResult",
		]);
		expect(await fork.getLeafId()).toBe(result);
		await fork.close();
	});

	it("leaves no session behind when a fork fails", async () => {
		const source = await repo.create({ cwd: root, id: "source" });
		await source.appendMessage(createUserMessage("one"));
		const reply = await source.appendMessage(createAssistantMessage("two"));
		await source.close();

		await expect(
			repo.fork("source", { cwd: root, id: "fork", entryId: "missing", position: "at" }),
		).rejects.toMatchObject({
			code: "invalid_fork_target",
		});
		// A taken id fails before anything is created, and must not cost the session that owns it.
		await expect(
			repo.fork("source", { cwd: root, id: "source", entryId: reply, position: "at" }),
		).rejects.toBeDefined();
		expect((await repo.list()).map((item) => [item.id, item.messageCount])).toEqual([["source", 2]]);

		// The copy fails part-way: the half-written session is removed.
		let appended = 0;
		const append = vi.spyOn(SqliteSessionStorage.prototype, "appendEntry").mockImplementation(async function (
			this: SqliteSessionStorage,
			entry,
		) {
			if (++appended === 2) throw new Error("disk full");
			return appendEntry.call(this, entry);
		});
		await expect(repo.fork("source", { cwd: root, id: "fork", entryId: reply, position: "at" })).rejects.toThrow(
			"disk full",
		);
		append.mockRestore();
		expect((await repo.list()).map((item) => [item.id, item.messageCount])).toEqual([["source", 2]]);
		const retried = await repo.fork("source", { cwd: root, id: "fork", entryId: reply, position: "at" });
		expect(await retried.getEntries()).toHaveLength(2);
		await retried.close();
		const reopened = await repo.openById("source");
		expect(await reopened.getEntries()).toHaveLength(2);
		await reopened.close();
	});

	it("discards empty sessions but retains sessions with messages", async () => {
		const empty = await repo.create({ cwd: root, id: "empty" });
		expect(await repo.discardIfEmpty(empty)).toBe(true);
		expect(await repo.list()).toEqual([]);

		const retained = await repo.create({ cwd: root, id: "retained" });
		await retained.appendMessage(createUserMessage("one"));
		expect(await repo.discardIfEmpty(retained)).toBe(false);
		expect((await repo.list()).map((item) => item.id)).toEqual(["retained"]);
	});

	it("supports repeated open and close cycles", async () => {
		const created = await repo.create({ cwd: root, id: "session-1" });
		await created.appendMessage(createUserMessage("one"));
		await created.close();
		for (let index = 0; index < 5; index += 1) {
			const opened = await repo.openById("session-1");
			expect(await opened.getLeafId()).not.toBeNull();
			await opened.close();
		}
	});
});
