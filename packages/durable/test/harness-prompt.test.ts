import type { SystemMessage, Tool } from "@earendil-works/pi-ai";
import { declarationsEqual, getCurrentTools, toToolDeclaration } from "@earendil-works/pi-ai/utils/transcript";
import {
	type ContextView,
	type Conversation,
	createRegistry,
	defineExtension,
	type EntryId,
	MemoryStorage,
	type PromptInput,
	type PromptSection,
	SystemEntry,
	type ToolRegistration,
	wrapSection,
} from "@earendil-works/pi-durable";
import { obj } from "@earendil-works/pi-schema";
import { describe, expect, it } from "vitest";
import { resolveAgent, resolveSettings } from "../src/harness/agent.ts";
import { planSystemEntry, renderSections, replaySections } from "../src/harness/prompt.ts";
import { addSection, openHarness, user } from "./harness-support.ts";
import { context } from "./session-support.ts";

type Planned = { readonly sections: Record<string, string | null>; readonly omit?: readonly EntryId[] };

/** The sections the model has now, in the order it has them: the conversation's system messages replayed. */
async function shownOrder(conversation: Conversation): Promise<string[]> {
	return [...replaySections((await conversation.context(context)).messages).keys()];
}

/** Whether planning against `view` writes a baseline: a head marker with no `pi.system` entry after it. */
function rebaselines(view: ContextView): boolean {
	const head = view.head;
	return head !== undefined && !view.entries.some((entry) => SystemEntry.is(entry) && entry.id > head.id);
}

/** Plans against `conversation`'s context and appends the entry, if any: the view planned against and the entry. */
async function planAndAppend(
	conversation: Conversation,
	desired: Record<string, string>,
	tools: readonly Tool[],
): Promise<{ readonly view: ContextView; readonly draft: ReturnType<typeof planSystemEntry> }> {
	const view = await conversation.context(context);
	const draft = planSystemEntry(view, new Map(Object.entries(desired)), tools, 7);
	if (draft !== undefined)
		await conversation.commit((tx) => tx.appendEntry(SystemEntry, conversation.id, draft), context);
	return { view, draft };
}

/**
 * Plan against the current context, append the plan, and check that replay then yields `desired`'s values: after a head
 * cut (a baseline) in `desired`'s order, otherwise with the sections shown before keeping their places and the new ones
 * after them. The planned entry as a list (none or one).
 */
async function apply(conversation: Conversation, desired: Record<string, string>): Promise<Planned[]> {
	const { view, draft } = await planAndAppend(conversation, desired, []);
	const replayed = replaySections((await conversation.context(context)).messages);
	expect(Object.fromEntries(replayed)).toEqual(desired);
	if (rebaselines(view)) expect([...replayed.keys()]).toEqual(Object.keys(desired));
	else {
		const kept = [...replaySections(view.messages).keys()].filter((key) => key in desired);
		expect([...replayed.keys()].slice(0, kept.length)).toEqual(kept);
	}
	if (draft === undefined) return [];
	const message = draft.model![0] as SystemMessage;
	expect(message).toMatchObject({ role: "system", content: "", timestamp: 7 });
	const omit = draft.edits?.map((edit) => {
		expect(edit.action).toBe("omit");
		return edit.target;
	});
	return [omit === undefined ? { sections: message.sections! } : { sections: message.sections!, omit }];
}

async function root(): Promise<Conversation> {
	const { harness } = await openHarness(new MemoryStorage());
	return harness.root(context);
}

async function lastSystemId(conversation: Conversation): Promise<EntryId> {
	const page = await conversation.entries({}, 100, undefined, context);
	return page.items.find((entry) => entry.kind === "pi.system")!.id;
}

async function marker(conversation: Conversation, head: EntryId | "self"): Promise<EntryId> {
	return conversation.commit(
		async (tx) => (await tx.appendEntry(conversation.id, { kind: "summary", head, model: [user("summary")] })).id,
		context,
	);
}

