// The agent to agent page (`web.tsx`, `inbox-setting.tsx`, `network-note.tsx`) in a page of its own on the real server,
// Pi's Agent to agent tools and a session below it: the Settings part words its tools as a person would (the note, one
// row per tool, then Agents in here can change this), and at a session ends with its inbox (its default named, Private's
// too) that a holder of Edit sets with a pick and anyone else reads, Not available where it is refused; none at a place.
// The note on Share draws the agent network in effect as the server's `NetworkInEffect` shows it (the rules that decide
// it are `network-object.test.ts`'s): named by its place in the reader's words (Pi as Global), in a session's words or a
// place's; nothing on a thing's Share or while it shows none (mounted so, it leaves no member read and unused), back as
// it shows one; Not available where it or the place is refused, a failure in its words. The tools' steps in words: an
// inbox's as a read or a set by its arguments. At both widths: `web.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	agentTool,
	BACKGROUND_CONTEXT as context,
	type SessionId,
	sessionOf,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ThingPart, type ThingSettingsProps, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type SharePart, type SharePartProps, ShareParts } from "@earendil-works/pi-roam/v1/web/things";
import { type CardCall, ToolCards } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { gone, present, type Tree, worldPage } from "../../../test/world-page.tsx";
import { type MessagesId, MessagesKind } from "../contract.ts";
import { InboxSetting } from "../inbox-setting.tsx";
import { messages } from "../messages.ts";
import { NetworkInEffect, SessionInbox } from "../own.ts";

/** The parts at `slot` of Share, as its pages draw them. */
function SharePartsAt({ slot, ...props }: SharePartProps & { readonly slot: SharePart["slot"] }) {
	const parts = useRegistry(ShareParts) ?? [];
	return parts.filter((part) => part.slot === slot).map(({ part, component: Part }) => <Part key={part} {...props} />);
}

/** What a case opens: the reader's role in the session (none: not present there), and whether it is Private. */
type Seed = {
	readonly role?: "viewer" | "editor";
	readonly isPrivate?: boolean;
	readonly as?: "owner" | "outsider";
	/** What the case has to be so before the page opens. */
	readonly before?: (at: Tree & { readonly network: MessagesId }) => Promise<void>;
};

/** Pi with its network thing, and webshop > deploy (a session) below it. */
async function open({ role, isPrivate = false, as = "outsider", before }: Seed = {}) {
	const made = await worldPage(
		{ as, builtIns: ["things", "preferences", "transcript", "harness", "agent-to-agent"] },
		async (world) => {
			const { pi, place, role: gives, things } = world;
			const webshop = await place("Webshop", pi);
			const deploy: SessionId = sessionOf(await place("Deploy", webshop, SessionWorkspace));
			if (isPrivate) await things.setPrivate({ workspace: deploy, private: true });
			if (role !== undefined) await gives(isPrivate ? deploy : webshop, role);
			const network = (await things.placesIn(pi)).find(({ kind }) => kind === MessagesKind.name)!
				.thing as MessagesId;
			await before?.({ ...world, network });
			return { webshop, deploy, network, shutOut: () => gives(webshop, "none") };
		},
	);
	return { ...made, pi: made.page.pi };
}

/** Turns the network's tool `tool` on or off, as the machine's owner. */
const switches = (at: { readonly pi: Tree["pi"]; readonly network: MessagesId }, on: boolean) =>
	Promise.all(
		["send", "answer", "stop"].map((tool) =>
			ownerCalls(MessagesKind.name, { workspace: at.pi, thing: at.network }, "switchTool", { tool, on }),
		),
	);

/** The page's text. */
const text = () => document.body.textContent ?? "";

const INBOX = "[data-a2a-inbox]";
const NOTE = "[data-a2a-network]";
const NOT_AVAILABLE = "[data-things-not-available]";

