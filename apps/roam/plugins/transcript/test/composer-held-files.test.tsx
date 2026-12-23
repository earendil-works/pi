// Files held by a composer outside a session (the new-session screen's: `composer.tsx` with `uploads.ts`) on page
// stand-ins, with an `attach` part of the case's own: Attach shows; an attached file is a pending chip with its name and
// size, uploading nothing; one over the limit is left out, said; a send gives its host `handOver`, and a refusal before
// the host handed it over puts the message back with its files held again; handed over, the message has left the field
// for good, its files on their way (the wait said above the field until they go over into the session); a send handed
// over after the page's hold of the handed sends ended comes back, said. Where a handed send goes on (its session's
// transcript, its files uploading there, a failure back into that session's composer): `coding/test/start-handover.stand-ins.test.tsx`.
// A removed chip's file goes: `uploads.test.tsx`. The real start screen: `coding/test/start-attach.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, sessionOf } from "@earendil-works/pi-roam/v1";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { createRef, useEffect } from "react";
import { MessageComposer } from "../composer.tsx";
import {
	type AttacherProps,
	type ComposerHandle,
	type ComposerPart,
	composerPart,
	type HandOver,
} from "../contract.web.ts";
import { HandedSendsHold } from "../handed-sends.tsx";
import { ATTACH_MAX } from "../uploads.ts";
import { attachStandIn } from "./attach-stand-in.ts";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** The session a case's send makes. */
const MADE = ids.session("made");

/** The slots of a new-session screen's composer. */
const SLOTS: readonly ComposerPart["slot"][] = ["footer", "suggestions", "attach"];

/** The case's attach part's uploads. */
let probe = attachStandIn();

/** The case's `attach` part: nothing outside a session, else the probe's uploads. */
function ProbeAttacher({ where, report }: AttacherProps) {
	useEffect(() => {
		if (where.session === undefined) report({ kind: "none", why: "outside a session" });
		else report({ kind: "attach", attach: probe.attach });
	}, [where, report]);
	return null;
}

const PROBE = defineFacet((_host, self) => {
	composerPart(self, { slot: "attach", part: "attach-probe.attach", component: ProbeAttacher });
	return {};
});

/** A send the composer made: its parts and its handover. */
type Sent = { readonly parts: readonly SendPart[]; readonly handOver: HandOver | undefined };

/** The composer's field. */
const field = () => document.querySelector<HTMLElement>("[data-message]")!;

/** The element `selector` finds, once there. */
const present = (selector: string) =>
	waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});

