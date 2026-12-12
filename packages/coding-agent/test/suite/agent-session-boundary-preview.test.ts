import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoundaryContextPreview, SessionBoundaryDraft } from "../../src/core/extensions/types.ts";
import { SessionManager } from "../../src/core/session-manager.ts";
import { assistantMsg, userMsg } from "../utilities.ts";
import { createHarness, type Harness } from "./harness.ts";

type Boundary = "turn_end" | "agent_before_settle";

/** The private method under test: what every boundary handler receives as `event.context`. */
function buildPreview(harness: Harness, drafts: SessionBoundaryDraft[], boundary: Boundary): BoundaryContextPreview {
	const session = harness.session as unknown as {
		_buildBoundaryContext(drafts: SessionBoundaryDraft[], boundary: Boundary): BoundaryContextPreview;
	};
	return session._buildBoundaryContext(drafts, boundary);
}

/** A draft that adds one entry and no message, so the preview with it comes from the scratch manager. */
const probe: SessionBoundaryDraft = { type: "custom", customType: "preview-probe" };

/** Sessions by name; each ends on the branch the leaf is on. */
const sessions: Record<string, () => SessionManager> = {
	"a plain conversation ending with an assistant message": () => {
		const manager = SessionManager.inMemory();
		manager.appendMessage(userMsg("question"));
		manager.appendMessage(assistantMsg("answer"));
		return manager;
	},
	"a conversation ending with a user message": () => {
		const manager = SessionManager.inMemory();
		manager.appendMessage(userMsg("question"));
		manager.appendMessage(assistantMsg("answer"));
		manager.appendMessage(userMsg("next question"));
		return manager;
	},
	"a compaction": () => {
		const manager = SessionManager.inMemory();
		manager.appendMessage(userMsg("old question"));
		manager.appendMessage(assistantMsg("old answer"));
		const kept = manager.appendMessage(userMsg("kept question"));
		manager.appendMessage(assistantMsg("kept answer"));
		manager.appendCompaction("summary of the old part", kept, 1000);
		manager.appendMessage(userMsg("question after the compaction"));
		manager.appendCustomMessageEntry("note", "a custom message", false, { source: "test" });
		return manager;
	},
	"context edits": () => {
		const manager = SessionManager.inMemory();
		manager.appendMessage(userMsg("question"));
		const replaced = manager.appendMessage(assistantMsg("long answer"));
		const omitted = manager.appendMessage(userMsg("aside"));
		manager.appendMessage(assistantMsg("reply to the aside"));
		manager.appendContextEdit(replaced, { content: "short answer" });
		manager.appendContextEdit(omitted, null);
		return manager;
	},
	labels: () => {
		const manager = SessionManager.inMemory();
		const first = manager.appendMessage(userMsg("question"));
		const second = manager.appendMessage(assistantMsg("answer"));
		manager.appendLabelChange(first, "start");
		manager.appendLabelChange(second, "checkpoint");
		manager.appendLabelChange(first, undefined);
		return manager;
	},
	"a side branch that the leaf is not on": () => {
		const manager = SessionManager.inMemory();
		const root = manager.appendMessage(userMsg("question"));
		manager.appendMessage(assistantMsg("answer on the side branch"));
		manager.appendMessage(userMsg("follow-up on the side branch"));
		manager.branch(root);
		manager.appendMessage(assistantMsg("answer on the leaf's branch"));
		manager.appendMessage(userMsg("follow-up on the leaf's branch"));
		return manager;
	},
	"an empty session": () => SessionManager.inMemory(),
};