describe("the kind's Settings part", () => {
	it("words its tools, and has no inbox at a place", async () => {
		const { page, pi, network } = await open({ as: "owner" });
		page.render(<ThingPart part="Settings" readOnly={false} thing={network} workspace={pi} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-switch]").length, 5, "the rows drawn"));
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-switch]")].map((each) => each.dataset.switch),
			["send", "answer", "stop", "list", "manage"],
		);
		assert.match(text(), /Message other sessions/);
		await page.loaded();
		assert.ok(document.querySelector(INBOX) === null, "no inbox at a place");
	});

	it("ends with the session's inbox there, its default named, set with a pick", async () => {
		const { page, deploy, network } = await open({ role: "editor" });
		page.render(<ThingPart part="Settings" readOnly thing={network} workspace={deploy} />);
		await page.screen.findByText("Messages from other sessions");
		assert.match(text(), /From any session of its agent network/);
		assert.match(text(), /Its default/);
		await page.loaded();
		await page.user.click(page.screen.getByText("Messages from other sessions"));
		await page.user.click(
			await page.screen.findByRole("menuitemradio", { name: "Only replies to its own messages" }),
		);
		await present('[data-a2a-inbox="replies"]');
		assert.deepEqual(
			page.calls.log.filter(({ method }) => method === "setInbox").map(({ contract, args }) => [contract, args[0]]),
			[[SessionInbox.name, { inbox: "replies" }]],
		);
	});

	it("names Private's default, read only without Edit", async () => {
		const { page, deploy, network } = await open({ role: "viewer", isPrivate: true });
		page.render(<ThingPart part="Settings" readOnly thing={network} workspace={deploy} />);
		await page.screen.findByText("Its default while Private: only replies");
		assert.match(text(), /Only replies to its own messages/);
		await page.loaded();
		assert.ok(page.screen.queryByRole("button", { name: /Messages from other sessions/ }) === null, "no pick");
	});

	it("says Not available where the inbox is refused, rather than nothing", async () => {
		const { page, deploy, shutOut } = await open({ role: "viewer" });
		// The part alone: the thing's face around it goes whole for someone who may not be there.
		page.render(<Inbox workspace={deploy} />);
		await present(INBOX);
		await shutOut();
		await present(NOT_AVAILABLE);
		await gone(INBOX);
	});

	it("says why where the inbox can't be read", async () => {
		const { page, deploy, network } = await open({ role: "viewer" });
		page.calls.refuseHolds(SessionInbox, "The inbox is down.");
		page.render(<ThingPart part="Settings" readOnly thing={network} workspace={deploy} />);
		assert.match((await present("[data-error-line]")).textContent ?? "", /The inbox is down\./);
		await page.loaded();
		assert.ok(document.querySelector(INBOX) === null, "no row");
	});
});

/** The inbox's part at `workspace`. */
function Inbox({ workspace }: Pick<ThingSettingsProps, "workspace">) {
	// SAFETY: the part reads where it is shown and nothing else of a face's props.
	return <InboxSetting {...({ workspace } as ThingSettingsProps)} />;
}