describe("a composer outside a session holding files", () => {
	let page: PageStandIns;
	const handle = createRef<ComposerHandle>();
	const sent: Sent[] = [];
	// What the host's send does with a send: hands it over to the session it made, or refuses it.
	let host: (send: Sent) => Promise<unknown>;

	/** The composer as the start screen places it, its sends going to `host`. */
	const composer = () => (
		<MessageComposer
			draft="start/pi"
			ref={handle}
			send={(parts, _how, _ctx, handOver) => {
				const send: Sent = { parts, handOver };
				sent.push(send);
				return host(send);
			}}
			slots={SLOTS}
			where={{ workspace: pi }}
		/>
	);

	beforeEach(async () => {
		probe = attachStandIn();
		sent.length = 0;
		host = async (send) => send.handOver?.(sessionOf(MADE));
		page = await opened();
	});

	/** A page as Anna with the case's `attach` part, its storage seeded with `storage`. */
	async function opened(storage: Readonly<Record<string, string>> = {}): Promise<PageStandIns> {
		const made = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				as: { person: anna, name: "Anna" },
				builtIns: ["things", "preferences", "transcript"],
				facets: [{ name: "attach-probe", facet: PROBE }],
				storage,
			},
			context,
		);
		// jsdom has no animations; the composer's scroller asks for them.
		Element.prototype.getAnimations = () => [];
		return made;
	}

	/**
	 * Renders the composer, beside the page's hold of the handed sends with `hold` (a send handed over then goes on into
	 * its session, which this page doesn't have: it comes back).
	 */
	async function open(hold: boolean): Promise<void> {
		page.render(
			hold ? (
				<>
					<HandedSendsHold />
					{composer()}
				</>
			) : (
				composer()
			),
		);
		await page.screen.findByRole("textbox", { name: "Message" });
	}

	afterEach(async () => {
		await page.close(context);
	});

	/** Attaches `files` through the composer's handle, once it can. */
	async function attach(files: readonly File[]): Promise<void> {
		await waitFor(() => assert.ok(handle.current?.attach !== undefined, "the composer attaches"));
		handle.current!.attach!(files);
	}

	/** Writes `text` into the field. */
	async function type(text: string): Promise<void> {
		if (document.activeElement !== field()) await page.user.click(field());
		insertText(field(), text);
	}

	/** Presses Send. */
	async function pressSend(): Promise<void> {
		const button = () => document.querySelector<HTMLButtonElement>("[data-composer-send]");
		await waitFor(() => assert.equal(button()?.disabled, false));
		await page.user.click(button()!);
	}

	it("shows Attach, holds a file as a pending chip with its size, uploads nothing, and leaves out one too large", async () => {
		await open(true);
		await present("[data-composer-attach]");
		await attach([new File(["0123456789"], "notes.txt"), { name: "big.zip", size: ATTACH_MAX + 1 } as File]);
		const chip = await present('[data-message] [data-chip-kind="upload"][data-upload="pending"]');
		assert.ok(chip.textContent?.includes("notes.txt"), "its name");
		assert.equal(chip.querySelector("[data-upload-size]")?.textContent, "10 bytes", "its size");
		assert.ok(chip.querySelector('[role="progressbar"]') === null, "no bar: nothing uploads");
		const leftOut = await present("[data-upload-left-out]");
		assert.match(leftOut.textContent ?? "", /big\.zip is larger than 25 MB/);
		assert.deepEqual(probe.uploaded, [], "nothing uploaded before a send");
		assert.deepEqual(page.errors, []);
	});

	it("takes a share once: after a page load its repeat only tells the app, its words there, its files gone", async () => {
		let told = 0;
		const share = {
			id: "share-1",
			text: "What is this?",
			files: [new File(["a"], "a.txt")],
			taken: () => {
				told++;
			},
		};
		const take = async () => {
			await waitFor(() => {
				assert.ok(handle.current?.attach !== undefined, "the composer attaches");
				assert.ok(handle.current.takeShared !== undefined, "the stored draft can be read");
			});
			handle.current!.takeShared!(share);
		};
		await open(true);
		await take();
		await present('[data-message] [data-chip-kind="upload"]');
		assert.equal(told, 1);
		const storage = Object.fromEntries(Object.entries(localStorage));
		await page.close(context);
		page = await opened(storage);
		await open(true);
		await waitFor(() => assert.match(field().textContent ?? "", /What is this\?/));
		await take();
		assert.equal(told, 2, "told again");
		assert.equal(field().textContent?.split("What is this?").length, 2, "its words once");
		assert.equal(document.querySelector('[data-message] [data-chip-kind="upload"]'), null);
		assert.deepEqual(page.errors, []);
	});

	it("hands the message over with its files: out of the field for good, the files on their way", async () => {
		await open(false);
		await type("see ");
		await attach([new File(["0123456789"], "notes.txt")]);
		await present('[data-message] [data-chip-kind="upload"]');
		await pressSend();
		await waitFor(() => assert.equal(sent.length, 1));
		assert.ok(sent[0]!.handOver !== undefined, "outside a session every send can be handed over");
		assert.equal(sent[0]!.parts[0], "see notes.txt ", "its words as parts, the file by its name");
		const waiting = await present("[data-upload-waiting]");
		assert.match(waiting.textContent ?? "", /Sending once the file has uploaded/);
		assert.ok(document.querySelector('[data-message] [data-chip-kind="upload"]') === null, "the field empty");
		assert.ok(!field().textContent?.includes("see"));
		assert.deepEqual(page.errors, []);
	});

	it("hands a message without files over too", async () => {
		await open(false);
		await type("just words");
		await pressSend();
		await waitFor(() => assert.equal(sent.length, 1));
		assert.ok(sent[0]!.handOver !== undefined);
		assert.ok(!field().textContent?.includes("just words"), "the field empty");
		assert.ok(document.querySelector('[data-notice="negative"]') === null, "nothing refused");
	});

	it("puts the message back with its files held when the host refuses before handing it over", async () => {
		await open(true);
		host = async () => {
			throw new Error("A session can't be started here.");
		};
		await type("see ");
		await attach([new File(["a"], "a.txt")]);
		await present('[data-message] [data-chip-kind="upload"]');
		await pressSend();
		await present('[data-message] [data-chip-kind="upload"][data-upload="pending"]');
		assert.match(field().textContent ?? "", /see/, "the words back too");
		const notice = await present('[data-notice="negative"]');
		assert.match(notice.textContent ?? "", /A session can't be started here/);
		assert.ok(document.querySelector("[data-upload-waiting]") === null, "no wait left");
		assert.deepEqual(probe.uploaded, [], "nothing uploaded");
		assert.deepEqual(page.errors, []);
	});

	it("sends a file whose name is only spaces", async () => {
		await open(false);
		await attach([new File(["a"], "   ")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.equal(sent.length, 1, "a file is no empty message"));
	});

	it("gives a message handed over after the page's hold of the handed sends ended back, said", async () => {
		await open(true);
		// The hold gone for good (as a reload of its plugin ends it), the composer staying.
		page.render(composer());
		await type("save this ");
		await attach([new File(["a"], "file.txt")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.equal(sent.length, 1));
		await waitFor(() => assert.match(field().textContent ?? "", /save this/, "the message back in the field"));
		await present('[data-message] [data-upload="pending"]');
		const notice = await present('[data-notice="negative"]');
		assert.match(notice.textContent ?? "", /couldn't be sent/);
		assert.ok(document.querySelector("[data-upload-waiting]") === null, "no wait left");
		assert.deepEqual(probe.uploaded, [], "nothing uploaded");
		assert.deepEqual(page.errors, []);
	});
});
