import crypto from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	buildSessionProjection,
	type FileEntry,
	type SessionEntry,
	SessionManager,
} from "../../src/core/session-manager.ts";
import { assistantMsg, userMsg } from "../utilities.ts";

const usage = {
	input: 1,
	output: 1,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 2,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

/** The branch as a walk from `fromId` over nothing but `getEntries()`. */
function walk(session: SessionManager, fromId: string | null): SessionEntry[] {
	const byId = new Map(session.getEntries().map((entry) => [entry.id, entry]));
	const path: SessionEntry[] = [];
	let current = fromId ? byId.get(fromId) : undefined;
	while (current) {
		path.push(current);
		current = current.parentId ? byId.get(current.parentId) : undefined;
	}
	return path.reverse();
}

/** Counts what a call reads: lookups in the manager's index by id, and copies of the journal. */
function workDuring(session: SessionManager, call: () => void): { lookups: number; journalCopies: number } {
	const index = (session as unknown as { byId: Map<string, SessionEntry> }).byId;
	const lookups = vi.spyOn(index, "get");
	const journalCopies = vi.spyOn(session, "getEntries");
	try {
		call();
		return { lookups: lookups.mock.calls.length, journalCopies: journalCopies.mock.calls.length };
	} finally {
		lookups.mockRestore();
		journalCopies.mockRestore();
	}
}

function expectSameEntries(actual: SessionEntry[], expected: SessionEntry[]): void {
	expect(actual.map((entry) => entry.id)).toEqual(expected.map((entry) => entry.id));
	expect(actual.every((entry, index) => entry === expected[index])).toBe(true);
}

/**
 * `getBranch()` and `buildSessionProjection()` return what the walk from the leaf and the free
 * function over `getEntries()` return, and the returned branch is the caller's own.
 */
function expectSameAsWalk(session: SessionManager): void {
	const leafId = session.getLeafId();
	const expectedBranch = walk(session, leafId);
	const expectedProjection = buildSessionProjection(session.getEntries(), leafId);

	const branch = session.getBranch();
	expectSameEntries(branch, expectedBranch);
	expect(session.buildSessionProjection()).toEqual(expectedProjection);
	if (leafId !== null) expectSameEntries(session.getBranch(leafId), expectedBranch);

	const again = session.getBranch();
	expect(again).not.toBe(branch);
	branch.reverse();
	branch.push(...again);
	branch.length = 1;
	again.length = 0;
	expectSameEntries(session.getBranch(), expectedBranch);
	expect(session.buildSessionProjection()).toEqual(expectedProjection);
}

/** As `expectSameAsWalk()`, and asking again reads nothing: the path of a leaf that hangs off a root is kept. */
function expectLeafPath(session: SessionManager): void {
	expectSameAsWalk(session);
	const expectedBranch = walk(session, session.getLeafId());
	let again: SessionEntry[] = [];
	expect(
		workDuring(session, () => {
			again = session.getBranch();
			session.buildSessionProjection();
		}),
	).toEqual({ lookups: 0, journalCopies: 0 });
	expectSameEntries(again, expectedBranch);
}

/** Runs `call` with the ids that the next appended entries get, as their first eight characters. */
function withNextIds(ids: string[], call: () => void): void {
	const pending = [...ids];
	const randomUUID = vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
		const id = pending.shift();
		if (id === undefined) throw new Error("more ids were generated than supplied");
		return `${id}-0000-4000-8000-000000000000`;
	});
	syncBuiltinESMExports();
	try {
		call();
	} finally {
		randomUUID.mockRestore();
		syncBuiltinESMExports();
	}
}

const epoch = new Date(0).toISOString();

function loadedHeader(): FileEntry {
	return { type: "session", version: 3, id: "loaded-session", timestamp: epoch, cwd: "/tmp" };
}

function loadedMessage(id: string, parentId: string | null, text: string): FileEntry {
	return { type: "message", id, parentId, timestamp: epoch, message: userMsg(text) };
}

function conversation(session: SessionManager, turns: number): string[] {
	const ids: string[] = [];
	for (let turn = 0; turn < turns; turn++) {
		ids.push(session.appendMessage(userMsg(`question ${turn}`)));
		ids.push(session.appendMessage(assistantMsg(`answer ${turn}`)));
	}
	return ids;
}

