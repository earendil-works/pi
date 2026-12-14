// A thing held through an interface on the page, in a browser (`thing-as-page.ts`, target §7), with the probe plugin
// (`test/plugins/thing-as-probe/`: the gauge interface, the box implementing its versions 1 and 2, the view showing
// `useThingAs`'s answer, an interface view) and `Locate`, the World's over the real store: a thing `Locate` denies and
// one it places whose hold the server denies (hidden there, for a Hide holder) both answer unavailable (the second
// with the host's words); the kind is `Locate`'s (the box ready with its reading); a mounted page holds once the kind's page facet loads (the
// crate plugin, copied into the server's user root, applied while the page is open), `INTERFACE_VERSION` is told
// apart and reported once, and a reinstall of the kind's server facet heals without a remount; an interface view is
// hosted with its piece, as the thing's order picks it. The page's binding choice itself (`pageBinding`: another
// build, a changed advertisement, the shared fourth version) is tested in Node (`thing-as.test.ts`). Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type KindName, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, type OpenedPage, thingsStore } from "@earendil-works/p4/v1/testing";
import { at } from "../../../test/page-tools.ts";
import { paging } from "../../../test/test-app-page.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";

/** The probe's plugin, and the crate plugin's files a test copies into the user root. */
const PROBE = "test/plugins/thing-as-probe";
const CRATE_FILES = fileURLToPath(new URL("../../../test/plugins/thing-as-probe/crate/", import.meta.url));

const BOX = "p4-test-thing-as-probe.box";
const CRATE = "thing-as-crate.crate";

/** Makes a thing of `kind` in `workspace`. */
function make(page: OpenedPage, kind: KindName, workspace: WorkspaceId) {
	return page.server.host.root(
		async (ctx) =>
			(await thingsStore(page.server.host, ctx)).make({ kind, name: "g", workspace, input: {}, by: BY }, ctx),
		context,
	);
}

/** Waits until the answer view shows `answer`, its words holding `why` (none: no words), and the `reading`. */
function answers(page: OpenedPage, answer: string, why = "", reading = ""): Promise<void> {
	const said = why === "" ? `[data-why=""]` : `[data-why*=${JSON.stringify(why)}]`;
	const selector = `[data-answer="${answer}"]${said}[data-reading="${reading}"]`;
	return page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
}

/** Runs `edit` on the server's user root, then applies it once the watcher marked it. */
async function applied(page: OpenedPage, edit: () => Promise<void>): Promise<void> {
	await edit();
	await until(page.server.plugins, ({ set, dirty }) => set || dirty.length > 0, context);
	const result = await page.server.apply(context);
	assert.equal(result.stopped, undefined);
}

