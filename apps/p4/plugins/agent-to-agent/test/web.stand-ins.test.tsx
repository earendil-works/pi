// The agent to agent page on page stand-ins (`web.tsx`, `inbox-setting.tsx`, `network-note.tsx`), Pi's Agent to agent
// thing and a session below it: the Settings part words its tools as a person would (the note, one row per tool, then
// Agents pick their own tools), and at a session ends with its inbox (its default named, Private's too) that a holder
// of Edit sets with a pick and anyone else reads, Not available where it is refused; none at a place. The note on Share
// names the agent network (by the place its thing lives at, Pi as Global) in a session's words or a place's, says
// nothing on a thing's Share, and goes while messaging, reading answers and stopping are all switched off (mounted so,
// it leaves no member read and unused); Not available where the place can't be named or is refused. The tools' steps in
// words: an inbox's as a read or a set by its arguments.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { agentTool, allow, constant, BACKGROUND_CONTEXT as context, deny, sessionOf } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { ThingPart } from "@earendil-works/p4/v1/web";
import { SharePartsAt } from "@earendil-works/p4/v1/web/things";
import { type CardCall, ToolCards } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { type InboxState, MessagesKind } from "../contract.ts";
import { messages } from "../messages.ts";
import { SessionInbox } from "../own.ts";

const pi = ids.workspace("pi");
const webshop = ids.workspace("webshop");
const deploy = ids.workspace("deploy");
const network = ids.thing("network", MessagesKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The network thing's switches off, as the open page's stand-in serves them. */
let disabled: ReturnType<typeof standInValue<Switch[]>>;

/** One of the kind's switches. */
type Switch = "send" | "answer" | "stop" | "list" | "manage";

/** What a case seeds: the switches off, the session's inbox, whether the reader may set it, whether it is Private. */
type Seed = {
	readonly off?: Switch[];
	readonly inbox?: InboxState;
	readonly admits?: "edit" | "read" | "none";
};

/**
 * Pi (stored as "Root": the reader's word for it is Global) with its network thing, and webshop > deploy (a session)
 * below it, Anna holding deploy's inbox as `admits` says (Edit by default; `none`: refused).
 */
async function open({ off = [], inbox = DEFAULT, admits = "edit" }: Seed = {}): Promise<PageStandIns> {
	disabled = standInValue<Switch[]>(off);
	const shown = standInValue<InboxState>(inbox);
	const sessionInbox: StandIn = {
		serve: (host, calls) =>
			host.serve(
				SessionInbox,
				(_params, _principal, _admitted, self) => ({
					inbox: shown.watch(self),
					setInbox: async (args, ctx) => {
						calls.record({
							contract: SessionInbox.name,
							params: { session: sessionOf(deploy) },
							method: "setInbox",
							args,
						});
						shown.set({ inbox: args.inbox, set: true, private: shown.value.private });
						void ctx;
						return shown.value;
					},
				}),
				{ admit: () => constant(ADMISSIONS[admits]) },
			),
	};
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			builtIns: ["things", "preferences", "transcript", "harness", "agent-to-agent"],
			viewport: DESKTOP,
			kinds: [MessagesKind],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: network, kind: MessagesKind.name, name: "Agent to agent", ticks: ["read", "edit"] }],
				children: [
					{
						workspace: webshop,
						kind: ids.kind("p4-test.place"),
						name: "Webshop",
						children: [{ workspace: deploy, kind: SessionWorkspace.name, name: "Deploy" }],
					},
				],
			},
			serve: [
				standIn(MessagesKind, ({ self }) => {
					const off = disabled;
					return {
						disabled: () => off.watch(self),
						switchTool: async ({ tool, on }) => {
							off.set(on ? off.value.filter((each) => each !== tool) : [...off.value, tool]);
							return off.value;
						},
						// The broker and the inbox's methods: the page never calls them.
						...UNCALLED,
					};
				}),
				sessionInbox,
			],
		},
		context,
	);
	return page;
}

const DEFAULT: InboxState = { inbox: "open", set: false, private: false };

/** The inbox's admission by what a case seeds. */
const ADMISSIONS = {
	edit: allow({ granted: ["edit"] as const }),
	read: allow({}),
	none: deny("test: not present in this session"),
};

/** A method the page never calls: refused, so a call would fail its case. */
const never = async (): Promise<never> => {
	throw new Error("test: the page called a broker method");
};

/** The kind's methods besides its switches, none of them the page's. */
const UNCALLED = {
	send: never,
	answer: never,
	stop: never,
	list: never,
};

/** The page's text. */
const text = () => document.body.textContent ?? "";

