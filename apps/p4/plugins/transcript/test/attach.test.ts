// Files attached in the composer (`uploads.ts`, `attachers.tsx`, `attach-drop.tsx`, `upload-notices.tsx`; the files
// plugin's `attach.tsx` and `Files.attach`), in the coding app's session frame on a session working in a folder of the
// case's own, desktop and phone: a pasted image goes in as an upload chip at once, its bar filling, lands in the
// session's uploads folder and becomes its file's mention (the person's name of it, never the stored one), reading
// "Upload › screen.png", and the send gives the model an image block; files dragged over the conversation show the drop
// zone (dragged text shows none) and a drop attaches them, in the session's own view too; a file over 25 MB is left
// out, said once until closed; a failed upload turns its chip negative, says why with Retry, and a send holding it
// sends nothing, Retry landing it (a PUT the browser aborted, or one that couldn't be sent, fails the same way, never
// left uploading); a send while its file uploads goes once the file landed; Backspace on an upload selects it, a second
// removes it and cancels the upload; an upload's chip and the space after it store no draft, so a full storage gives up
// no other draft. On the start screen, before any session, a pasted image lands in the project's uploads on the machine
// the session will work on and the session's first message gives the model the image; files dragged over the start
// composer show its drop zone. Each state's look is written to `SHOTS` (`P4_SHOTS`), named by its state and form.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { Project } from "@earendil-works/p4/v1/coding";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { AgentConversation, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	ROOT_CONVERSATION,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
	type Viewport,
	within,
} from "@earendil-works/p4/v1/testing";
import type { ConversationView } from "@earendil-works/p4/v1/worker";
import { address } from "../../../test/coding-area.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { starterOpensWith } from "../../../test/starter-coding.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** The answer writer the coding frame's tests load beside the test model provider. */
const ANSWER = fileURLToPath(new URL("../../../test/plugins/transcript-answer/", import.meta.url));

/** A page on the coding app's frame of a session working in `dir`, in the project webshop at `dir` (`path`'s second). */
type AttachWorld = {
	readonly page: OpenedPage;
	readonly path: readonly WorkspaceId[];
	readonly session: SessionId;
	readonly dir: string;
	close(): Promise<void>;
};

/**
 * The world at `viewport`, its page on the session (`at` "start": on the start screen at its project), the composer
 * able to attach.
 */
async function attachWorld(viewport: Viewport, at: "session" | "start" = "session"): Promise<AttachWorld> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-attach-")));
	const made = { path: [] as WorkspaceId[], device: ids.thing("", MachineV1) };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, ANSWER],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, rctx);
					const pi = store.pi;
					const one = await rctx.get(OneThing, { kind: ThisDevice.name });
					// This device's one thing is a machine.
					made.device = (await until(
						one.thing,
						(thing) => thing !== "",
						within("This device", rctx),
					)) as MachineId;
					await starterOpensWith(store, pi, ctx);
					const owner = {
						kind: "person",
						person: (await machineOwner(server, ctx)).person,
						name: "Anna",
					} as const;
					const provider = await testModelProvider(server, { workspace: pi, by: owner }, ctx);
					const model = { provider, model: ids.model("faux-1"), thinking: "off" };
					const make = (kind: typeof Project.name, workspace: WorkspaceId, name: string, input: object) =>
						store.makeWorkspace({ kind, workspace, name, input, by: BY }, ctx);
					const project = await make(Project.name, pi, "webshop", { folder: dir });
					const location = { machine: made.device, folder: dir };
					const session = sessionOf(
						await make(SessionWorkspace.name, project, "Crash report", { location, model }),
					);
					made.path = [pi, project, session];
					return owner;
				}, ctx),
		},
		context,
	);
	if (at === "session") await page.open(address(made.path));
	else await page.open(`/-/~new/${made.path[1]}?app=pi.coding.app`);
	const composer = at === "session" ? "[data-coding-session]" : "[data-coding-start-composer]";
	await page.browser.wait(`document.querySelector("${composer} [data-composer-attach]") !== null`);
	return {
		page,
		path: made.path,
		session: sessionOf(made.path[2]!),
		dir,
		close: async () => {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		},
	};
}

