// A draft's uploads (`uploads.ts`) on page stand-ins: a send holding an upload chip whose upload this code doesn't run
// (the code before a reload of the plugin started it: the slot keeps its state, the new code has no job for it) sends
// nothing and says so, never the chip's name as the file. Held files (a composer outside a session) stay pending until a
// send gives them where to upload; a file over `ATTACH_MAX` is left out; one whose chip left the draft goes; the send
// waits on them (its progress said), lands them as their mentions and ends them once sent; one failure answers at once,
// a sibling still under way aborted as the send gives them back held (a failed one failed, why said), and the next
// send takes them again; nothing attaching there fails them all with why; an attempt replaced by another, or whose
// context ended, ends its wait as cancelled; a held chip, or a failed one, the code before a reload had is said at once
// by its name (never an internal id) as a file to attach again, and a send of it stops; closing that notice hides only
// the files it named. The notices are read from the uploads' data alone, never the draft (no sent draft kept). A failed
// upload's Retry goes through its part's current `Attach` (the part of that name the same plugin gives), once; it keeps
// the failure as it was while that part loads, and says so where the part is gone, attaches nowhere or another plugin
// gives a part of that name; failed jobs keep no `Attach`, though it hung a listener on their tries' signals (GC).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { plugin, type SlotValue, slotOf } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { collected } from "../../../test/until.ts";
import type { Message, UploadChip } from "../chips.tsx";
import type { Attach, AttachReport } from "../contract.web.ts";
import { type DraftStore, useDraftStore } from "../draft.ts";
import {
	ATTACH_MAX,
	type AttachPartName,
	type AttachPartNow,
	type Deferred,
	type DraftUploads,
	useDraftUploads,
} from "../uploads.ts";
import { attachStandIn } from "./attach-stand-in.ts";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** The uploads' slot as the code before a reload declared it, and its part for Anna's draft `notes`. */
const Uploads = plugin("pi.transcript").pageSlot<SlotValue>("uploads", { initial: undefined });
const PART = `pi.transcript.uploads:${anna}:notes`;

/** The `attach` part the cases' uploads go through. */
const FILES = { part: "files", plugin: "pi.files" } as const;

/** How the parts attach now where part `part` reports `report` and no other is there. */
function partsNow(part: AttachPartName, report: AttachReport): AttachPartNow {
	return (asked) => (asked.part === part.part && asked.plugin === part.plugin ? report : undefined);
}

/** An upload chip in the draft. */
const CHIP = { kind: "upload", id: "chip-1", label: "crash.log" } as const;

let uploads: DraftUploads | undefined;
let store: DraftStore | undefined;

/** Renders Anna's draft `notes`, keeping its store and uploads. */
function Probe() {
	store = useDraftStore(anna, "notes");
	uploads = useDraftUploads(anna, "notes", store);
	return null;
}