describe("the kind's Settings part", () => {
	it("words its tools, and has no inbox at a place", async () => {
		const p = await open();
		p.render(<ThingPart part="Settings" readOnly={false} thing={network} workspace={pi} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 5, "the rows drawn"));
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-switch]")].map((each) => each.dataset.switch),
			["send", "answer", "stop", "list", "manage"],
		);
		assert.match(text(), /Message other sessions/);
		assert.ok(document.querySelector("[data-a2a-inbox]") === null, "no inbox at a place");
		assert.deepEqual(p.errors, []);
	});

	it("ends with the session's inbox there, its default named, set with a pick", async () => {
		const p = await open();
		p.render(<ThingPart part="Settings" readOnly thing={network} workspace={deploy} />);
		await p.screen.findByText("Messages from other sessions");
		assert.match(text(), /From any session of its agent network/);
		assert.match(text(), /Its default/);
		await p.user.click(p.screen.getByText("Messages from other sessions"));
		await p.user.click(await p.screen.findByRole("menuitemradio", { name: "Only replies to its own messages" }));
		await waitFor(() =>
			assert.deepEqual(
				p.log.calls.filter(({ method }) => method === "setInbox").map(({ args }) => args),
				[{ inbox: "replies" }],
			),
		);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-a2a-inbox]")?.getAttribute("data-a2a-inbox"), "replies"),
		);
		assert.deepEqual(p.errors, []);
	});

	it("names Private's default, read only without Edit", async () => {
		const p = await open({ inbox: { inbox: "replies", set: false, private: true }, admits: "read" });
		p.render(<ThingPart part="Settings" readOnly thing={network} workspace={deploy} />);
		await p.screen.findByText("Its default while Private: only replies");
		assert.match(text(), /Only replies to its own messages/);
		assert.ok(p.screen.queryByRole("button", { name: /Messages from other sessions/ }) === null, "no pick");
		assert.deepEqual(p.errors, []);
	});

	it("says Not available where the inbox is refused, rather than nothing", async () => {
		const p = await open({ admits: "none" });
		p.render(<ThingPart part="Settings" readOnly thing={network} workspace={deploy} />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null, "said"));
		assert.ok(document.querySelector("[data-a2a-inbox]") === null, "no row");
		assert.deepEqual(p.errors, []);
	});
});

describe("the note on Share", () => {
	it("names the network in a session's words and a place's", async () => {
		const p = await open();
		p.render(
			<>
				<SharePartsAt slot="share" workspace={deploy} />
				<SharePartsAt slot="invite" workspace={webshop} />
			</>,
		);
		await p.screen.findByText(
			"People here can message, read the answers of and stop the other sessions in the agent network of Global through its agent.",
		);
		await p.screen.findByText(
			"People here can message, read the answers of and stop the other sessions in the agent network of Global through the agents of the sessions here.",
		);
		assert.deepEqual(p.errors, []);
	});

	it("mounted with messaging, answers and stopping all off, leaves no hold's member read and unused", async () => {
		const p = await open({ off: ["send", "answer", "stop"] });
		// Beside the thing's Settings at the session, which holds the same thing and place (one reference each per
		// page): once its inbox row shows, the note's holds have answered too.
		p.render(
			<>
				<SharePartsAt slot="share" workspace={deploy} />
				<ThingPart part="Settings" readOnly thing={network} workspace={deploy} />
			</>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-a2a-inbox]") !== null, "both held"));
		// `close` throws on a member read and never used, as the page unmounts.
		assert.ok(document.querySelector("[data-a2a-network]") === null);
		page = undefined;
		await p.close(context);
		assert.deepEqual(p.errors, []);
	});

	it("says Not available where the network's place can't be named", async () => {
		const p = await open();
		p.render(<SharePartsAt slot="share" workspace={deploy} />);
		await p.screen.findByText(/other sessions in the agent network of Global/);
		p.behavior.setTicks(pi, "none");
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null, "said"));
		assert.ok(document.querySelector("[data-a2a-network]") === null, "no note naming nothing");
		assert.deepEqual(p.errors, []);
	});

	it("says Not available where the place itself is refused", async () => {
		const p = await open();
		p.render(<SharePartsAt slot="share" workspace={deploy} />);
		await p.screen.findByText(/other sessions in the agent network of Global/);
		p.behavior.setTicks(deploy, "none");
		await waitFor(() => assert.ok(document.querySelector("[data-things-not-available]") !== null, "said"));
		assert.deepEqual(p.errors, []);
	});

	it("says nothing on a thing's Share, and goes while messaging, answers and stopping are all off", async () => {
		const p = await open();
		p.render(
			<>
				<SharePartsAt slot="share" thing={network} workspace={deploy} />
				<SharePartsAt slot="share" workspace={webshop} />
			</>,
		);
		const notes = () => document.querySelectorAll("[data-a2a-network]").length;
		await waitFor(() => assert.equal(notes(), 1, "the place's note alone, none on the thing's Share"));
		disabled.set(["send", "answer", "stop"]);
		await waitFor(() => assert.equal(notes(), 0, "gone while they are off"));
		disabled.set(["send", "answer"]);
		await waitFor(() => assert.equal(notes(), 1, "back with stopping on"));
		assert.deepEqual(p.errors, []);
	});
});

describe("the tools' steps", () => {
	it("words each tool, an inbox's step as a read or a set by its arguments", async () => {
		const p = await open();
		const cards = (await p.host.registry(ToolCards, context)).value;
		const card = (verb: string) => cards.get(agentTool(MessagesKind.name, verb))?.value.card;
		const call = (verb: string, value: Record<string, string>): CardCall => ({
			name: agentTool(MessagesKind.name, verb),
			args: { kind: "object", value },
			status: "done",
			session: sessionOf(deploy),
		});
		const reads = call("inbox", { session: "s" });
		const sets = call("inbox", { session: "s", inbox: "replies" });
		assert.deepEqual(card("inbox")?.describe?.(reads), { kind: "tool", verb: messages.message("cardInboxRead") });
		assert.deepEqual(card("inbox")?.describe?.(sets), { kind: "tool", verb: messages.message("cardInboxSet") });
		assert.deepEqual(card("inbox")?.running?.(sets), { kind: "tool", verb: messages.message("cardInboxSetting") });
		for (const verb of ["send", "answer", "stop", "list"]) assert.ok(card(verb)?.describe !== undefined, verb);
	});
});