describe("the note on Share", () => {
	it("names the network in a session's words and a place's", async () => {
		const { page, webshop, deploy } = await open({ role: "viewer" });
		page.render(
			<>
				<SharePartsAt slot="share" workspace={deploy} />
				<SharePartsAt slot="invite" workspace={webshop} />
			</>,
		);
		await page.screen.findByText(
			"People here can message, read the answers of and stop the other sessions in the agent network of Global through its agent.",
		);
		await page.screen.findByText(
			"People here can message, read the answers of and stop the other sessions in the agent network of Global through the agents of the sessions here.",
		);
	});

	it("mounted with no network shown, leaves no hold's member read and unused", async () => {
		const { page, deploy, network } = await open({
			role: "viewer",
			before: async ({ pi, network }) => void (await switches({ pi, network }, false)),
		});
		// Beside the thing's Settings at the session, which holds the same place (one reference each per page). The case
		// ends with the page closed: a member read and never used fails it there.
		page.render(
			<>
				<SharePartsAt slot="share" workspace={deploy} />
				<ThingPart part="Settings" readOnly thing={network} workspace={deploy} />
			</>,
		);
		await present(INBOX);
		await page.loaded();
		assert.ok(document.querySelector(NOTE) === null);
	});

	it("says Not available where the network in effect is refused", async () => {
		// Never present in the session.
		const { page, deploy } = await open();
		page.render(<SharePartsAt slot="share" workspace={deploy} />);
		await present(NOT_AVAILABLE);
		await page.loaded();
		assert.ok(document.querySelector(NOTE) === null, "no note naming nothing");
	});

	it("says why where the network in effect can't be read", async () => {
		const { page, deploy } = await open({ role: "viewer" });
		page.calls.refuseHolds(NetworkInEffect, "The network is down.");
		page.render(<SharePartsAt slot="share" workspace={deploy} />);
		assert.match((await present("[data-error-line]")).textContent ?? "", /The network is down\./);
		await page.loaded();
		assert.ok(document.querySelector(NOTE) === null, "no note naming nothing");
	});

	it("says Not available where the place itself is refused", async () => {
		const { page, deploy, shutOut } = await open({ role: "viewer" });
		page.render(<SharePartsAt slot="share" workspace={deploy} />);
		await page.screen.findByText(/other sessions in the agent network of Global/);
		await shutOut();
		await present(NOT_AVAILABLE);
		await gone(NOTE);
	});

	it("says why where the place can't be read, though the network in effect can", async () => {
		const { page, deploy } = await open({ role: "viewer" });
		page.calls.refuseHolds(Workspace, "The place is down.");
		page.render(<SharePartsAt slot="share" workspace={deploy} />);
		assert.match((await present("[data-error-line]")).textContent ?? "", /The place is down\./);
		await page.loaded();
		assert.ok(
			page.frames.holds().some(({ contract }) => contract === NetworkInEffect.name),
			"the network in effect is held",
		);
		assert.ok(document.querySelector(NOTE) === null, "no note");
	});

	it("says nothing on a thing's Share, and goes while no network is shown, back as one is", async () => {
		const at = await open({ role: "viewer" });
		at.page.render(
			<>
				<SharePartsAt slot="share" thing={at.network} workspace={at.deploy} />
				<SharePartsAt slot="share" workspace={at.webshop} />
			</>,
		);
		const notes = () => document.querySelectorAll(NOTE).length;
		await present(NOTE);
		await at.page.loaded();
		assert.equal(notes(), 1, "the place's note alone, none on the thing's Share");
		await switches(at, false);
		await waitFor(() => assert.equal(notes(), 0, "gone while none is shown"));
		await switches(at, true);
		await waitFor(() => assert.equal(notes(), 1, "back as one is"));
	});
});

describe("the tools' steps", () => {
	it("words each tool, an inbox's step as a read or a set by its arguments", async () => {
		const { page, deploy } = await open({ role: "viewer" });
		const cards = (await page.host.registry(ToolCards, context)).value;
		const card = (verb: string) => cards.get(agentTool(MessagesKind.name, verb))?.value.card;
		const call = (verb: string, value: Record<string, string>): CardCall => ({
			name: agentTool(MessagesKind.name, verb),
			args: { kind: "object", value },
			status: "done",
			session: deploy,
		});
		const reads = call("inbox", { session: "s" });
		const sets = call("inbox", { session: "s", inbox: "replies" });
		assert.deepEqual(card("inbox")?.describe?.(reads), { kind: "tool", verb: messages.message("cardInboxRead") });
		assert.deepEqual(card("inbox")?.describe?.(sets), { kind: "tool", verb: messages.message("cardInboxSet") });
		assert.deepEqual(card("inbox")?.running?.(sets), { kind: "tool", verb: messages.message("cardInboxSetting") });
		for (const verb of ["send", "answer", "stop", "list"]) assert.ok(card(verb)?.describe !== undefined, verb);
	});
});