function section(key: string, render: PromptSection<ToolRegistration>["render"], tag?: boolean) {
	return tag === undefined ? { key, render } : { key, render, tag };
}

const input: PromptInput<ToolRegistration> = {
	conversationId: 1 as never,
	agent: { thinkingLevel: "off", extensions: [], tools: [], callable: [], deferred: [], sections: [] },
	env: undefined,
	shown: {},
	read: { snapshot: async () => undefined, snapshotAsOf: async () => undefined },
};

describe("system prompt preparation", () => {
	it("renders sections in order with tags, omissions, wrappers, and failures", async () => {
		const registry = createRegistry();
		addSection(registry, "preamble", () => "You are helpful.", { tag: false });
		addSection(registry, "cwd", async () => "/repo");
		addSection(registry, "skipped", () => undefined);
		addSection(registry, "failing", () => {
			throw new Error("render failed");
		});
		addSection(registry, "new-failing", () => {
			throw new Error("also failed");
		});
		registry.install(
			defineExtension({
				name: "git",
				wraps: [
					wrapSection("cwd", (inner) => ({
						...inner,
						render: async (value, ctx) => `${await inner.render(value, ctx)} (git)`,
					})),
				],
			}),
		);
		const reports: unknown[] = [];
		const shown = new Map([
			["failing", "<failing>\nold\n</failing>"],
			["cwd", "stale"],
		]);
		const agent = resolveAgent(undefined, registry.snapshot(), resolveSettings(undefined), (error) => {
			throw error;
		});
		const desired = await renderSections(agent.sections, input, shown, (error) => reports.push(error), context);
		expect([...desired]).toEqual([
			["preamble", "You are helpful."],
			["cwd", "<cwd>\n/repo (git)\n</cwd>"],
			["failing", "<failing>\nold\n</failing>"],
		]);
		expect(reports.map((error) => (error as Error).message)).toEqual(["render failed", "also failed"]);
	});

	it("propagates section errors after cancellation", async () => {
		const controller = new AbortController();
		controller.abort(new Error("cancelled"));
		const cancelled = { ...context, abortSignal: controller.signal };
		const failing = section("a", () => {
			throw new Error("cancelled");
		});
		await expect(renderSections([failing], input, new Map(), () => {}, cancelled)).rejects.toThrow("cancelled");
	});

	it("replays sections in place, deletes on null, and appends re-additions", () => {
		const system = (sections: Record<string, string | null>): SystemMessage => ({
			role: "system",
			content: "",
			sections,
			timestamp: 1,
		});
		const shown = replaySections([
			system({ a: "1", b: "2", c: "3" }),
			user("x"),
			system({ b: "20", a: null }),
			system({ a: "10" }),
		]);
		expect([...shown]).toEqual([
			["b", "20"],
			["c", "3"],
			["a", "10"],
		]);
	});

	it("emits minimal value patches, removals, and additions", async () => {
		const conversation = await root();
		expect(await apply(conversation, { a: "1", b: "2", c: "3" })).toEqual([{ sections: { a: "1", b: "2", c: "3" } }]);
		expect(await apply(conversation, { a: "1", b: "20", c: "3", d: "4" })).toEqual([
			{ sections: { b: "20", d: "4" } },
		]);
		expect(await apply(conversation, { a: "1", c: "3", d: "4" })).toEqual([{ sections: { b: null } }]);
		expect(await apply(conversation, { a: "1", c: "3", d: "4" })).toEqual([]);
		expect(await apply(conversation, {})).toEqual([{ sections: { a: null, c: null, d: null } }]);
	});

	it("sends nothing for order-only changes and patches new and returning sections as one key each, keeping the shown order", async () => {
		const conversation = await root();
		await apply(conversation, { a: "1", b: "2" });
		// The same values in another order: nothing to send.
		expect(await apply(conversation, { b: "2", a: "1" })).toEqual([]);
		expect(await shownOrder(conversation)).toEqual(["a", "b"]);
		// A section new before an existing one appends: one key, no removals.
		expect(await apply(conversation, { a: "1", x: "9", b: "2" })).toEqual([{ sections: { x: "9" } }]);
		expect(await shownOrder(conversation)).toEqual(["a", "b", "x"]);
		const readded = await root();
		await apply(readded, { a: "1", b: "2", c: "3" });
		expect(await apply(readded, { a: "1", c: "3" })).toEqual([{ sections: { b: null } }]);
		// Coming back, it appends after `c`.
		expect(await apply(readded, { a: "1", b: "2", c: "3" })).toEqual([{ sections: { b: "2" } }]);
		expect(await shownOrder(readded)).toEqual(["a", "c", "b"]);
		// The next baseline restores the desired order.
		await marker(readded, "self");
		expect(await apply(readded, { a: "1", b: "2", c: "3" })).toEqual([{ sections: { a: "1", b: "2", c: "3" } }]);
		expect(await shownOrder(readded)).toEqual(["a", "b", "c"]);
	});

	it("rebaselines after a head marker, omitting retained deltas on both sides of it", async () => {
		const conversation = await root();
		await apply(conversation, { a: "1", b: "2" });
		await conversation.commit(
			(tx) => tx.appendEntry(conversation.id, { kind: "pi.user", model: [user("hi")] }),
			context,
		);
		await apply(conversation, { a: "1", b: "20" });
		const delta = await lastSystemId(conversation);
		// The head keeps the delta but cuts its baseline: replay alone would show only `b`.
		await marker(conversation, delta);
		expect(await apply(conversation, { a: "1", b: "20" })).toEqual([
			{ sections: { a: "1", b: "20" }, omit: [delta] },
		]);
		const baseline = await lastSystemId(conversation);
		// A system entry follows the marker now, so later changes are ordinary patches.
		expect(await apply(conversation, { a: "1", b: "21" })).toEqual([{ sections: { b: "21" } }]);
		const after = await lastSystemId(conversation);
		// A second marker keeps deltas from both sides of the first one.
		await marker(conversation, delta);
		expect(await apply(conversation, { a: "1", b: "21" })).toEqual([
			{ sections: { a: "1", b: "21" }, omit: [delta, baseline, after] },
		]);
	});

	it("writes a complete post-head baseline even when replay already matches", async () => {
		const conversation = await root();
		await apply(conversation, { a: "1" });
		const baseline = await lastSystemId(conversation);
		await marker(conversation, baseline);
		expect(await apply(conversation, { a: "1" })).toEqual([{ sections: { a: "1" }, omit: [baseline] }]);
		await marker(conversation, "self");
		expect(await apply(conversation, {})).toEqual([{ sections: {} }]);
		expect(await apply(conversation, {})).toEqual([]);
	});
});

