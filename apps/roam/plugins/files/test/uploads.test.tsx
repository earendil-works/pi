// The Files pane's uploads on page stand-ins (`uploads.ts`), with a `Files` of the test's own (the machine's answers
// as plain functions): two uploads of one name into one folder never both send (the second asks first, as for a name
// already there; its Replace waits until the first settled), and the pane's end cancels every upload under way.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { FilesAccess } from "../machine-files.ts";
import { type Uploads, useUploads } from "../uploads.ts";

const pi = ids.workspace("pi");

/** A call that never answers: it ends only with its context, refused with its reason. */
function untilAborted(ctx: Context): Promise<never> {
	return new Promise((_answer, refuse) =>
		ctx.abortSignal?.addEventListener("abort", () => refuse(ctx.abortSignal?.reason), { once: true }),
	);
}

/** An upload's address asked: its name, its signal, and how the test refuses it. */
type Asked = { readonly name: string; readonly signal: AbortSignal | undefined; refuse(error: Error): void };

/**
 * A machine where every name is absent and every upload's address is asked and answered only by the test (refused) or
 * the upload's end: each ask in `uploads`.
 */
function machine(): { files: FilesAccess; uploads: Asked[] } {
	const uploads: Asked[] = [];
	const files = {
		entry: async () => ({ kind: "absent" }),
		upload: ({ name }: { readonly name: string }, ctx: Context) => {
			let refuse: (error: Error) => void = () => {};
			const refused = new Promise<never>((_answer, reject) => {
				refuse = reject;
			});
			uploads.push({ name, signal: ctx.abortSignal, refuse });
			return Promise.race([untilAborted(ctx), refused]);
		},
	} as unknown as FilesAccess;
	return { files, uploads };
}

/**
 * The uploads of `files`, each upload's name and state drawn; Pick picks `files` into `/r`, as the pane's picker does
 * (a person's act, never an effect: StrictMode would run an effect's start twice).
 */
function Uploading({ files, picked }: { readonly files: FilesAccess; readonly picked: readonly File[] }) {
	const uploads: Uploads = useUploads(files);
	return (
		<>
			<button onClick={() => uploads.start(picked, "/r")} type="button">
				Pick
			</button>
			<ul>
				{uploads.uploads.map((upload) => (
					<li data-state={uploads.states.get(upload.id)?.kind} key={upload.id}>
						{upload.name}
						<button onClick={() => uploads.replace(upload.id)} type="button">
							Replace {upload.id}
						</button>
					</li>
				))}
			</ul>
		</>
	);
}

/** The uploads' states, in the order picked. */
const states = () => [...document.querySelectorAll<HTMLElement>("li")].map((item) => item.dataset.state);

describe("the Files pane's uploads", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns({ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" } }, context);
	});

	afterEach(async () => {
		await page.close(context);
	});

	// Page audit: both checks saw the name absent, both sent, and the later landing replaced the first unasked.
	it("asks before a second upload of one name into one folder, the first sending", async () => {
		const { files, uploads } = machine();
		const picked = [new File(["a"], "same.txt"), new File(["b"], "same.txt")];
		page.render(<Uploading files={files} picked={picked} />);
		await page.user.click(await page.screen.findByText("Pick"));
		await waitFor(() => assert.deepEqual(states(), ["sending", "asking"]));
		await new Promise((turn) => setTimeout(turn, 50));
		assert.deepEqual(
			uploads.map(({ name }) => name),
			["same.txt"],
		);
		assert.deepEqual(page.errors, []);
	});

	// Round 2 (files auditor): the second's Replace sent at once, so it could land first and the first overwrite it.
	it("sends a second upload's Replace only once the first of its name settled", async () => {
		const { files, uploads } = machine();
		const picked = [new File(["a"], "same.txt"), new File(["b"], "same.txt")];
		page.render(<Uploading files={files} picked={picked} />);
		await page.user.click(await page.screen.findByText("Pick"));
		await waitFor(() => assert.deepEqual(states(), ["sending", "asking"]));
		await page.user.click(page.screen.getByText("Replace 1"));
		await new Promise((turn) => setTimeout(turn, 50));
		// The first still in flight: the second waits, nothing of it asked.
		assert.equal(uploads.length, 1);
		assert.deepEqual(states(), ["sending", "checking"]);
		uploads[0]!.refuse(new Error("refused"));
		await waitFor(() => assert.deepEqual(states(), ["failed", "sending"]));
		assert.deepEqual(
			uploads.map(({ name }) => name),
			["same.txt", "same.txt"],
		);
		assert.deepEqual(page.errors, []);
	});

	// Page audit: an upload went on sending after the pane was gone, nothing showing it or its failure.
	it("cancels every upload under way at the pane's end", async () => {
		const { files, uploads } = machine();
		const picked = [new File(["a"], "one.txt"), new File(["b"], "two.txt")];
		page.render(<Uploading files={files} picked={picked} />);
		await page.user.click(await page.screen.findByText("Pick"));
		await waitFor(() => assert.equal(uploads.length, 2));
		assert.ok(uploads.every(({ signal }) => signal?.aborted === false));
		page.render(null);
		await waitFor(() => assert.ok(uploads.every(({ signal }) => signal?.aborted === true)));
		assert.deepEqual(page.errors, []);
	});
});