/** A 1x1 PNG. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** A page expression: a `File` of `name` holding the PNG's bytes. */
const pngFile = (name: string) =>
	`new File([Uint8Array.from(atob(${JSON.stringify(PNG)}), (c) => c.charCodeAt(0))], ${JSON.stringify(name)}, { type: "image/png" })`;

/** A page expression: a `File` of `name` holding `size` zero bytes (or `text`). */
const plainFile = (name: string, text: string) => `new File([${JSON.stringify(text)}], ${JSON.stringify(name)})`;

/** The field's selector, and the start screen's. */
const FIELD = "[data-coding-session] [data-message]";
const START_FIELD = "[data-coding-start-composer] [data-message]";

/** A page expression: whether the browser's storage holds any composer draft's record (the transcript's slot `draft`). */
const DRAFT_STORED = "Object.keys(localStorage).some((key) => key.includes(':pi.transcript.draft:'))";

/**
 * Pastes the files the page expressions `files` make into the field (`field`, the coding frame's by default), at its
 * caret, as the browser's paste does.
 */
async function paste(w: AttachWorld, files: readonly string[], field = FIELD): Promise<void> {
	await w.page.browser.click(field);
	await w.page.browser.evaluate(`(() => {
		const data = new DataTransfer();
		for (const file of [${files.join(", ")}]) data.items.add(file);
		document.querySelector(${JSON.stringify(field)}).dispatchEvent(
			new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
		);
	})()`);
}

/**
 * Takes the page's uploads in hand: each one's `PUT` held after it reported 40% sent (`hold`, in `window.heldUploads`,
 * the percentage reported in `window.reportedProgress`), failed as a connection lost (`fail`), aborted by the browser
 * (`abort`: no signal of the page's asked it), refused by `send` itself (`throw`), or sent (`pass`);
 * `window.releaseUploads()` sends the held ones not aborted and passes the rest.
 */
async function uploadsIn(w: AttachWorld, mode: "hold" | "fail" | "abort" | "throw"): Promise<void> {
	await w.page.browser.evaluate(`(() => {
		const open = XMLHttpRequest.prototype.open;
		const send = XMLHttpRequest.prototype.send;
		const abort = XMLHttpRequest.prototype.abort;
		window.uploadMode = ${JSON.stringify(mode)};
		window.heldUploads = [];
		XMLHttpRequest.prototype.open = function (method, url, ...rest) {
			this.p4Url = String(url);
			return open.call(this, method, url, ...rest);
		};
		XMLHttpRequest.prototype.abort = function () {
			this.p4Aborted = true;
			return abort.call(this);
		};
		XMLHttpRequest.prototype.send = function (body) {
			if (!this.p4Url.includes("/x/pi.files/upload/") || window.uploadMode === "pass") return send.call(this, body);
			if (window.uploadMode === "fail") {
				queueMicrotask(() => this.onerror?.(new ProgressEvent("error")));
				return;
			}
			if (window.uploadMode === "abort") {
				queueMicrotask(() => this.onabort?.(new ProgressEvent("abort")));
				return;
			}
			if (window.uploadMode === "throw") throw new DOMException("the test's send refused", "InvalidStateError");
			const loaded = Math.floor(body.size * 0.4);
			this.upload.onprogress?.(new ProgressEvent("progress", { loaded }));
			window.reportedProgress = String(Math.round((100 * loaded) / body.size));
			window.heldUploads.push({ request: this, go: () => send.call(this, body) });
		};
		// A request aborted while held is not sent.
		window.releaseUploads = () => {
			window.uploadMode = "pass";
			for (const { request, go } of window.heldUploads.splice(0)) if (request.p4Aborted !== true) go();
		};
	})()`);
}

/** The said text of the file chip `chip` selects: its `@<label>`. */
const said = (chip: string) => `${chip} [data-file-chip="said"]`;

/** Waits until `selector` shows: drawn, visible and not faded out. */
const shows = (w: AttachWorld, selector: string) =>
	w.page.browser.wait(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);

