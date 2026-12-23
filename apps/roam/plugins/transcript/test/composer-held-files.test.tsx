// Files held by a composer outside a session (the new-session screen's: `composer.tsx` with `uploads.ts`) on a page
// with an `attach` part of the case's own: Attach shows; an attached file is a pending chip with its name and
// size, uploading nothing; one over the limit is left out, said; a send gives its host `handOver`, and a refusal before
// the host handed it over puts the message back with its files held again; handed over, the message has left the field
// for good, its files on their way (the wait said above the field until they go over into the session); a send handed
// over after the page's hold of the handed sends ended comes back, said. Where a handed send goes on (its session's
// transcript, its files uploading there, a failure back into that session's composer): `coding/test/start-handover.component.test.tsx`.
// A removed chip's file goes: `uploads.test.tsx`. The real start screen: `coding/test/start-attach.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, type SessionId, sessionOf, Translations, Workspace } from "@earendil-works/pi-roam/v1";
import { type SendPart, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { createRef, useEffect } from "react";
import { MessageComposer } from "../composer.tsx";
import { composerParts } from "../composer-parts.ts";
import {
	type AttacherProps,
	type ComposerHandle,
	type ComposerPart,
	ComposerParts,
	composerPart,
	type HandOver,
} from "../contract.web.ts";
import { HandedSendsHold } from "../handed-sends.tsx";
import { messages } from "../messages.ts";
import { ATTACH_MAX } from "../uploads.ts";
import transcript from "../web.tsx";
import { attachStandIn } from "./attach-stand-in.ts";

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

// A plugin apply replaces the transcript's code. For that case mount this generation's HandedSendsHold ourselves:
// the built-in facet would keep a second copy of this very hold mounted for the whole case.
const GENERATION = defineFacet((host, self) => {
	host.serve(ComposerParts, { compose: (table, { report }) => composerParts(table, report) });
	self.contribute(Translations, messages.translations);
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
	let page: ComponentPage;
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
			where={{ workspace: page.pi }}
		/>
	);

	/** The composer at Pi. Only the reload case needs to unmount the page's hold. */
	async function open(generation: "current" | "replaced" = "current"): Promise<void> {
		probe = attachStandIn();
		sent.length = 0;
		page = await componentPage({
			as: "owner",
			builtIns: ["things", "preferences", "mentions"],
			facets: [
				{ name: "attach-probe", facet: PROBE },
				{ name: "transcript", facet: generation === "current" ? transcript : GENERATION },
			],
		});
		page.render(
			<>
				{generation === "replaced" ? <HandedSendsHold /> : null}
				{composer()}
			</>,
		);
		await page.screen.findByRole("textbox", { name: "Message" });
	}

	/** The host hands the send to a real session, once its make answers. Stop at the first hold of that session:
	 * where the message goes after this wait is the start screen's test. */
	async function destination(made?: Promise<void>): Promise<SessionId> {
		const session = sessionOf(
			await page.things.makeWorkspace({
				workspace: page.pi,
				kind: SessionWorkspace.name,
				name: "New session",
				input: {},
				by: { kind: "person", person: page.person },
			}),
		);
		page.frames.gate(session);
		host = async ({ handOver }) => {
			if (made !== undefined) await made;
			handOver?.(session);
		};
		return session;
	}

	/** The page took this send on: its sender asked for this session's main conversation. */
	async function handedTo(session: SessionId): Promise<void> {
		await waitFor(() => {
			const first = page.frames.held()[0];
			assert.ok(first?.kind === "hold", "the page asked for the made session");
			assert.equal(first.contract, Workspace.name);
			assert.ok(first.params.includes(session));
		});
	}

	/** Attaches `files` through the composer's handle, once it can. */
	async function attach(files: readonly File[]): Promise<void> {
		await waitFor(() => assert.ok(handle.current?.attach !== undefined, "the composer attaches"));
		handle.current!.attach!(files);
	}

	/** Writes `text` into the field. */
	async function type(text: string): Promise<void> {
		if (document.activeElement !== field()) await page.user.click(field());
		await page.user.keyboard(text);
	}

	/** Presses Send. */
	async function pressSend(): Promise<void> {
		const button = () => document.querySelector<HTMLButtonElement>("[data-composer-send]");
		await waitFor(() => assert.equal(button()?.disabled, false));
		await page.user.click(button()!);
	}

	it("shows Attach, holds a file as a pending chip with its size, uploads nothing, and leaves out one too large", async () => {
		await open();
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

	it("hands the message over with its files: out of the field for good, the files on their way", async () => {
		await open();
		const session = await destination();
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
		await handedTo(session);
		page.frames.release();
		await waitFor(() => assert.deepEqual(probe.uploaded, ["notes.txt"], "the file went into the session"));
		await waitFor(() => assert.ok(document.querySelector("[data-upload-waiting]") === null, "no wait left here"));
		assert.ok(!field().textContent?.includes("see"));
		assert.deepEqual(page.errors, []);
	});

	it("hands a message without files over too", async () => {
		await open();
		const session = await destination();
		await type("just words");
		await pressSend();
		await waitFor(() => assert.equal(sent.length, 1));
		assert.ok(sent[0]!.handOver !== undefined);
		assert.ok(!field().textContent?.includes("just words"), "the field empty");
		assert.ok(document.querySelector('[data-notice="negative"]') === null, "nothing refused");
		await handedTo(session);
	});

	it("puts the message back with its files held when the host refuses before handing it over", async () => {
		await open();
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
		await open();
		const session = await destination();
		await attach([new File(["a"], "   ")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.equal(sent.length, 1, "a file is no empty message"));
		await handedTo(session);
	});

	it("gives a message handed over after the page's hold of the handed sends ended back, said", async () => {
		await open("replaced");
		const made = Promise.withResolvers<void>();
		await destination(made.promise);
		await type("save this ");
		await attach([new File(["a"], "file.txt")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.equal(sent.length, 1));
		assert.ok(sent[0]!.handOver !== undefined);
		await present("[data-upload-waiting]");
		assert.ok(!field().textContent?.includes("save this"));
		// The send is out when an apply unmounts the old hold and composer. The hold checks for a same-code
		// remount in a microtask. By the new mount's effect and the turn back here that check has run.
		const mounted = Promise.withResolvers<void>();
		function Next() {
			useEffect(() => mounted.resolve(), []);
			return composer();
		}
		page.render(<Next />);
		await mounted.promise;
		await present("[data-upload-waiting]");
		made.resolve();
		await waitFor(() => assert.match(field().textContent ?? "", /save this/, "the message back in the field"));
		assert.deepEqual(page.frames.held(), [], "no sender even asked the server for the session");
		await present('[data-message] [data-upload="pending"]');
		const notice = await present('[data-notice="negative"]');
		assert.match(notice.textContent ?? "", /couldn't be sent/);
		assert.ok(document.querySelector("[data-upload-waiting]") === null, "no wait left");
		assert.deepEqual(probe.uploaded, [], "nothing uploaded");
		assert.deepEqual(page.errors, []);
	});
});