describe("tool loadout preparation", () => {
	const declaration = (name: string, description = name): Tool => ({
		name,
		description,
		parameters: obj({}),
	});

	/** The tools the model is offered now, by name, in the order it has them. */
	async function offeredOrder(conversation: Conversation): Promise<string[]> {
		return getCurrentTools((await conversation.context(context)).messages).map((tool) => tool.name);
	}

	/**
	 * Plan tools only, append the plan, check that replay offers `tools`' declarations (after a head cut, a baseline, in
	 * `tools`' order; otherwise the ones offered before and unchanged keeping their places, the rest after them), and
	 * return the planned entry's changes as a list (none or one).
	 */
	async function applyTools(
		conversation: Conversation,
		tools: readonly Tool[],
		sections: Record<string, string> = {},
	): Promise<{ removed?: string[]; added?: string[]; sections?: Record<string, string | null> }[]> {
		const { view, draft } = await planAndAppend(conversation, sections, tools);
		const offered = getCurrentTools((await conversation.context(context)).messages);
		const byName = (list: readonly Tool[]) => Object.fromEntries(list.map((tool) => [tool.name, tool]));
		expect(byName(offered)).toEqual(byName(tools.map(toToolDeclaration)));
		const names = (list: readonly Tool[]) => list.map((tool) => tool.name);
		if (rebaselines(view)) expect(names(offered)).toEqual(names(tools));
		else {
			const unchanged = getCurrentTools(view.messages).filter((tool) =>
				tools.some((next) => declarationsEqual(next, tool)),
			);
			expect(names(offered).slice(0, unchanged.length)).toEqual(names(unchanged));
		}
		if (draft === undefined) return [];
		const message = draft.model![0] as SystemMessage;
		return [
			{
				...(message.toolsRemoved === undefined ? {} : { removed: message.toolsRemoved.map((tool) => tool.name) }),
				...(message.toolsAdded === undefined ? {} : { added: message.toolsAdded.map((tool) => tool.name) }),
				...(message.sections === undefined ? {} : { sections: message.sections }),
			},
		];
	}

	it("adds, removes and replaces changed declarations, keeping the offered order", async () => {
		const conversation = await root();
		const [a, b, c] = [declaration("a"), declaration("b"), declaration("c")];
		expect(await applyTools(conversation, [a, b])).toEqual([{ added: ["a", "b"] }]);
		expect(await applyTools(conversation, [a, b])).toEqual([]);
		expect(await applyTools(conversation, [a, b, c])).toEqual([{ added: ["c"] }]);
		expect(await applyTools(conversation, [a, c])).toEqual([{ removed: ["b"] }]);
		// A changed declaration is removed and re-added: it moves to the end, the others stay.
		const a2 = declaration("a", "changed");
		expect(await applyTools(conversation, [a2, c])).toEqual([{ removed: ["a"], added: ["a"] }]);
		expect(await offeredOrder(conversation)).toEqual(["c", "a"]);
		// The same declarations in another order: nothing to send.
		expect(await applyTools(conversation, [a2, c])).toEqual([]);
		// A tool new before an offered one appends: one addition, no removals.
		expect(await applyTools(conversation, [b, a2, c])).toEqual([{ added: ["b"] }]);
		expect(await offeredOrder(conversation)).toEqual(["c", "a", "b"]);
		expect(await applyTools(conversation, [])).toEqual([{ removed: ["c", "a", "b"] }]);
	});

	it("puts tool changes on the section entry and re-declares every tool in order after a head cut", async () => {
		const conversation = await root();
		const [a, b, c] = [declaration("a"), declaration("b"), declaration("c")];
		expect(await applyTools(conversation, [a], { x: "1", y: "2" })).toEqual([
			{ added: ["a"], sections: { x: "1", y: "2" } },
		]);
		const kept = await conversation.commit(
			(tx) => tx.appendEntry(conversation.id, { kind: "pi.user", model: [user("keep")] }),
			context,
		);
		// A section order change alone sends nothing: the tool change has an entry of its own.
		expect(await applyTools(conversation, [a, b], { y: "2", x: "1" })).toEqual([{ added: ["b"] }]);
		// A section and a tool change share one entry.
		expect(await applyTools(conversation, [a, b, c], { y: "2", x: "10" })).toEqual([
			{ added: ["c"], sections: { x: "10" } },
		]);
		// A tool order change alone sends nothing either.
		expect(await applyTools(conversation, [c, b, a], { y: "2", x: "10" })).toEqual([]);
		// A head keeping the deltas that declared `b` and `c` (offered as a, b, c): the baseline omits them and declares
		// every tool in the desired order.
		await marker(conversation, kept.id);
		expect(await applyTools(conversation, [c, b, a], { y: "2", x: "10" })).toEqual([
			{ added: ["c", "b", "a"], sections: { y: "2", x: "10" } },
		]);
		expect(await offeredOrder(conversation)).toEqual(["c", "b", "a"]);
		// After a head that cuts everything, the same.
		await marker(conversation, "self");
		expect(await applyTools(conversation, [c, b, a], { y: "2", x: "10" })).toEqual([
			{ added: ["c", "b", "a"], sections: { y: "2", x: "10" } },
		]);
	});
});