/** Waits until the field (`field`, the coding frame's by default) holds no upload chip and `count` file mentions. */
const landed = (w: AttachWorld, count: number, field = FIELD) =>
	w.page.browser.wait(`document.querySelectorAll(${JSON.stringify(`${field} [data-chip-kind="upload"]`)}).length === 0 &&
		document.querySelectorAll(${JSON.stringify(`${field} [data-mention-type="pi.files.file"]`)}).length === ${count}`);

/** Waits until what `selector` selects is still: its own and its children's animations and transitions over. */
const still = (w: AttachWorld, selector: string) =>
	w.page.browser.wait(
		`document.querySelector(${JSON.stringify(selector)})?.getAnimations({ subtree: true }).every((a) => a.playState === "finished") === true`,
	);

/** Drags a file (or, `file` false, text) over the element `on` selects, as the device does: `type` its event. */
const dragOn = (w: AttachWorld, on: string, type: string, file: boolean) =>
	w.page.browser.evaluate(`(() => {
		const data = new DataTransfer();
		${file ? `data.items.add(${plainFile("crash.log", "panic at 0x0")});` : `data.setData("text/plain", "words");`}
		document.querySelector(${JSON.stringify(on)}).dispatchEvent(
			new DragEvent(${JSON.stringify(type)}, { dataTransfer: data, bubbles: true, cancelable: true }),
		);
	})()`);

/**
 * The uploads folder on This device of `workspace` (the session's by default), and the names in it (none while it isn't
 * there).
 */
async function uploaded(
	w: AttachWorld,
	workspace: WorkspaceId = w.session,
): Promise<{ readonly folder: string; readonly names: readonly string[] }> {
	const folder = join(await realpath(w.page.server.home), ".pi", "p4", "uploads", workspace);
	const names = await readdir(folder).catch(() => []);
	return { folder, names: names.sort() };
}

/** Writes the page's look in state `state` (`01-pasted-uploading`) at its form. */
async function shot(w: AttachWorld, state: string, form: string): Promise<void> {
	await mkdir(SHOTS, { recursive: true });
	await w.page.browser.screenshot(join(SHOTS, `${state}-${form}.png`));
}

/** Presses Backspace in the focused element. */
async function backspace(w: AttachWorld): Promise<void> {
	for (const type of ["rawKeyDown", "keyUp"] as const)
		await w.page.browser.call("Input.dispatchKeyEvent", {
			type,
			key: "Backspace",
			code: "Backspace",
			windowsVirtualKeyCode: 8,
		});
}

/**
 * Whether the main conversation's newest input of `session` (the world's by default) gave the model an image block (the
 * feed shows it emptied, an image).
 */
function sentImage(w: AttachWorld, session: SessionId = w.session): Promise<boolean> {
	return w.page.server.host.root(async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: ROOT_CONVERSATION }), "read")!;
		// An input's model messages, as the feed shows them: its expansion blocks emptied, each saying what it held.
		type Shown = {
			readonly role: string;
			readonly content: readonly { readonly emptied?: { readonly type: string } }[];
		};
		const hasImage = (view: unknown) =>
			view !== null &&
			(view as ConversationView).entries.some((entry) =>
				((entry as { readonly model?: readonly Shown[] }).model ?? []).some(
					(message) => message.role === "user" && message.content.some((block) => block.emptied?.type === "image"),
				),
			);
		await until(feed.view, hasImage, within("the input's image block", ctx));
		return true;
	}, context);
}

/** Ends a case: nothing failed on the page or the server. */
function noErrors(w: AttachWorld): void {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
}

const LOOKS: readonly { readonly form: string; readonly viewport: Viewport }[] = [
	{ form: "desktop", viewport: DESKTOP },
	{ form: "phone", viewport: PHONE },
];

