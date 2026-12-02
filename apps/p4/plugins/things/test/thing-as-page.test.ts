// A thing held through an interface on the page, in a browser (`thing-as-page.ts`, target §7), with the probe plugin
// (`test/plugins/thing-as-probe/`: the gauge interface, the box implementing its versions 1 and 2, the view showing
// `useThingAs`'s answer, an interface view) and `Locate` from the things fixtures: a thing `Locate` denies and one
// whose hold the server denies answer the same; the kind is `Locate`'s, followed live (a kind nobody serves is
// `uninstalled`, the box then ready with its reading); a mounted page holds once the kind's page facet loads (the
// crate plugin, copied into the server's user root, applied while the page is open), `interface_version` is told
// apart and reported once, and a reinstall of the kind's server facet heals without a remount; an interface view is
// hosted with its piece, as the thing's order picks it. The page's binding choice itself (`pageBinding`: another
// build, a changed advertisement, the shared fourth version) is tested in Node (`thing-as.test.ts`). Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type LocateAnswer, until } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, type OpenedPage } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import { at, BY, locate, paging } from "./test-app-page.ts";

/** The probe's plugin, and the crate plugin's files a test copies into the user root. */
const PROBE = "test/plugins/thing-as-probe";
const CRATE_FILES = fileURLToPath(new URL("../../../test/plugins/thing-as-probe/crate/", import.meta.url));

const BOX = "thing-as-probe.box";
const CRATE = "thing-as-probe.crate";

/** `Locate`'s answer for thing `thing` of kind `kind`, implementing the gauge, let in. */
function located(thing: string, kind: string): LocateAnswer {
	return {
		kind: "ready",
		placement: "here",
		path: [],
		row: {
			thing,
			kind,
			implements: "thing-as-probe.gauge",
			name: "Gauge",
			sort: "gauge",
			view: null,
			from: { kind: "here" },
			hidden: false,
			available: true,
			letIn: true,
			fixed: false,
			onlyHere: false,
		},
	};
}

/** Makes a thing of `kind` in `workspace`. */
function make(page: OpenedPage, kind: string, workspace: string): Promise<string> {
	return page.server.host.root(
		async (ctx) => (await ctx.get(ThingsStore, {})).make({ kind, name: "g", workspace, input: {}, by: BY }, ctx),
		context,
	);
}

/** Waits until the answer view shows `answer`, with the refusal's `code` and the `reading`. */
function answers(page: OpenedPage, answer: string, code = "", reading = ""): Promise<void> {
	const selector = `[data-answer="${answer}"][data-code="${code}"][data-reading="${reading}"]`;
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
	it("a thing Locate denies and one whose hold the server denies answer the same", async () => {
		await paging(
			"anna",
			async (page, { A, secret }) => {
				await locate(page, A, { thing: "gone" }, { kind: "denied" });
				await page.open(`/w/${A}/gone/1?view=thing-as-probe.answer`);
				await answers(page, "denied");
				// Anna isn't in Secret: Locate's row (seen from A) is let in, the box's server denies the hold.
				const hidden = await make(page, BOX, secret);
				await locate(page, A, { thing: hidden }, located(hidden, BOX));
				await page.open(`/w/${A}/${hidden}/1?view=thing-as-probe.answer`);
				await answers(page, "denied");
			},
			{ fixtures: true, plugins: [PROBE] },
		);
	});

	it("holds the kind Locate names, followed live: one nobody serves is uninstalled, the box then ready", async () => {
		await paging(
			"anna",
			async (page, { A }) => {
				const box = await make(page, BOX, A);
				await locate(page, A, { thing: box }, located(box, "thing-as-probe.nobody"));
				await page.open(`/w/${A}/${box}/2?view=thing-as-probe.answer`);
				await answers(page, "unavailable", "uninstalled");
				await locate(page, A, { thing: box }, located(box, BOX));
				await answers(page, "ready", "", `box ${box}`);
			},
			{ fixtures: true, plugins: [PROBE] },
		);
	});

	it("holds once the kind's page facet loads; tells interface_version apart; heals after a reinstall, never remounted", async () => {
		await paging(
			"anna",
			async (page, { A }) => {
				const dir = join(page.server.userRoot, "thing-as-crate");
				const copy = (file: string) => copyFile(join(CRATE_FILES, file), join(dir, file));
				// The crate plugin without its web facet.
				await applied(page, async () => {
					await mkdir(dir, { recursive: true });
					const manifest = { name: "thing-as-crate", private: true, type: "module" };
					await writeFile(join(dir, "package.json"), JSON.stringify(manifest));
					for (const file of ["interface.ts", "contract.ts", "server.ts"]) await copy(file);
				});
				const crate = await make(page, CRATE, A);
				await locate(page, A, { thing: crate }, located(crate, CRATE));
				await page.open(`/w/${A}/${crate}/1?view=thing-as-probe.answer`);
				await answers(page, "unavailable", "not_on_this_host");
				/** Marks the answer's element: a remount would drop the mark. */
				const mark = () => page.browser.evaluate(`document.querySelector("[data-answer]").dataset.mark = "kept"`);
				const marked = () => page.browser.evaluate<string>(`document.querySelector("[data-answer]").dataset.mark`);
				await mark();
				await applied(page, () => copy("web.tsx"));
				await answers(page, "ready", "", `crate ${crate}`);
				assert.equal(await marked(), "kept");
				// The crate implements the gauge's version 1 only: told apart, and reported once.
				await page.open(`/w/${A}/${crate}/2?view=thing-as-probe.answer`);
				await answers(page, "unavailable", "interface_version");
				const reported = await eventually(
					() => page.browser.errors.slice(),
					(errors) => errors.length > 0,
				);
				assert.equal(reported.length, 1);
				assert.match(
					reported[0]!,
					/as thing-as-probe\.gauge v2: .*implements thing-as-probe\.gauge v1 on this server/,
				);
				page.browser.errors.splice(0);
				// The kind's server facet removed, then restored: uninstalled, then ready, on the same element.
				await page.open(`/w/${A}/${crate}/1?view=thing-as-probe.answer`);
				await answers(page, "ready", "", `crate ${crate}`);
				await mark();
				await applied(page, () => rm(join(dir, "server.ts")));
				await answers(page, "unavailable", "uninstalled");
				await applied(page, () => copy("server.ts"));
				await answers(page, "ready", "", `crate ${crate}`);
				assert.equal(await marked(), "kept");
			},
			{ fixtures: true, plugins: [PROBE] },
		);
	});

	it("hosts an interface view with its piece, as the thing's order picks it", async () => {
		await paging(
			"anna",
			async (page, { A }) => {
				const box = await make(page, BOX, A);
				await locate(page, A, { thing: box }, located(box, BOX));
				// The box has no views of its own: its interface's first view, written into the address.
				await page.open(`/w/${A}/t/${box}`);
				await at(page, `/w/${A}/t/${box}?view=thing-as-probe.face`);
				await page.open(`/w/${A}/t/${box}/first?view=thing-as-probe.face`);
				const face = (piece: string) =>
					page.browser.wait(
						`document.querySelector('[data-face="${piece}"][data-reading="box ${box}"]') !== null`,
					);
				await face("first");
				await page.browser.click("[data-face-go]");
				await at(page, `/w/${A}/t/${box}/second?view=thing-as-probe.face`);
				await face("second");
				await page.browser.back();
				await at(page, `/w/${A}/t/${box}/first?view=thing-as-probe.face`);
				await face("first");
			},
			{ fixtures: true, plugins: [PROBE] },
		);
	});
});