describe("SessionManager root-to-leaf path", () => {
	const tempDirs: string[] = [];

	function tempDir(): string {
		const dir = mkdtempSync(join(tmpdir(), "pi-leaf-path-test-"));
		tempDirs.push(dir);
		return dir;
	}

	afterEach(() => {
		vi.restoreAllMocks();
		while (tempDirs.length > 0) rmSync(tempDirs.pop() as string, { recursive: true, force: true });
	});

	it("does not walk the tree or copy the journal again while the leaf stays, and reads only new entries after an append", () => {
		const session = SessionManager.inMemory();
		conversation(session, 150);
		session.getBranch();

		expect(workDuring(session, () => session.getBranch())).toEqual({ lookups: 0, journalCopies: 0 });
		expect(workDuring(session, () => session.buildSessionProjection())).toEqual({ lookups: 0, journalCopies: 0 });

		session.appendMessage(userMsg("one more"));
		const afterOne = workDuring(session, () => session.buildSessionProjection());
		conversation(session, 2);
		const afterFour = workDuring(session, () => session.getBranch());

		// One lookup per new entry, and one for the entry the kept path ends with.
		expect(afterOne).toEqual({ lookups: 2, journalCopies: 0 });
		expect(afterFour).toEqual({ lookups: 5, journalCopies: 0 });
		expectLeafPath(session);
	});

	const appends: Record<string, (session: SessionManager, ids: string[]) => void> = {
		appendMessage: (session) => session.appendMessage(userMsg("next")),
		appendThinkingLevelChange: (session) => session.appendThinkingLevelChange("high"),
		appendModelChange: (session) => session.appendModelChange("openai", "gpt-test"),
		appendUsage: (session) => session.appendUsage("cache_warm", "anthropic", "test", usage),
		appendCompaction: (session, ids) => session.appendCompaction("summary", ids[2], 1000),
		appendCustomEntry: (session) => session.appendCustomEntry("state", { step: 1 }),
		appendSessionInfo: (session) => session.appendSessionInfo("a name"),
		appendCustomMessageEntry: (session) => session.appendCustomMessageEntry("note", "text", true, { a: 1 }),
		appendContextEdit: (session, ids) => session.appendContextEdit(ids[1], { content: "shorter" }),
		appendLabelChange: (session, ids) => session.appendLabelChange(ids[0], "start"),
	};

	it.each(Object.keys(appends))("follows the leaf after %s", (name) => {
		const session = SessionManager.inMemory();
		const ids = conversation(session, 3);
		expectLeafPath(session);

		appends[name](session, ids);
		expectLeafPath(session);

		session.appendMessage(assistantMsg("after"));
		expectLeafPath(session);
	});

	it("follows the leaf when an append fails and is taken back", () => {
		const session = SessionManager.inMemory();
		conversation(session, 2);
		expectLeafPath(session);
		const leafId = session.getLeafId();
		vi.spyOn(session, "_persist").mockImplementationOnce(() => {
			throw new Error("the entry was not written");
		});

		expect(() => session.appendMessage(userMsg("lost"))).toThrow();

		expect(session.getLeafId()).toBe(leafId);
		expectLeafPath(session);
		session.appendMessage(userMsg("kept"));
		expectLeafPath(session);
	});

	it("follows the leaf after branch, to an earlier entry, to a side branch and back to the tip", () => {
		const session = SessionManager.inMemory();
		const ids = conversation(session, 4);
		expectLeafPath(session);

		session.branch(ids[2]);
		expectLeafPath(session);
		const side = session.appendMessage(assistantMsg("another answer"));
		expectLeafPath(session);
		session.branch(ids[7]);
		expectLeafPath(session);
		session.branch(side);
		expectLeafPath(session);
		session.branch(side);
		expectLeafPath(session);
		expectSameEntries(session.getBranch(ids[5]), walk(session, ids[5]));
	});

	it("follows the leaf after resetLeaf and the first entry appended after it", () => {
		const session = SessionManager.inMemory();
		conversation(session, 2);
		expectLeafPath(session);

		session.resetLeaf();
		expect(session.getBranch()).toEqual([]);
		expectLeafPath(session);
		session.appendMessage(userMsg("a second root"));
		expectLeafPath(session);
	});

	it("follows the leaf after branchWithSummary, from an entry and from before the first entry", () => {
		const session = SessionManager.inMemory();
		const ids = conversation(session, 3);
		expectLeafPath(session);

		session.branchWithSummary(ids[1], "what the abandoned branch did");
		expectLeafPath(session);
		session.appendMessage(userMsg("after the summary"));
		expectLeafPath(session);
		session.branchWithSummary(null, "everything was abandoned");
		expectLeafPath(session);
	});

	it("follows the leaf after createBranchedSession, in memory and on disk", () => {
		const inMemory = SessionManager.inMemory();
		const ids = conversation(inMemory, 3);
		inMemory.appendLabelChange(ids[1], "kept label");
		expectLeafPath(inMemory);
		inMemory.createBranchedSession(ids[3]);
		expectLeafPath(inMemory);
		inMemory.appendMessage(userMsg("on the new session"));
		expectLeafPath(inMemory);

		const dir = tempDir();
		const onDisk = SessionManager.create(dir, dir);
		const diskIds = conversation(onDisk, 3);
		expectLeafPath(onDisk);
		onDisk.createBranchedSession(diskIds[1]);
		expectLeafPath(onDisk);
		onDisk.appendMessage(assistantMsg("on the new file"));
		expectLeafPath(onDisk);
	});

	it("follows the leaf after setSessionFile, to another session and to a new file", () => {
		const dir = tempDir();
		const other = SessionManager.create(dir, dir);
		conversation(other, 2);
		const otherFile = other.getSessionFile() as string;
		const session = SessionManager.create(dir, dir);
		conversation(session, 4);
		expectLeafPath(session);

		session.setSessionFile(otherFile);
		expect(session.getBranch()).toHaveLength(4);
		expectLeafPath(session);
		session.appendMessage(userMsg("continued"));
		expectLeafPath(session);
		session.setSessionFile(join(dir, "not-there-yet.jsonl"));
		expect(session.getBranch()).toEqual([]);
		expectLeafPath(session);
	});

	it("follows the leaf after newSession", () => {
		const session = SessionManager.inMemory();
		conversation(session, 3);
		expectLeafPath(session);

		session.newSession();
		expect(session.getBranch()).toEqual([]);
		expectLeafPath(session);
		conversation(session, 1);
		expectLeafPath(session);
	});

	it("reads a loaded journal with a second root, and does not keep the path of an entry whose parent is missing", () => {
		const session = SessionManager.inMemory("/tmp", undefined, [
			loadedHeader(),
			loadedMessage("a1", null, "a1"),
			loadedMessage("a2", "a1", "a2"),
			loadedMessage("b1", null, "b1"),
			loadedMessage("b2", "b1", "b2"),
			loadedMessage("orphan", "missing", "orphan"),
		]);
		expectSameAsWalk(session);
		expect(session.getBranch().map((entry) => entry.id)).toEqual(["orphan"]);
		expect(workDuring(session, () => session.getBranch()).lookups).toBeGreaterThan(0);

		session.branch("a2");
		expectLeafPath(session);
		session.branch("b2");
		expectLeafPath(session);
	});

	it("reads the parent id of an entry once when it walks", () => {
		let reads = 0;
		const root = loadedMessage("root", null, "root");
		Object.defineProperty(root, "parentId", {
			enumerable: true,
			get: () => {
				reads += 1;
				return null;
			},
		});
		const session = SessionManager.inMemory("/tmp", undefined, [loadedHeader(), root]);
		const readsBefore = reads;

		const branch = session.getBranch();

		expect(branch.map((entry) => entry.id)).toEqual(["root"]);
		expect(reads - readsBefore).toBe(1);
	});

	it("finds the parent of an orphan that is appended after the orphan's path was read", () => {
		const session = SessionManager.inMemory("/tmp", undefined, [
			loadedHeader(),
			loadedMessage("orphan", "12345678", "orphan"),
		]);
		expect(session.getBranch().map((entry) => entry.id)).toEqual(["orphan"]);

		session.resetLeaf();
		withNextIds(["12345678"], () => session.appendMessage(userMsg("restored parent")));
		session.branch("orphan");

		expect(session.getBranch().map((entry) => entry.id)).toEqual(["12345678", "orphan"]);
		expect(session.buildSessionProjection().messages).toMatchObject([
			{ content: "restored parent" },
			{ content: "orphan" },
		]);
		expectSameAsWalk(session);
	});

	it.each([
		{ name: "an empty id", id: "" },
		{ name: "no id", id: undefined },
	])("projects a journal whose only message has $name as the free function does: no branch, one message", ({ id }) => {
		const dir = tempDir();
		const file = join(dir, "malformed.jsonl");
		const message = { ...loadedMessage("unused", null, "malformed-id message"), id };
		writeFileSync(file, `${[loadedHeader(), message].map((entry) => JSON.stringify(entry)).join("\n")}\n`);

		const session = SessionManager.open(file, dir);

		expect(session.getEntryCount()).toBe(1);
		expect(session.getBranch()).toEqual([]);
		expect(session.buildSessionProjection().messages).toMatchObject([{ content: "malformed-id message" }]);
		expect(session.buildSessionProjection()).toEqual(
			buildSessionProjection(session.getEntries(), session.getLeafId()),
		);
	});

	it("reads the entries of a session file again after it was rewritten under the same ids", () => {
		const dir = tempDir();
		const session = SessionManager.create(dir, dir);
		conversation(session, 2);
		const file = session.getSessionFile() as string;
		const before = session.getBranch();
		const rewritten = readFileSync(file, "utf8").replaceAll("question", "rewritten question");
		expect(rewritten).not.toBe(readFileSync(file, "utf8"));
		writeFileSync(file, rewritten);

		session.setSessionFile(file);

		const after = session.getBranch();
		expect(after.map((entry) => entry.id)).toEqual(before.map((entry) => entry.id));
		expect(after.some((entry, index) => entry === before[index])).toBe(false);
		expectSameEntries(after, session.getEntries());
		expect(session.buildSessionProjection().messages).toMatchObject([
			{ content: "rewritten question 0" },
			{ content: [{ type: "text", text: "answer 0" }] },
			{ content: "rewritten question 1" },
			{ content: [{ type: "text", text: "answer 1" }] },
		]);
		expectLeafPath(session);
	});

	it("gives a path of the new entry alone when it gets the id of the leaf of the session before newSession", () => {
		const session = SessionManager.inMemory();
		withNextIds(["aaaaaaaa", "bbbbbbbb"], () => conversation(session, 1));
		expect(session.getBranch().map((entry) => entry.id)).toEqual(["aaaaaaaa", "bbbbbbbb"]);

		session.newSession();
		withNextIds(["bbbbbbbb"], () => session.appendMessage(userMsg("first of the new session")));

		expect(session.getBranch().map((entry) => entry.id)).toEqual(["bbbbbbbb"]);
		expect(session.buildSessionProjection().messages).toMatchObject([{ content: "first of the new session" }]);
		expectLeafPath(session);
	});

	it("agrees with the walk at every step of a generated journal with branches and navigation", () => {
		// A fixed linear congruential generator: the same journal on every run.
		let state = 20261204;
		const random = (bound: number): number => {
			state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
			return state % bound;
		};
		const session = SessionManager.inMemory();
		const pick = <T>(items: T[]): T => items[random(items.length)];
		const steps: Array<() => string | undefined> = [
			() => session.appendMessage(userMsg(`question ${random(1000)}`)),
			() => session.appendMessage(assistantMsg(`answer ${random(1000)}`)),
			() => session.appendCustomEntry("state", { value: random(10) }),
			() => session.appendCustomMessageEntry("note", `note ${random(1000)}`, false),
			() => {
				const branch = session.getBranch();
				return branch.length === 0 ? undefined : session.appendLabelChange(pick(branch).id, `label ${random(5)}`);
			},
			() => {
				const messages = session.getBranch().filter((entry) => entry.type === "message");
				return messages.length === 0
					? undefined
					: session.appendContextEdit(pick(messages).id, random(2) === 0 ? null : { content: "edited" });
			},
			() => {
				const branch = session.getBranch();
				return branch.length === 0 ? undefined : session.appendCompaction("summary", pick(branch).id, 100);
			},
			() => {
				const entries = session.getEntries();
				if (entries.length > 0) session.branch(pick(entries).id);
				return undefined;
			},
			() => {
				const entries = session.getEntries();
				return entries.length === 0 ? undefined : session.branchWithSummary(pick(entries).id, "abandoned");
			},
			() => {
				if (random(8) === 0) session.resetLeaf();
				return undefined;
			},
		];
		const used = new Set<number>();
		let navigations = 0;

		for (let step = 0; step < 600; step++) {
			const choice = random(steps.length);
			const leafBefore = session.getLeafId();
			const appended = steps[choice]();
			if (appended === undefined && session.getLeafId() !== leafBefore) navigations++;
			used.add(choice);
			expectLeafPath(session);
		}

		expect(used.size).toBe(steps.length);
		expect(navigations).toBeGreaterThan(20);
		expect(session.getEntries().length).toBeGreaterThan(300);
	});
});