describe("AgentSession boundary preview without drafts", () => {
	const harnesses: Harness[] = [];
	const tempDirs: string[] = [];

	afterEach(() => {
		vi.restoreAllMocks();
		while (harnesses.length > 0) harnesses.pop()?.cleanup();
		while (tempDirs.length > 0) rmSync(tempDirs.pop() as string, { recursive: true, force: true });
	});

	const cases = Object.keys(sessions).flatMap((name) =>
		(["turn_end", "agent_before_settle"] as const).map((boundary) => ({ name, boundary })),
	);

	it.each(cases)(
		"builds no scratch session manager and equals the scratch manager's preview: $name, $boundary",
		async ({ name, boundary }) => {
			const harness = await createHarness({ sessionManager: sessions[name]() });
			harnesses.push(harness);
			const entriesBefore = harness.sessionManager.getEntries();
			const scratchManagers = vi.spyOn(SessionManager, "inMemory");

			const preview = buildPreview(harness, [], boundary);
			const managersForNoDrafts = scratchManagers.mock.calls.length;
			const viaScratchManager = buildPreview(harness, [probe], boundary);

			expect(managersForNoDrafts).toBe(0);
			expect(scratchManagers.mock.calls.length).toBe(1);
			// The probe is the last entry of the scratch preview and contributes no message.
			const expectedEntries = viaScratchManager.contextEntries.slice(0, -1);
			expect(viaScratchManager.contextEntries.at(-1)?.sourceEntry).toMatchObject({ customType: "preview-probe" });
			expect(preview.contextEntries.map((entry) => entry.sourceEntry)).toEqual(
				expectedEntries.map((entry) => entry.sourceEntry),
			);
			expect(
				preview.contextEntries.every((entry, index) => entry.sourceEntry === expectedEntries[index].sourceEntry),
			).toBe(true);
			expect(preview.contextEntries.map((entry) => entry.messages)).toEqual(
				expectedEntries.map((entry) => entry.messages),
			);
			expect(preview.contextMessages).toEqual(viaScratchManager.contextMessages);
			expect(preview.llmMessages).toEqual(viaScratchManager.llmMessages);
			expect(preview.pendingMessages).toEqual(viaScratchManager.pendingMessages);
			expect(preview.canContinue).toBe(viaScratchManager.canContinue);
			// Neither preview appended to the session.
			expect(harness.sessionManager.getEntries()).toEqual(entriesBefore);
		},
	);

	it.each([
		{ name: "an empty id", id: "" },
		{ name: "no id", id: undefined },
	])(
		"previews a journal whose only message has $name through the scratch manager: nothing to continue from",
		async ({ id }) => {
			// The leaf id of such a journal is not an entry's: the leaf's branch is empty, while the
			// session's own projection falls back to the last entry.
			const dir = mkdtempSync(join(tmpdir(), "pi-boundary-preview-test-"));
			tempDirs.push(dir);
			const file = join(dir, "malformed.jsonl");
			const at = new Date(0).toISOString();
			const header = { type: "session", version: 3, id: "malformed-session", timestamp: at, cwd: dir };
			const message = {
				type: "message",
				id,
				parentId: null,
				timestamp: at,
				message: userMsg("malformed-id message"),
			};
			writeFileSync(file, `${JSON.stringify(header)}\n${JSON.stringify(message)}\n`);
			const harness = await createHarness({ sessionManager: SessionManager.open(file, dir) });
			harnesses.push(harness);
			expect(harness.sessionManager.getEntryCount()).toBe(1);
			expect(harness.sessionManager.getBranch()).toEqual([]);
			const scratchManagers = vi.spyOn(SessionManager, "inMemory");

			for (const boundary of ["turn_end", "agent_before_settle"] as const) {
				const preview = buildPreview(harness, [], boundary);
				const viaScratchManager = buildPreview(harness, [probe], boundary);

				expect(preview.contextEntries).toEqual([]);
				expect(preview.contextMessages).toEqual([]);
				expect(preview.canContinue).toBe(false);
				expect(viaScratchManager.contextEntries.slice(0, -1)).toEqual([]);
				expect(viaScratchManager.contextMessages).toEqual([]);
				expect(viaScratchManager.canContinue).toBe(false);
			}
			expect(scratchManagers.mock.calls.length).toBe(4);
		},
	);

	it("gives a new list on every call, so one handler's edit of the preview does not reach the next", async () => {
		const harness = await createHarness({ sessionManager: sessions["a compaction"]() });
		harnesses.push(harness);
		const scratchManagers = vi.spyOn(SessionManager, "inMemory");

		const first = buildPreview(harness, [], "turn_end");
		const length = first.contextMessages.length;
		first.contextMessages.length = 0;
		first.contextEntries.length = 0;
		const second = buildPreview(harness, [], "turn_end");

		expect(scratchManagers).not.toHaveBeenCalled();
		expect(second.contextMessages).toHaveLength(length);
		expect(second.contextEntries).not.toHaveLength(0);
	});

	it("fails without a session header as it does with drafts", async () => {
		const harness = await createHarness({
			sessionManager: sessions["a plain conversation ending with an assistant message"](),
		});
		harnesses.push(harness);
		vi.spyOn(harness.sessionManager, "getHeader").mockReturnValue(null);
		const failure = (drafts: SessionBoundaryDraft[]): unknown => {
			try {
				buildPreview(harness, drafts, "turn_end");
			} catch (error) {
				return error;
			}
			return undefined;
		};

		const withDrafts = failure([probe]);
		const withoutDrafts = failure([]);

		expect(withDrafts).toBeInstanceOf(Error);
		expect(withoutDrafts).toEqual(withDrafts);
	});

	// Related to #10515: the preview is still rebuilt after each handler, without a scratch manager.
	it("builds no scratch session manager during a turn whose boundary handlers propose nothing", async () => {
		const seen: Array<{ boundary: Boundary; messages: unknown; session: unknown }> = [];
		const sessionManager = SessionManager.inMemory();
		const harness = await createHarness({
			sessionManager,
			extensionFactories: [
				(pi) => {
					const record = (boundary: Boundary, context: BoundaryContextPreview): void => {
						seen.push({
							boundary,
							messages: context.contextMessages,
							session: sessionManager.buildSessionProjection().messages,
						});
					};
					pi.on("turn_end", (event) => record("turn_end", event.context));
					pi.on("agent_before_settle", (event) => record("agent_before_settle", event.context));
				},
				(pi) => {
					pi.on("turn_end", () => undefined);
				},
			],
		});
		harnesses.push(harness);
		harness.setResponses([fauxAssistantMessage("answer")]);
		const scratchManagers = vi.spyOn(SessionManager, "inMemory");

		await harness.session.prompt("question");

		expect(scratchManagers).not.toHaveBeenCalled();
		expect(seen.map((preview) => preview.boundary)).toEqual(["turn_end", "agent_before_settle"]);
		for (const preview of seen) expect(preview.messages).toEqual(preview.session);
	});
});