describe("a draft's uploads", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
		uploads = undefined;
		store = undefined;
	});

	// Page audit round 2 (transcript-a P7): a send after a reload took the chip with no job as landed: the filename
	// went as plain text and the draft cleared.
	it("sends nothing while a chip's upload is the code before a reload's, and says so", async () => {
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, as: { person: anna, name: "Anna" } },
			context,
		);
		// What the code before the reload left: the chip uploading, its job gone with that code.
		slotOf(page.host, Uploads, PART).set({
			states: { [CHIP.id]: { kind: "uploading", name: "crash.log", sent: 10, size: 100 } },
			leftOut: [],
			failedDismissed: false,
			notices: { failed: [], leftOut: [] },
		});
		page.render(<Probe />);
		await waitFor(() => assert.ok(uploads !== undefined));
		const message: Message = ["see ", CHIP];
		store!.edit(message);
		assert.equal(uploads!.sending(message).kind, "stranded");
		assert.deepEqual(uploads!.notices().stranded, ["crash.log"]);
		uploads!.dismissStranded();
		assert.equal(uploads!.notices().stranded?.length ?? 0, 0);
	});

	/** Opens Anna's draft `notes` on a fresh page. */
	async function opened(): Promise<{ readonly uploads: DraftUploads; readonly store: DraftStore }> {
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, as: { person: anna, name: "Anna" } },
			context,
		);
		page.render(<Probe />);
		await waitFor(() => assert.ok(uploads !== undefined && store !== undefined));
		return { uploads: uploads!, store: store! };
	}

	/** The deferred files of a send of `message` (which must hold held files). */
	function deferredOf(drafts: DraftUploads, message: Message): Deferred {
		const sending = drafts.sending(message);
		assert.equal(sending.kind, "deferred", "a send of held files hands them over to upload");
		return (sending as Extract<typeof sending, { kind: "deferred" }>).files;
	}

	it("holds files until a send, leaving out one over the limit, and lands them as their mentions once sent", async () => {
		const { uploads, store } = await opened();
		const big = { name: "big.zip", size: ATTACH_MAX + 1 } as File;
		const chips = uploads.hold([new File(["0123456789"], "notes.txt"), big]);
		assert.deepEqual(
			chips.map((chip) => chip.label),
			["notes.txt"],
			"the big one left out",
		);
		assert.deepEqual(uploads.notices().leftOut, ["big.zip"]);
		const chip = chips[0]!;
		assert.deepEqual(uploads.state(chip.id), { kind: "pending", name: "notes.txt", size: 10 });
		const message: Message = ["see ", chip];
		store.edit(message);
		const { attach, uploaded, land } = attachStandIn();
		const files = deferredOf(uploads, message);
		assert.deepEqual(uploads.waiting(), { files: 1, sent: 0, size: 10 }, "the send waits on its file");
		const sent = files.upload(attach, context);
		assert.deepEqual(uploaded, ["notes.txt"], "uploaded at the send, not before");
		land("notes.txt", 4);
		assert.deepEqual(uploads.waiting(), { files: 1, sent: 4, size: 10 }, "its progress said");
		land("notes.txt");
		const landed = await sent;
		assert.ok(landed !== undefined);
		assert.equal(landed[0], "see ");
		assert.equal((landed[1] as { readonly kind: string }).kind, "mention", "the file as its mention");
		files.settle("sent");
		assert.equal(uploads.state(chip.id), undefined, "ended once sent");
		assert.equal(uploads.waiting(), undefined);
	});

	it("drops a held file whose chip left the draft: a send of the rest holds none", async () => {
		const { uploads, store } = await opened();
		const stop = uploads.follow();
		const [chip] = uploads.hold([new File(["a"], "a.txt")]);
		store.edit(["see ", chip!]);
		assert.deepEqual(uploads.state(chip!.id), { kind: "pending", name: "a.txt", size: 1 });
		store.edit(["see "]);
		assert.equal(uploads.state(chip!.id), undefined, "its file gone with it");
		assert.equal(uploads.sending(["see "]).kind, "ready");
		stop();
	});

	it("puts a send's files back held when it fails, a failed one failed, and takes them all again at the next send", async () => {
		const { uploads } = await opened();
		const [first, second] = uploads.hold([new File(["a"], "a.txt"), new File(["bb"], "b.txt")]);
		const message: Message = [first!, " ", second!];
		const { attach, land, fail } = attachStandIn();
		const files = deferredOf(uploads, message);
		const sent = files.upload(attach, context);
		land("a.txt");
		fail("b.txt", "connection lost");
		assert.equal(await sent, undefined, "one failed: nothing to send");
		assert.deepEqual(uploads.notices().failed, [], "said once the send gave them back");
		files.settle("back");
		assert.deepEqual(
			uploads.state(first!.id),
			{ kind: "pending", name: "a.txt", size: 1 },
			"the landed one held again",
		);
		assert.deepEqual(uploads.state(second!.id), { kind: "failed", name: "b.txt", why: "connection lost" });
		assert.deepEqual(uploads.notices().failed, [{ name: "b.txt", why: "connection lost" }]);
		assert.equal(uploads.waiting(), undefined);
		// Sent again: both go, the failed one too, wherever that send goes.
		const again = attachStandIn();
		const retried = deferredOf(uploads, message);
		const both = retried.upload(again.attach, context);
		assert.deepEqual(again.uploaded, ["a.txt", "b.txt"]);
		again.land("a.txt");
		again.land("b.txt");
		assert.ok((await both) !== undefined);
	});

	it("fails every file with why when nothing attaches where the send goes", async () => {
		const { uploads } = await opened();
		const [chip] = uploads.hold([new File(["a"], "a.txt")]);
		const files = deferredOf(uploads, [chip!]);
		files.refuse("no machine to upload to");
		files.settle("back");
		assert.deepEqual(uploads.state(chip!.id), { kind: "failed", name: "a.txt", why: "no machine to upload to" });
		assert.deepEqual(uploads.notices().failed, [{ name: "a.txt", why: "no machine to upload to" }]);
	});

	it("says at once, by its name, that a held chip the code before a reload had is to attach again; a send of it stops", async () => {
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, as: { person: anna, name: "Anna" } },
			context,
		);
		slotOf(page.host, Uploads, PART).set({
			states: { [CHIP.id]: { kind: "pending", name: "crash.log", size: 100 } },
			leftOut: [],
			failedDismissed: false,
			notices: { failed: [], leftOut: [] },
		});
		page.render(<Probe />);
		await waitFor(() => assert.ok(uploads !== undefined));
		// The draft doesn't hold its chip yet (a message on its way back): its name is the data's, never an internal id.
		assert.deepEqual(uploads!.notices().unheld, ["crash.log"], "said at once, by its name");
		const message: Message = ["see ", CHIP as UploadChip];
		store!.edit(message);
		assert.equal(uploads!.sending(message).kind, "stranded");
		assert.deepEqual(uploads!.notices().stranded, []);
	});

	it("answers a failure at once, the sibling still under way aborted as the send gives them back", async () => {
		const { uploads } = await opened();
		const [slow, broken] = uploads.hold([new File(["a"], "slow.txt"), new File(["b"], "broken.txt")]);
		const { attach, fail, aborted } = attachStandIn();
		const files = deferredOf(uploads, [slow!, " ", broken!]);
		const sent = files.upload(attach, context);
		fail("broken.txt", "connection lost");
		assert.equal(await sent, undefined, "the failure answered without waiting for slow.txt");
		files.settle("back");
		assert.deepEqual(aborted, ["slow.txt"], "the sibling's upload aborted");
		assert.deepEqual(uploads.state(slow!.id), { kind: "pending", name: "slow.txt", size: 1 });
		assert.deepEqual(uploads.state(broken!.id), { kind: "failed", name: "broken.txt", why: "connection lost" });
	});

	it("ends an attempt whose scope ended (replaced), its tries aborted at once, a later one landing alone", async () => {
		const { uploads } = await opened();
		const [chip] = uploads.hold([new File(["a"], "a.txt")]);
		const files = deferredOf(uploads, [chip!]);
		const first = attachStandIn();
		const replaced = new AbortController();
		const firstCall = files.upload(first.attach, withAbortSignal(replaced.signal, context));
		replaced.abort();
		await assert.rejects(firstCall, "the first attempt's wait ends, cancelled");
		assert.deepEqual(first.aborted, ["a.txt"], "its try aborted with its scope, before any other attempt");
		// The first try answering late touches nothing.
		first.land("a.txt");
		assert.equal(uploads.state(chip!.id)?.kind, "uploading", "no landing of the aborted try shown");
		const second = attachStandIn();
		const secondCall = files.upload(second.attach, context);
		second.land("a.txt");
		assert.ok((await secondCall) !== undefined, "the second lands");
		files.settle("sent");
	});

	it("ends an attempt whose context ended, never answering parts to send", async () => {
		const { uploads } = await opened();
		const [chip] = uploads.hold([new File(["a"], "a.txt")]);
		const files = deferredOf(uploads, [chip!]);
		const ending = new AbortController();
		const { attach, land } = attachStandIn();
		const call = files.upload(attach, withAbortSignal(ending.signal, context));
		ending.abort();
		land("a.txt");
		await assert.rejects(call, "the context's end ends the upload's wait");
		files.settle("back");
		assert.deepEqual(uploads.state(chip!.id), { kind: "pending", name: "a.txt", size: 1 }, "held again");
	});

	it("says a failed upload the code before a reload started is to attach again, with no Retry", async () => {
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, as: { person: anna, name: "Anna" } },
			context,
		);
		slotOf(page.host, Uploads, PART).set({
			states: { [CHIP.id]: { kind: "failed", name: "crash.log", why: "connection lost" } },
			leftOut: [],
			failedDismissed: false,
			notices: { failed: [{ name: "crash.log", why: "connection lost" }], leftOut: [] },
		});
		page.render(<Probe />);
		await waitFor(() => assert.ok(uploads !== undefined));
		store!.edit(["see ", CHIP as UploadChip]);
		const stop = uploads!.follow();
		assert.deepEqual(uploads!.notices().unheld, ["crash.log"], "listed with the files this code never had");
		assert.deepEqual(uploads!.notices().failed, [], "no failure offering Retry");
		assert.equal(uploads!.sending(["see ", CHIP as UploadChip]).kind, "stranded");
		stop();
	});

	it("hides, once its notice is closed, only the files it named: a later one is said, a send stopped says them all", async () => {
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, as: { person: anna, name: "Anna" } },
			context,
		);
		const slot = slotOf(page.host, Uploads, PART);
		slot.set({
			states: { [CHIP.id]: { kind: "pending", name: "crash.log", size: 100 } },
			leftOut: [],
			failedDismissed: false,
		});
		page.render(<Probe />);
		await waitFor(() => assert.ok(uploads !== undefined));
		assert.deepEqual(uploads!.notices().unheld, ["crash.log"]);
		uploads!.dismissUnheld();
		assert.deepEqual(uploads!.notices().unheld ?? [], [], "closed");
		// Another file this code never had (the code before a later reload held it).
		const before = slot.read() as { readonly states: object };
		slot.set({ ...before, states: { ...before.states, "chip-2": { kind: "pending", name: "new.txt", size: 1 } } });
		assert.deepEqual(uploads!.notices().unheld, ["new.txt"], "a file the closed notice didn't name is said");
		const message: Message = ["see ", CHIP as UploadChip];
		store!.edit(message);
		assert.equal(uploads!.sending(message).kind, "stranded");
		assert.deepEqual(uploads!.notices().unheld, ["crash.log", "new.txt"], "a send stopped at them says them all");
	});

	// Hot swap: a failed job kept the `Attach` it went through, so Retry called the code of the generation that made it
	// (every retired one, for files pasted across applies), and kept that code alive.
	it("retries a failed upload through its part's current Attach, once; with its part gone, says so", async () => {
		const { uploads } = await opened();
		const first = attachStandIn();
		const [chip] = uploads.attach([new File(["x"], "crash.log")], { ...FILES, attach: first.attach });
		first.fail("crash.log", "no machine");
		await waitFor(() => assert.equal(uploads.state(chip!.id)?.kind, "failed"));
		// Its part gone, or attaching nowhere: nothing retried, the failure says why.
		const other = attachStandIn();
		uploads.retry(partsNow({ part: "other", plugin: "pi.files" }, { kind: "attach", attach: other.attach }), "gone");
		assert.deepEqual(other.uploaded, [], "no other part takes it");
		assert.deepEqual(uploads.state(chip!.id), { kind: "failed", name: "crash.log", why: "gone" });
		uploads.retry(partsNow(FILES, { kind: "none", why: "no machine" }), "gone");
		assert.deepEqual(uploads.state(chip!.id), { kind: "failed", name: "crash.log", why: "gone" });
		// The part's current code: retried through it, once; never the first one.
		const current = attachStandIn();
		uploads.retry(partsNow(FILES, { kind: "attach", attach: current.attach }), "gone");
		assert.deepEqual(current.uploaded, ["crash.log"], "through the part's current Attach");
		assert.deepEqual(first.uploaded, ["crash.log"], "the first never again");
		assert.equal(uploads.state(chip!.id)?.kind, "uploading");
	});

	// Hot swap review (Astra): a plugin installed in place of the one that failed the file, giving a part of the same
	// name, got the file at Retry.
	it("retries nothing through a part of the same name another plugin gives, and says so", async () => {
		const { uploads } = await opened();
		const first = attachStandIn();
		const [chip] = uploads.attach([new File(["x"], "crash.log")], { ...FILES, attach: first.attach });
		first.fail("crash.log", "no machine");
		await waitFor(() => assert.equal(uploads.state(chip!.id)?.kind, "failed"));
		const another = attachStandIn();
		const now = partsNow({ part: FILES.part, plugin: "acme.files" }, { kind: "attach", attach: another.attach });
		uploads.retry(now, "gone");
		assert.deepEqual(another.uploaded, [], "another plugin never gets the file");
		assert.deepEqual(uploads.state(chip!.id), { kind: "failed", name: "crash.log", why: "gone" });
	});

	// Hot swap review (Astra): Retry while the part's new generation loaded said the part was gone.
	it("keeps a failure as it was while its part loads, and retries it once the part attaches", async () => {
		const { uploads } = await opened();
		const first = attachStandIn();
		const [chip] = uploads.attach([new File(["x"], "crash.log")], { ...FILES, attach: first.attach });
		first.fail("crash.log", "no machine");
		await waitFor(() => assert.equal(uploads.state(chip!.id)?.kind, "failed"));
		uploads.retry(partsNow(FILES, { kind: "loading" }), "gone");
		assert.deepEqual(uploads.state(chip!.id), { kind: "failed", name: "crash.log", why: "no machine" });
		const current = attachStandIn();
		uploads.retry(partsNow(FILES, { kind: "attach", attach: current.attach }), "gone");
		assert.deepEqual(current.uploaded, ["crash.log"], "asked once it attaches");
	});

	// Hot swap review (Astra): a failed job kept its try's abort, whose signal kept what the `Attach` hung on it (files'
	// `putFile` adds an abort listener), so every failed upload kept the code it went through until a Retry.
	it("keeps no Attach of failed uploads, though they hung a listener on the signal", async () => {
		const { uploads } = await opened();
		const used = [0, 1, 2].map((each) => {
			const attach: Attach = {
				upload: async (_file, _progress, signal) => {
					signal.addEventListener("abort", () => attach, { once: true });
					return { kind: "failed", why: "no machine" };
				},
			};
			uploads.attach([new File(["x"], `crash-${each}.log`)], { ...FILES, attach });
			return new WeakRef(attach);
		});
		await waitFor(() => assert.equal(uploads.notices().failed.length, 3));
		assert.ok(await collected(used), "each Attach collected while its failed job stays, with no Retry");
		assert.equal(uploads.notices().failed.length, 3, "the failures stay");
	});

	it("keeps no draft sent: a message whose file left it before the send is let go", async () => {
		const { uploads, store } = await opened();
		const stop = uploads.follow();
		const stopReading = uploads.subscribe(() => {
			uploads.notices();
			uploads.waiting();
		});
		// A large message whose file left it before it was sent, then another message; the uploads' data unchanged since.
		const [chip] = uploads.hold([new File(["a"], "a.txt")]);
		let rest: Message | undefined = ["sample words".repeat(30_000)];
		store.edit([...rest, chip!]);
		store.edit(rest);
		assert.equal(uploads.state(chip!.id), undefined, "its file gone with its chip");
		assert.equal(uploads.sending(rest).kind, "ready");
		store.sent();
		store.edit(["later"]);
		store.sent();
		uploads.notices();
		const sent = new WeakRef(rest);
		rest = undefined;
		assert.ok(await collected([sent]), "the sent message is let go");
		stopReading();
		stop();
	});

	it("makes its notices once per upload data: an edit of the draft makes none again", async () => {
		const { uploads, store } = await opened();
		uploads.hold([{ name: "big.zip", size: ATTACH_MAX + 1 } as File]);
		const notices = uploads.notices();
		assert.deepEqual(notices.leftOut, ["big.zip"]);
		store.edit(["later"]);
		assert.equal(uploads.notices(), notices, "an edit makes no notices again");
	});
});
