// The page's reports of its plugins (`src/web/page-plugins.ts`) in a browser: a web facet that builds and fails to
// load in the owner's page (`test/plugins/web-load-failure`) reaches the server, in the page's entry of the running
// hosts' failures and the server's log, its first line saying it failed to load in a page; the page's console keeps
// Chord's reports of both attempts. A script throwing a value that can't be shown (no prototype) still lets the page
// start and is reported by its type. An open page whose plugin's new script throws after an apply reports it at once.
// The server's side (owners only, logged once, the next apply's record) is
// `test/page-plugins-server.test.ts`'s. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (scripts that fail to load or change under the page)

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type HostFailures, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { recording } from "./observer.ts";
import { pluginFile } from "./support.ts";
import { eventually } from "./until.ts";

/** Chord retries a plugin left out of the initial load when the first WebScripts snapshot arrives. */
async function checkLoadReports(page: OpenedPage): Promise<void> {
	const errors = await eventually(
		() => page.browser.errors,
		(lines) => lines.length >= 2,
	);
	assert.match(errors[0]!, /^chord page: .*kind: plugins/);
	assert.deepEqual(errors, [errors[0], errors[0]], "only the initial failure and its retry");
	assert.deepEqual(
		page.server.errors.map((error) => error.kind),
		["web_plugin_failed"],
		"the server's log, once",
	);
}

describe("the page's reports of its plugins", { skip: BROWSER_SKIP }, () => {
	it("tells the server of a web facet that failed to load in the owner's page", async () => {
		const page = await openPage(
			{ plugins: ["test/plugins/web-load-failure"], as: owner, viewport: DESKTOP },
			context,
		);
		try {
			const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
			const observer = recording<readonly HostFailures[]>();
			const attached = await runtime.plugins.failures(observer, context);
			const web = () =>
				(observer.values.at(-1) ?? (attached?.value as readonly HostFailures[])).find(
					({ host }) => host.kind === "web",
				)?.failed ?? [];
			await page.open("/");
			await eventually(web, (failed) => failed.length > 0);
			assert.deepEqual(web(), [
				{
					plugin: ids.pluginPath("web-load-failure"),
					lines: ['failed to load in a page: plugin "web-load-failure": web-load-failure: broken in the page'],
				},
			]);
			await checkLoadReports(page);
		} finally {
			await page.close(context);
		}
	});

	it("starts the page when a web facet throws a value that can't be shown, and reports it by its type", async () => {
		const page = await openPage({ plugins: [], as: owner, viewport: DESKTOP }, context);
		try {
			await writeFile(
				await pluginFile(page.server.userRoot, "unshown", "web.ts"),
				"throw Object.create(null);\nexport default {};\n",
			);
			await page.server.apply(context);
			const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
			const observer = recording<readonly HostFailures[]>();
			const attached = await runtime.plugins.failures(observer, context);
			const web = () =>
				(observer.values.at(-1) ?? (attached?.value as readonly HostFailures[])).find(
					({ host }) => host.kind === "web",
				)?.failed ?? [];
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-title-bar]") !== null`);
			await eventually(web, (failed) => failed.length > 0);
			assert.deepEqual(web(), [
				{
					plugin: ids.pluginPath("unshown"),
					lines: ["failed to load in a page: [an unprintable object]"],
				},
			]);
			await checkLoadReports(page);
		} finally {
			await page.close(context);
		}
	});

	it("reports a plugin whose new script throws in an open page after an apply", async () => {
		const page = await openPage({ plugins: [], as: owner, viewport: DESKTOP }, context);
		try {
			const file = await pluginFile(page.server.userRoot, "later", "web.ts");
			await writeFile(
				file,
				'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
			);
			await page.server.apply(context);
			const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
			const observer = recording<readonly HostFailures[]>();
			const attached = await runtime.plugins.failures(observer, context);
			const web = () =>
				(observer.values.at(-1) ?? (attached?.value as readonly HostFailures[])).find(
					({ host }) => host.kind === "web",
				)?.failed ?? [];
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-title-bar]") !== null`);
			assert.deepEqual(web(), []);
			await writeFile(file, 'throw new Error("later: broken after the apply");\nexport default {};\n');
			const later = ids.pluginPath("later");
			await until(page.server.plugins, (state) => state.dirty.includes(later), within("the edit marked", context));
			await page.server.apply(context);
			await eventually(web, (failed) => failed.length > 0);
			assert.deepEqual(web(), [
				{ plugin: later, lines: ["failed to load in a page: later: broken after the apply"] },
			]);
			assert.deepEqual(
				page.server.errors.map((error) => error.kind),
				["web_plugin_failed"],
			);
		} finally {
			await page.close(context);
		}
	});
});
