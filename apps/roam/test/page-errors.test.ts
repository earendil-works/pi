// The errors Pi's page hits while it runs (`src/web/page-errors.ts`, `src/page-errors-store.ts`) in a browser, with a
// probe plugin in the user root (`probeSource`: a page hold that renders nothing, and on the window's
// `page-errors-probe` event throws while rendering, throws in the handler, rejects a promise nobody awaits, or
// reports through `reportError`): each reaches the plugins view's `pageErrors` under the probe, at its file and line,
// a render error with its component's source name; the same throw thrice is one entry counted thrice; the first load's
// frames are the combined file's, an apply's the probe's own script, both mapped; an apply changing the probe clears
// its errors and the same throw after it is new; another person's page reports as them. The collector and the store's
// bounds are `test/page-errors-collector.test.ts`'s and `test/page-errors-store.test.ts`'s. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (the page's errors after a live update)

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PageError, until } from "@earendil-works/pi-roam/v1";
import { type PageErrorsView, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	person,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { recording } from "./observer.ts";
import { pluginFile } from "./support.ts";
import { eventually } from "./until.ts";

/** The probe, by its Chord name. */
const PROBE = ids.pluginPath("page-errors-probe");

/** The line of `web.tsx` its render error is thrown at. */
const RENDER_LINE = 23;

/** The probe's web facet at `version` (its lines the same at every version: only the version's text changes). */
function probeSource(version: number): string {
	return [
		`const VERSION = "${version}";`,
		'import { defineFacet, reportError } from "@earendil-works/pi-roam/v1";',
		'import { pageHold } from "@earendil-works/pi-roam/v1/web";',
		'import { useEffect, useState } from "react";',
		"",
		"function ProbeHold() {",
		"	const [broken, setBroken] = useState(false);",
		"	useEffect(() => {",
		"		const act = (event: Event) => {",
		"			const what = (event as CustomEvent<string>).detail;",
		'			if (what === "render") setBroken(true);',
		'			if (what === "reject") void Promise.reject(new Error("probe: a promise rejected"));',
		'			if (what === "report") reportError("probe: reported", new Error("probe: caught"));',
		'			if (what === "throw") throw new Error("probe: a handler threw");',
		"		};",
		'		window.addEventListener("page-errors-probe", act);',
		'		return () => window.removeEventListener("page-errors-probe", act);',
		"	}, []);",
		"	return <Shown broken={broken} />;",
		"}",
		"",
		"function Shown({ broken }: { readonly broken: boolean }) {",
		'	if (broken) throw new TypeError("probe: count is undefined");',
		"	return <span data-probe-version={VERSION} hidden />;",
		"}",
		"",
		"export default defineFacet((_host, self) => {",
		"	pageHold(self, ProbeHold);",
		"});",
		"",
	].join("\n");
}

/** A page with the probe at version 1 applied, as `as`, its server's page errors followed. */
async function opened(as: Parameters<typeof openPage>[0]["as"]) {
	const page = await openPage({ plugins: [], as, viewport: DESKTOP }, context);
	const file = await pluginFile(page.server.userRoot, "page-errors-probe", "web.tsx");
	await writeFile(file, probeSource(1));
	await page.server.apply(context);
	const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
	const observer = recording<PageErrorsView>();
	const attached = await runtime.plugins.pageErrors(observer, context);
	const probed = () => (observer.values.at(-1) ?? attached!.value).errors.filter(({ plugin }) => plugin === PROBE);
	await page.open("/");
	await version(page, 1);
	return { page, file, probed };
}

/** Waits until the page runs the probe at `version`. */
function version(page: OpenedPage, version: number): Promise<unknown> {
	return page.browser.wait(`document.querySelector('[data-probe-version="${version}"]') !== null`);
}

/** Has the probe do `what` in the page. */
function probe(page: OpenedPage, what: "render" | "throw" | "reject" | "report"): Promise<unknown> {
	return page.browser.evaluate(`window.dispatchEvent(new CustomEvent("page-errors-probe", { detail: "${what}" }))`);
}

/** An entry as a case compares it. */
function shown({ kind, message, where, component, count }: PageError) {
	return { kind, message, where, component, count };
}

describe("the errors the page hits", { skip: BROWSER_SKIP }, () => {
	it("reach the server under the plugin that threw them, at its file and line, a render error with its component", async () => {
		const { page, probed } = await opened(owner);
		try {
			await probe(page, "throw");
			await probe(page, "throw");
			await probe(page, "throw");
			await probe(page, "reject");
			await probe(page, "report");
			await probe(page, "render");
			await eventually(probed, (rows) => rows.length === 4 && rows[0]!.count === 3);
			assert.deepEqual(probed().map(shown), [
				{
					kind: "uncaught",
					message: "Error: probe: a handler threw",
					where: "web.tsx:14:32",
					component: null,
					count: 3,
				},
				{
					kind: "rejection",
					message: "Error: probe: a promise rejected",
					where: "web.tsx:12:47",
					component: null,
					count: 1,
				},
				{
					kind: "reported",
					message: "probe: reported: Error: probe: caught",
					where: "web.tsx:13:58",
					component: null,
					count: 1,
				},
				{
					kind: "render",
					message: "TypeError: probe: count is undefined",
					where: `web.tsx:${RENDER_LINE}:20`,
					component: "Shown",
					count: 1,
				},
			]);
			const [first] = probed();
			assert.deepEqual([first!.by, first!.owner], [{ kind: "person", person: page.as.person }, true]);
			assert.match(first!.stack[0]!, /^at act \(page-errors-probe\/web\.tsx:14:32\)$/);
			assert.ok(page.server.pageErrors.some((line) => line.startsWith("page error: ")));
		} finally {
			await page.close(context);
		}
	});

	it("are cleared by an apply that changes the plugin; the same throw after it is new, through its own script", async () => {
		const { page, file, probed } = await opened(owner);
		try {
			await probe(page, "throw");
			await eventually(probed, (rows) => rows.length === 1);
			await writeFile(file, probeSource(2));
			await until(page.server.plugins, (state) => state.dirty.includes(PROBE), within("the edit marked", context));
			await page.server.apply(context);
			assert.deepEqual(probed(), [], "cleared by the apply");
			await version(page, 2);
			await probe(page, "throw");
			await eventually(probed, (rows) => rows.length === 1);
			assert.deepEqual(probed().map(shown), [
				{
					kind: "uncaught",
					message: "Error: probe: a handler threw",
					where: "web.tsx:14:32",
					component: null,
					count: 1,
				},
			]);
		} finally {
			await page.close(context);
		}
	});

	it("of another person's page carry who sent them", async () => {
		const { page, probed } = await opened((server, ctx) => person(server, { name: "Leo" }, ctx));
		try {
			await probe(page, "reject");
			await eventually(probed, (rows) => rows.length === 1);
			const [row] = probed();
			assert.deepEqual([row!.by, row!.name, row!.owner], [{ kind: "person", person: page.as.person }, "Leo", false]);
		} finally {
			await page.close(context);
		}
	});
});