describe("a file attached in the composer", { skip: BROWSER_SKIP }, () => {
	for (const { form, viewport } of LOOKS) {
		it(`pasted, uploads into the session's uploads, becomes its file's mention and reaches the model as an image (${form})`, async () => {
			const w = await attachWorld(viewport);
			try {
				const { browser } = w.page;
				await uploadsIn(w, "hold");
				await browser.type(FIELD, "The crash is in ");
				await paste(w, [pngFile("screen.png")]);
				const uploading = `${FIELD} [data-chip-kind="upload"][data-upload="uploading"]`;
				await shows(w, uploading);
				assert.equal(
					await browser.evaluate<string>(`(() => {
						const chip = document.querySelector(${JSON.stringify(uploading)}).cloneNode(true);
						chip.querySelector('[role="progressbar"]').remove();
						return chip.textContent;
					})()`),
					"Uploadscreen.png",
					"Upload › its name",
				);
				// The chip shows as the upload starts and its bar fills a render later, with the progress the mock
				// reported (40% held): wait for that, not for the chip.
				await browser.wait(
					`window.reportedProgress === "40" && document.querySelector(${JSON.stringify(`${uploading} [role="progressbar"]`)})?.getAttribute("aria-valuenow") === window.reportedProgress`,
				);
				await shot(w, "01-pasted-uploading", form);
				await browser.evaluate("window.releaseUploads()");
				await landed(w, 1);
				const chip = `${FIELD} [data-mention-type="pi.files.file"]`;
				assert.equal(await browser.text(said(chip)), "@screen.png", "the chip names the file as the person did");
				assert.deepEqual(
					await browser.evaluate<(string | null)[]>(
						`["place", "name"].map((part) => document.querySelector(${JSON.stringify(chip)}).querySelector('[data-file-chip="' + part + '"]')?.textContent ?? null)`,
					),
					["Upload", "screen.png"],
					"landed, it reads Upload › its name (Max's File chip: its place stays Upload)",
				);
				const { folder, names } = await uploaded(w);
				assert.equal(names.length, 1);
				assert.match(names[0]!, /^[0-9a-f]{8}-screen\.png$/);
				assert.equal(
					(await readFile(join(folder, names[0]!))).toString("base64"),
					PNG,
					"the file landed whole in the session's uploads",
				);
				await shot(w, "02-uploaded-chip", form);
				await browser.click("[data-coding-session] [data-composer-send]");
				const sent = `[data-transcript-user] [data-mention-open="pi.files.file"]`;
				await browser.wait(`document.querySelector(${JSON.stringify(sent)}) !== null`);
				assert.equal(await browser.text(said(sent)), "@screen.png", "sent, the chip keeps the person's name");
				assert.ok(await sentImage(w), "the model got the image");
				await shot(w, "06-sent-in-transcript", form);
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`dragged over the conversation, shows the drop zone; dropped, attaches (${form})`, async () => {
			const w = await attachWorld(viewport);
			try {
				const { browser } = w.page;
				const scrim = "[data-coding-session] [data-attach-drop-scrim]";
				const drag = (type: string, file: boolean) =>
					dragOn(w, "[data-coding-session] [data-transcript-scroller]", type, file);
				await drag("dragenter", false);
				await drag("dragover", false);
				assert.equal(
					await browser.evaluate<boolean>(
						`document.querySelector(${JSON.stringify(scrim)}).hasAttribute("data-shown")`,
					),
					false,
					"dragged text shows no drop zone",
				);
				await drag("dragenter", true);
				await drag("dragover", true);
				await shows(w, `${scrim}[data-shown]`);
				await still(w, scrim);
				assert.equal(await browser.text(scrim), "Drop files to attach");
				await shot(w, "03-drop-overlay", form);
				await drag("drop", true);
				await landed(w, 1);
				assert.equal(await browser.text(said(`${FIELD} [data-mention-type="pi.files.file"]`)), "@crash.log");
				await browser.wait(`!document.querySelector(${JSON.stringify(scrim)}).hasAttribute("data-shown")`);
				assert.equal((await uploaded(w)).names.length, 1, "the dropped file landed");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`over 25 MB, is left out, said once until closed (${form})`, async () => {
			const w = await attachWorld(viewport);
			try {
				const { browser } = w.page;
				await browser.type(FIELD, "Here are the logs ");
				await paste(w, [
					`new File([new Uint8Array(26 * 1024 * 1024)], "big.zip")`,
					plainFile("crash.log", "panic at 0x0"),
				]);
				const notice = "[data-coding-session] [data-upload-left-out]";
				await shows(w, notice);
				assert.ok(
					(await browser.text(notice)).includes("1 file wasn't attached: big.zip is larger than 25 MB."),
					"the notice names the file left out and why",
				);
				await landed(w, 1);
				assert.equal(
					await browser.text(said(`${FIELD} [data-mention-type="pi.files.file"]`)),
					"@crash.log",
					"the rest attached",
				);
				await still(w, notice);
				await shot(w, "04-too-large-notice", form);
				await browser.click(`${notice} button[aria-label="Close"]`);
				await browser.wait(`document.querySelector(${JSON.stringify(notice)}) === null`);
				assert.deepEqual((await uploaded(w)).names.length, 1, "only the small file was uploaded");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

		it(`failed, turns its chip negative, says why with Retry, and keeps a send from going (${form})`, async () => {
			const w = await attachWorld(viewport);
			try {
				const { browser } = w.page;
				await uploadsIn(w, "fail");
				await browser.type(FIELD, "The crash is in ");
				await paste(w, [plainFile("crash.log", "panic at 0x0")]);
				const failed = `${FIELD} [data-chip-kind="upload"][data-upload="failed"]`;
				await shows(w, failed);
				assert.equal(
					await browser.evaluate<string>(`document.querySelector(${JSON.stringify(failed)}).dataset.semantic`),
					"negative",
				);
				const notice = "[data-coding-session] [data-upload-failed]";
				await shows(w, notice);
				assert.ok((await browser.text(notice)).includes("crash.log didn't upload: connection lost."));
				await still(w, notice);
				await shot(w, "05-upload-failed", form);
				await browser.click("[data-coding-session] [data-composer-send]");
				// Nothing sent: the field keeps the message with its failed chip, the notice stays, the transcript has no message.
				await shows(w, notice);
				assert.ok((await browser.text(FIELD)).startsWith("The crash is in"));
				assert.equal(
					await browser.evaluate<number>(`document.querySelectorAll("[data-transcript-user]").length`),
					0,
				);
				await browser.evaluate(`window.uploadMode = "pass"`);
				await browser.click(`${notice} [data-upload-retry]`);
				await landed(w, 1);
				await browser.wait(`document.querySelector(${JSON.stringify(notice)}) === null`);
				noErrors(w);
			} finally {
				await w.close();
			}
		});
	}

	// Astra, milestone 4: a request aborted by the browser, or a send that threw, rejected the upload, and the chip stayed
	// uploading (a send holding it waited for good).
	for (const mode of ["abort", "throw"] as const) {
		it(`a PUT ${mode === "abort" ? "the browser aborted" : "that couldn't be sent"} fails its chip: never left uploading`, async () => {
			const w = await attachWorld(DESKTOP);
			try {
				const { browser } = w.page;
				await uploadsIn(w, mode);
				await paste(w, [plainFile("crash.log", "panic at 0x0")]);
				await shows(w, `${FIELD} [data-chip-kind="upload"][data-upload="failed"]`);
				assert.ok((await browser.text("[data-coding-session] [data-upload-failed]")).includes("connection lost"));
				// The send's own failure is reported, nothing else.
				const reported = browser.errors.map(String);
				assert.ok(
					reported.every((error) => error.includes("files: an upload could not be sent")),
					reported.join("\n"),
				);
				assert.equal(reported.length, mode === "throw" ? 1 : 0);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("dropped on the session's own view, attaches there too", async () => {
		const w = await attachWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(pathTo(w.path, "?view=pi.transcript.session"));
			const view = "[data-transcript-session]";
			await shows(w, `${view} [data-composer-attach]`);
			// The view's drop zone wraps it: its scrim beside the view.
			const scrim = `[data-attach-drop]:has(> ${view}) > [data-attach-drop-scrim]`;
			await dragOn(w, `${view} [data-transcript-scroller]`, "dragenter", true);
			await dragOn(w, `${view} [data-transcript-scroller]`, "dragover", true);
			await shows(w, `${scrim}[data-shown]`);
			await still(w, scrim);
			await shot(w, "03-drop-overlay-session-view", "desktop");
			await dragOn(w, `${view} [data-transcript-scroller]`, "drop", true);
			await landed(w, 1, `${view} [data-message]`);
			assert.equal(
				await browser.text(said(`${view} [data-message] [data-mention-type="pi.files.file"]`)),
				"@crash.log",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("sent while its file uploads, goes once the file landed", async () => {
		const w = await attachWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await uploadsIn(w, "hold");
			await browser.type(FIELD, "Look at ");
			await paste(w, [pngFile("screen.png")]);
			await shows(w, `${FIELD} [data-chip-kind="upload"]`);
			await browser.click("[data-coding-session] [data-composer-send]");
			// The field is free at once; the message waits for its file.
			await browser.wait(`document.querySelector(${JSON.stringify(`${FIELD} [data-chip-kind]`)}) === null`);
			assert.equal(await browser.evaluate<number>(`document.querySelectorAll("[data-transcript-user]").length`), 0);
			await browser.evaluate("window.releaseUploads()");
			const sent = `[data-transcript-user] [data-mention-open="pi.files.file"]`;
			await browser.wait(`document.querySelector(${JSON.stringify(sent)}) !== null`);
			assert.equal(await browser.text(said(sent)), "@screen.png");
			assert.ok(await sentImage(w));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("removed with Backspace while it uploads (a press selects, the next removes), is cancelled", async () => {
		const w = await attachWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await uploadsIn(w, "hold");
			await paste(w, [plainFile("crash.log", "panic at 0x0")]);
			const chip = `${FIELD} [data-chip-kind="upload"]`;
			await shows(w, chip);
			// Its bytes on their way: the request held.
			await browser.wait("window.heldUploads.length === 1");
			assert.equal(
				await browser.evaluate<boolean>(DRAFT_STORED),
				false,
				"a chip and the space after it store no draft",
			);
			// The first press takes the space the paste put after the chip; the next selects the chip.
			await backspace(w);
			await backspace(w);
			await browser.wait(`document.querySelector(${JSON.stringify(`${FIELD} [data-selected]`)}) !== null`);
			assert.equal(
				await browser.evaluate<boolean>("window.heldUploads[0].request.p4Aborted === true"),
				false,
				"selected, it goes on",
			);
			await backspace(w);
			await browser.wait(`document.querySelector(${JSON.stringify(chip)}) === null`);
			// Its request aborted with the chip: released, it is not sent, and nothing lands.
			await browser.wait("window.heldUploads[0].request.p4Aborted === true");
			await browser.evaluate("window.releaseUploads()");
			assert.deepEqual((await uploaded(w)).names, [], "a cancelled upload lands nothing");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, milestone 2 review: a file pasted into a blank composer leaves the chip and a space after it; the space alone
	// was stored as the draft, and on a full storage it evicted another draft's words.
	it("pasted into a blank composer on a full storage, gives up no other draft for its chip and space", async () => {
		const w = await attachWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await uploadsIn(w, "hold");
			// A letter typed and taken back: the composer's draft record, named, then gone.
			await browser.type(FIELD, "x");
			await browser.wait(DRAFT_STORED);
			await browser.evaluate(
				"window.testDraft = Object.keys(localStorage).find((key) => key.includes(':pi.transcript.draft:'))",
			);
			await backspace(w);
			await browser.wait("localStorage.getItem(window.testDraft) === null");
			// Another draft of real words, then the browser's storage filled to its quota.
			await browser.evaluate(`(() => {
				window.otherDraft = window.testDraft.split("/")[0] + "/other";
				const record = { version: 1, lastUse: 1, evict: "last", value: ["real draft words ".repeat(30)] };
				localStorage.setItem(window.otherDraft, JSON.stringify(record));
				let fits = 0;
				let fails = 6 * 1024 * 1024;
				while (fails - fits > 1) {
					const length = Math.floor((fits + fails) / 2);
					try {
						localStorage.setItem("test-filler", "x".repeat(length));
						fits = length;
					} catch (error) {
						if (error.name !== "QuotaExceededError") throw error;
						fails = length;
					}
				}
			})()`);
			await paste(w, [plainFile("example.txt", "example")]);
			await shows(w, `${FIELD} [data-chip-kind="upload"]`);
			await browser.wait("window.heldUploads.length === 1");
			const seen = await browser.evaluate<{ readonly other: boolean; readonly written: unknown }>(
				"({ other: localStorage.getItem(window.otherDraft) !== null, written: localStorage.getItem(window.testDraft) })",
			);
			await browser.evaluate(`localStorage.removeItem("test-filler"); window.releaseUploads()`);
			await landed(w, 1);
			assert.equal(seen.other, true, "the other draft kept");
			assert.equal(seen.written, null, "nothing stored for the chip and its space");
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("a file attached on the start screen, before any session", { skip: BROWSER_SKIP }, () => {
	for (const { form, viewport } of LOOKS)
		it(`pasted, uploads into the project's uploads where the session will work, and the session's first message gives the model the image (${form})`, async () => {
			const w = await attachWorld(viewport, "start");
			try {
				const { browser } = w.page;
				const project = w.path[1]!;
				await browser.type(START_FIELD, "The crash is in ");
				await paste(w, [pngFile("screen.png")], START_FIELD);
				await landed(w, 1, START_FIELD);
				assert.equal(await browser.text(said(`${START_FIELD} [data-mention-type="pi.files.file"]`)), "@screen.png");
				assert.equal(
					await browser.text(`${START_FIELD} [data-mention-type="pi.files.file"] [data-file-chip="place"]`),
					"Upload",
					"landed in the project's uploads, it reads Upload › its name",
				);
				const { folder, names } = await uploaded(w, project);
				assert.equal(names.length, 1);
				assert.equal(
					(await readFile(join(folder, names[0]!))).toString("base64"),
					PNG,
					"the file landed whole in the project's uploads on This device, where the session will work",
				);
				await shot(w, "07-start-uploaded-chip", form);
				await browser.click("[data-coding-start-composer] [data-composer-send]");
				// The session the send made opens in the app: another one than the world's.
				await browser.wait(
					`(document.querySelector("[data-coding-session]")?.getAttribute("data-coding-session") ?? ${JSON.stringify(w.session)}) !== ${JSON.stringify(w.session)}`,
				);
				const made = sessionOf(
					(await browser.evaluate<string>(
						`document.querySelector("[data-coding-session]").getAttribute("data-coding-session")`,
					)) as WorkspaceId,
				);
				const sent = `[data-transcript-user] [data-mention-open="pi.files.file"]`;
				await browser.wait(`document.querySelector(${JSON.stringify(sent)}) !== null`);
				assert.equal(await browser.text(said(sent)), "@screen.png", "the first message carries the file");
				assert.ok(await sentImage(w, made), "the model got the image");
				noErrors(w);
			} finally {
				await w.close();
			}
		});

	it("dragged over the start screen, shows the drop zone; dropped, attaches", async () => {
		const w = await attachWorld(DESKTOP, "start");
		try {
			const { browser } = w.page;
			const scrim = "[data-attach-drop]:has([data-coding-start-composer]) > [data-attach-drop-scrim]";
			// Over the heading, away from the field: the start composer is the zone.
			const heading = "[data-coding-start-composer] h2";
			await dragOn(w, heading, "dragenter", true);
			await dragOn(w, heading, "dragover", true);
			await shows(w, `${scrim}[data-shown]`);
			await still(w, scrim);
			assert.equal(await browser.text(scrim), "Drop files to attach");
			await shot(w, "08-start-drop-overlay", "desktop");
			await dragOn(w, heading, "drop", true);
			await landed(w, 1, START_FIELD);
			assert.equal(await browser.text(said(`${START_FIELD} [data-mention-type="pi.files.file"]`)), "@crash.log");
			assert.equal(
				(await uploaded(w, w.path[1]!)).names.length,
				1,
				"the dropped file landed in the project's uploads",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
