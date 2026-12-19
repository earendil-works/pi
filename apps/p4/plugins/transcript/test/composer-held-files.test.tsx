// Files held by a composer outside a session (the new-session screen's: `composer.tsx` with `uploads.ts` and
// `attachers.tsx`) on page stand-ins, with an `attach` part of the case's own: Attach shows; an attached file is a
// pending chip with its name and size, uploading nothing; one over the limit is left out, said; a send hands its
// host the files, which upload where the host's session writes once it asks (the wait said above the field with its
// progress) and go as their mentions; a failed upload puts the message back with its chips, the failure said with
// Retry, which sends again; nothing attaching there fails the files with why, the message back without a refusal of
// its own; an upload asked for after its composer went away still lands (the page renders the parts: `FilesAtSendHold`),
// and one asked for after that hold's end is refused, the message back. A removed chip's file goes: `uploads.test.tsx`. The real start screen: `coding/test/start-attach.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context, defineFacet, withAbortSignal } from "@earendil-works/p4/v1";
import type { SendPart } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { insertText, type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { createRef, useEffect } from "react";
import { MessageComposer } from "../composer.tsx";
import {
	type AttacherProps,
	type ComposerHandle,
	type ComposerPart,
	composerPart,
	type FilesAtSend,
} from "../contract.web.ts";
import { FilesAtSendHold } from "../files-at-send.tsx";
import { ATTACH_MAX } from "../uploads.ts";
import { attachStandIn } from "./attach-stand-in.ts";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** The session a case's send makes, one where nothing attaches, and one whose part reports when the case says. */
const MADE = ids.session("made");
const NOWHERE = ids.session("nowhere");
const LATER = ids.session("later");

/** The made session's main conversation. */
const MAIN = ids.conversation("1");

/** The slots of a new-session screen's composer. */
const SLOTS: readonly ComposerPart["slot"][] = ["footer", "suggestions", "attach"];

/** The case's attach part's uploads. */
let probe = attachStandIn();

/** The report of the part rendered at `LATER`, which says `loading` until the case reports (none while not there). */
let later: AttacherProps["report"] | undefined;

/** The case's `attach` part: nothing outside a session or at `NOWHERE`, loading at `LATER`, else the probe's uploads. */
function ProbeAttacher({ where, report }: AttacherProps) {
	useEffect(() => {
		if (where.session === undefined) report({ kind: "none", why: "outside a session" });
		else if (where.session === NOWHERE) report({ kind: "none", why: "no machine to upload to" });
		else if (where.session === LATER) {
			report({ kind: "loading" });
			later = report;
		} else report({ kind: "attach", attach: probe.attach });
	}, [where, report]);
	return null;
}

const PROBE = defineFacet((_host, self) => {
	composerPart(self, { slot: "attach", part: "attach-probe.attach", component: ProbeAttacher });
	return {};
});

/** A send the composer made: its parts as the composer gave them, the files, and the parts that went. */
type Sent = {
	readonly parts: readonly SendPart[];
	readonly files: FilesAtSend | undefined;
	went?: readonly SendPart[];
};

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
	// Where the case's sends upload their files: the session each makes; how the host's send uploads them.
	let target = MADE;
	let host: (files: FilesAtSend, context: Context) => Promise<readonly SendPart[]>;

	beforeEach(async () => {
		probe = attachStandIn();
		later = undefined;
		sent.length = 0;
		target = MADE;
		host = (files, ctx) => files.upload({ workspace: target, session: target, conversation: MAIN }, ctx);
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				as: { person: anna, name: "Anna" },
				builtIns: ["things", "preferences", "transcript"],
				facets: [{ name: "attach-probe", facet: PROBE }],
			},
			context,
		);
		// jsdom has no animations; the composer's scroller asks for them.
		Element.prototype.getAnimations = () => [];
		page.render(
			<>
				<FilesAtSendHold />
				<MessageComposer
					draft="start/pi"
					ref={handle}
					send={async (parts, _whenBusy, ctx, files) => {
						const send: Sent = { parts, files };
						sent.push(send);
						send.went = files === undefined ? parts : await host(files, ctx);
						return null;
					}}
					slots={SLOTS}
					where={{ workspace: pi }}
				/>
			</>,
		);
		await page.screen.findByRole("textbox", { name: "Message" });
	});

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

	it("uploads at the send where the host's session writes, says the wait, and sends the files as their mentions", async () => {
		await type("see ");
		await attach([new File(["0123456789"], "notes.txt")]);
		await present('[data-message] [data-chip-kind="upload"]');
		await pressSend();
		await waitFor(() => assert.deepEqual(probe.uploaded, ["notes.txt"], "uploaded once the send asked"));
		assert.ok(sent[0]!.files !== undefined, "the host got the files");
		const waiting = await present("[data-upload-waiting]");
		assert.match(waiting.textContent ?? "", /Sending once the file has uploaded/);
		probe.land("notes.txt", 5);
		await waitFor(() => assert.match(waiting.textContent ?? "", /50\s?%/, "how far it went"));
		probe.land("notes.txt");
		await waitFor(() => assert.ok(sent[0]!.went !== undefined, "sent"));
		const went = sent[0]!.went!;
		assert.equal(went[0], "see ");
		assert.equal(typeof went[1] === "string" ? undefined : went[1]?.label, "notes.txt", "the file as its mention");
		await waitFor(() => assert.ok(document.querySelector("[data-upload-waiting]") === null, "the wait over"));
		assert.ok(document.querySelector('[data-message] [data-chip-kind="upload"]') === null, "the field empty");
		assert.deepEqual(page.errors, []);
	});

	it("puts the message back with its chips when an upload fails, and Retry sends again", async () => {
		await type("see ");
		await attach([new File(["a"], "a.txt")]);
		await present('[data-message] [data-chip-kind="upload"]');
		await pressSend();
		await waitFor(() => assert.deepEqual(probe.uploaded, ["a.txt"]));
		probe.fail("a.txt", "connection lost");
		const failed = await present('[data-message] [data-chip-kind="upload"][data-upload="failed"]');
		assert.ok(failed.textContent?.includes("a.txt"));
		const notice = await present("[data-upload-failed]");
		assert.match(notice.textContent ?? "", /a\.txt didn't upload: connection lost/);
		assert.match(field().textContent ?? "", /see/, "the words back too");
		assert.equal(
			document.querySelectorAll('[data-notice="negative"]').length,
			1,
			"only the files' notice: no refusal of the send's own",
		);
		probe = attachStandIn();
		await page.user.click(await present("[data-upload-retry]"));
		await waitFor(() => assert.equal(sent.length, 2, "Retry sent again"));
		await waitFor(() => assert.deepEqual(probe.uploaded, ["a.txt"], "the file uploaded again"));
		probe.land("a.txt");
		await waitFor(() => assert.ok(sent[1]!.went !== undefined, "sent"));
		assert.deepEqual(page.errors, []);
	});

	it("fails the files with why when nothing attaches where the send goes", async () => {
		target = NOWHERE;
		await attach([new File(["a"], "a.txt")]);
		await present('[data-message] [data-chip-kind="upload"]');
		await pressSend();
		await present('[data-message] [data-chip-kind="upload"][data-upload="failed"]');
		const notice = await present("[data-upload-failed]");
		assert.match(notice.textContent ?? "", /a\.txt didn't upload: no machine to upload to/);
		assert.deepEqual(probe.uploaded, []);
		assert.deepEqual(page.errors, []);
	});

	it("gives the message back as soon as one file failed, a sibling still under way aborted", async () => {
		await attach([new File(["a"], "slow.txt"), new File(["b"], "broken.txt")]);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-message] [data-upload="pending"]').length, 2));
		await pressSend();
		await waitFor(() => assert.deepEqual(probe.uploaded, ["slow.txt", "broken.txt"]));
		probe.fail("broken.txt", "connection lost");
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-upload-failed]") !== null,
				"the failure said while slow.txt still uploads",
			),
		);
		await waitFor(() => assert.deepEqual(probe.aborted, ["slow.txt"], "the sibling aborted"));
		await present('[data-message] [data-upload="pending"]');
		assert.deepEqual(page.errors, []);
	});

	it("ends the upload when the send's context ends, the host getting no parts to send", async () => {
		const ending = new AbortController();
		host = (files, ctx) =>
			files.upload({ workspace: target, session: target, conversation: MAIN }, withAbortSignal(ending.signal, ctx));
		await attach([new File(["a"], "cancel.txt")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.deepEqual(probe.uploaded, ["cancel.txt"]));
		ending.abort();
		probe.land("cancel.txt");
		await present('[data-message] [data-upload="pending"]');
		assert.equal(sent[0]!.went, undefined, "no parts to send once the context ended");
		assert.ok(document.querySelector("[data-upload-waiting]") === null, "the wait over");
	});

	it("cancels an attempt the host replaces (its first session gone), the second landing alone", async () => {
		const other = ids.session("other");
		const first = probe;
		const second = attachStandIn();
		host = async (files, ctx) => {
			void files.upload({ workspace: target, session: target, conversation: MAIN }, ctx).catch(() => {});
			await waitFor(() => assert.deepEqual(first.uploaded, ["a.txt"]));
			probe = second;
			return files.upload({ workspace: other, session: other, conversation: MAIN }, ctx);
		};
		await attach([new File(["a"], "a.txt")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.deepEqual(second.uploaded, ["a.txt"], "uploaded again for the second attempt"));
		assert.deepEqual(first.aborted, ["a.txt"], "the first attempt's try aborted");
		second.land("a.txt");
		await waitFor(() => assert.ok(sent[0]!.went !== undefined, "sent"));
		// The first try answering late touches nothing.
		first.land("a.txt");
		assert.ok(document.querySelector("[data-upload-failed]") === null, "the cancelled attempt is no failure");
		assert.deepEqual(page.errors, []);
	});

	it("sends a file whose name is only spaces", async () => {
		await attach([new File(["a"], "   ")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.equal(sent.length, 1, "a file is no empty message"));
		probe.land("   ");
		await waitFor(() => assert.ok(sent[0]!.went !== undefined));
	});

	it("ends an attempt at once when the host starts another, even one still waiting for its part's report", async () => {
		const first = probe;
		const second = attachStandIn();
		let firstOutcome = "pending";
		const replace = Promise.withResolvers<void>();
		host = async (files, ctx) => {
			void files.upload({ workspace: MADE, session: MADE, conversation: MAIN }, ctx).then(
				() => {
					firstOutcome = "parts";
				},
				() => {
					firstOutcome = "cancelled";
				},
			);
			await replace.promise;
			return files.upload({ workspace: LATER, session: LATER, conversation: MAIN }, ctx);
		};
		await attach([new File(["a"], "file.txt")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.deepEqual(first.uploaded, ["file.txt"]));
		replace.resolve();
		await waitFor(() => assert.ok(later !== undefined, "the second attempt's part renders"));
		assert.deepEqual(first.aborted, ["file.txt"], "the first upload aborted before the second has where to go");
		await waitFor(() => assert.equal(firstOutcome, "cancelled", "the first attempt cancelled, no parts"));
		first.land("file.txt");
		probe = second;
		later!({ kind: "attach", attach: second.attach });
		await waitFor(() => assert.deepEqual(second.uploaded, ["file.txt"]));
		second.land("file.txt");
		await waitFor(() => assert.ok(sent[0]!.went !== undefined, "the second attempt's parts sent"));
		assert.deepEqual(page.errors, []);
	});

	it("aborts the upload itself when the send's context ends, before the host's send returns", async () => {
		const stop = new AbortController();
		const rejected = Promise.withResolvers<void>();
		const proceed = Promise.withResolvers<void>();
		host = async (files, ctx) => {
			try {
				return await files.upload(
					{ workspace: MADE, session: MADE, conversation: MAIN },
					withAbortSignal(stop.signal, ctx),
				);
			} catch (error) {
				rejected.resolve();
				await proceed.promise;
				throw error;
			}
		};
		await attach([new File(["a"], "file.txt")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.deepEqual(probe.uploaded, ["file.txt"]));
		stop.abort();
		await rejected.promise;
		assert.deepEqual(probe.aborted, ["file.txt"], "aborted with the context, the host still at work");
		proceed.resolve();
		await present('[data-message] [data-upload="pending"]');
	});

	it("lands an upload asked for after its composer went away, before the host's make answered", async () => {
		const made = Promise.withResolvers<void>();
		let outcome = "waiting on the make";
		host = async (files, ctx) => {
			await made.promise;
			const parts = await files.upload({ workspace: MADE, session: MADE, conversation: MAIN }, ctx);
			outcome = "landed";
			return parts;
		};
		await type("save this ");
		await attach([new File(["a"], "file.txt")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.ok(sent[0]?.files !== undefined, "the host has the files"));
		// The person leaves the screen: the composer goes, the page's hold stays, the host's make still out.
		page.render(<FilesAtSendHold />);
		await waitFor(() => assert.equal(handle.current, null, "the composer gone"));
		made.resolve();
		await waitFor(() => assert.deepEqual(probe.uploaded, ["file.txt"], "uploading after the composer's end"));
		probe.land("file.txt");
		await waitFor(() => assert.equal(outcome, "landed", "an upload asked for after the composer's end lands"));
		assert.deepEqual(page.errors, []);
	});

	it("refuses an upload asked for after the page's hold of the parts ended, before the host's make answered: the message back", async () => {
		const made = Promise.withResolvers<void>();
		let outcome = "waiting on the make";
		host = async (files, ctx) => {
			await made.promise;
			try {
				const parts = await files.upload({ workspace: MADE, session: MADE, conversation: MAIN }, ctx);
				outcome = "landed";
				return parts;
			} catch (error) {
				outcome = "refused";
				throw error;
			}
		};
		await type("save this ");
		await attach([new File(["a"], "file.txt")]);
		await present('[data-message] [data-upload="pending"]');
		await pressSend();
		await waitFor(() => assert.ok(sent[0]?.files !== undefined, "the host has the files"));
		// The hold gone for good (as a reload of its plugin ends it), the composer staying, the host's make still out.
		page.render(<MessageComposer draft="start/pi" ref={handle} send={async () => null} where={{ workspace: pi }} />);
		made.resolve();
		await waitFor(() => assert.equal(outcome, "refused", "an upload asked for after the hold's end is refused"));
		await waitFor(() => assert.match(field().textContent ?? "", /save this/, "the message back in the field"));
		assert.ok(document.querySelector("[data-upload-waiting]") === null, "no wait left");
		assert.deepEqual(probe.uploaded, [], "nothing uploaded");
		assert.deepEqual(page.errors, []);
	});
});