describe("useThingAs on the page", { skip: BROWSER_SKIP }, () => {
	it("a thing Locate denies and one whose hold the server denies both answer unavailable", async () => {
		await paging(
			"anna",
			async (page, { A, pi }, writes) => {
				await page.open(`/w/${pi}/${A}/-/gone/1?view=p4-test-thing-as-probe.answer`);
				await answers(page, "unavailable");
				// A box of Pi hidden in A, where Anna holds Hide: Locate places it (`hidden`), the box's hold in A is
				// denied (not available there).
				const hidden = await make(page, ids.kind(BOX), pi);
				await writes.role({ kind: "person", person: page.as.person }, "editor", { workspace: ids.workspace(A) });
				await writes.hide({ kind: "thing", thing: hidden });
				await page.open(`/w/${pi}/${A}/-/${hidden}/1?view=p4-test-thing-as-probe.answer`);
				// Unavailable as well, with the host's refusal in the reader's words (Locate's denial gives none).
				await answers(page, "unavailable", "no access");
			},
			{ plugins: [PROBE] },
		);
	});

	it("holds the kind Locate names: the box ready with its reading", async () => {
		await paging(
			"anna",
			async (page, { pi, A }) => {
				const box = await make(page, ids.kind(BOX), ids.workspace(A));
				await page.open(`/w/${pi}/${A}/-/${box}/2?view=p4-test-thing-as-probe.answer`);
				await answers(page, "ready", "", `box ${box}`);
			},
			{ plugins: [PROBE] },
		);
	});

	it("holds once the kind's page facet loads; tells INTERFACE_VERSION apart; heals after a reinstall, never remounted", async () => {
		await paging(
			"anna",
			async (page, { pi, A }) => {
				const dir = join(page.server.userRoot, "thing-as-crate");
				const copy = (file: string) => copyFile(join(CRATE_FILES, file), join(dir, file));
				// The crate plugin without its web facet.
				await applied(page, async () => {
					await mkdir(dir, { recursive: true });
					const manifest = { name: "thing-as-crate", private: true, type: "module" };
					await writeFile(join(dir, "package.json"), JSON.stringify(manifest));
					for (const file of ["interface.ts", "contract.ts", "server.ts"]) await copy(file);
				});
				const crate = await make(page, ids.kind(CRATE), ids.workspace(A));
				await page.open(`/w/${pi}/${A}/-/${crate}/1?view=p4-test-thing-as-probe.answer`);
				await answers(page, "unavailable", "isn't on this page");
				/** Marks the answer's element: a remount would drop the mark. */
				const mark = () => page.browser.evaluate(`document.querySelector("[data-answer]").dataset.mark = "kept"`);
				const marked = () => page.browser.evaluate<string>(`document.querySelector("[data-answer]").dataset.mark`);
				await mark();
				await applied(page, () => copy("web.tsx"));
				await answers(page, "ready", "", `crate ${crate}`);
				assert.equal(await marked(), "kept");
				// The crate implements the gauge's version 1 only: told apart, and reported once.
				await page.open(`/w/${pi}/${A}/-/${crate}/2?view=p4-test-thing-as-probe.answer`);
				await answers(page, "unavailable", "this code needs v2");
				const reported = await eventually(
					() => page.browser.errors.slice(),
					(errors) => errors.length > 0,
				);
				assert.equal(reported.length, 1);
				assert.match(
					reported[0]!,
					/as p4-test-thing-as-probe\.gauge v2: .*implements p4-test-thing-as-probe\.gauge v1 on this server/,
				);
				page.browser.errors.splice(0);
				// The kind's server facet removed, then restored: uninstalled, then ready, on the same element.
				await page.open(`/w/${pi}/${A}/-/${crate}/1?view=p4-test-thing-as-probe.answer`);
				await answers(page, "ready", "", `crate ${crate}`);
				await mark();
				await applied(page, () => rm(join(dir, "server.ts")));
				await answers(page, "unavailable", "is not installed on this server");
				await applied(page, () => copy("server.ts"));
				await answers(page, "ready", "", `crate ${crate}`);
				assert.equal(await marked(), "kept");
			},
			{ plugins: [PROBE] },
		);
	});

	it("hosts an interface view with its piece, as the thing's order picks it", async () => {
		await paging(
			"anna",
			async (page, { pi, A }) => {
				const box = await make(page, ids.kind(BOX), ids.workspace(A));
				// The box has no views of its own: its interface's first view, written into the address.
				// `?view=` asks for no app (A's kind roots the test app); one not offered is the order's pick.
				await page.open(`/w/${pi}/${A}/t/${box}?view=gone.view`);
				await at(page, `/w/${pi}/${A}/t/${box}?view=p4-test-thing-as-probe.face`);
				await page.open(`/w/${pi}/${A}/t/${box}/-/first?view=p4-test-thing-as-probe.face`);
				const face = (piece: string) =>
					page.browser.wait(
						`document.querySelector('[data-face="${piece}"][data-reading="box ${box}"]') !== null`,
					);
				await face("first");
				await page.browser.click("[data-face-go]");
				await at(page, `/w/${pi}/${A}/t/${box}/-/second?view=p4-test-thing-as-probe.face`);
				await face("second");
				await page.browser.back();
				await at(page, `/w/${pi}/${A}/t/${box}/-/first?view=p4-test-thing-as-probe.face`);
				await face("first");
			},
			{ plugins: [PROBE] },
		);
	});
});
