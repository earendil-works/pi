// The owner's Policy page (`policy-page.tsx`, the Plugins app's piece `["policy"]`) in a page of its own, drawn at its
// address as the page root draws it, the owners' values and restrictions the server's own reports of a device policy and
// a `pi.json` the case writes, at both widths: per layer
// its heading, how its file was read and from where, its problems, each field's and lock's state (a field the kind
// doesn't have unnamed, a shown value under its row) and its restrictions; the status line counting what isn't
// applied (a field both reports name once), or what is still being applied. Someone the reports refuse (no owner, or
// the flag lost) sees nothing; an owner who loses the flag while it is open sees it go, row and page, with no error.
// This Pi's Policy row links to it.
// With only one report ready, neither part shows and leaving gives no unused-read warning.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, PolicyReportView, PolicyValuesView } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { appView, PageView, ShapesIcon, useHeld, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { present, worldPage } from "../../../test/world-page.tsx";
import { PluginsApp } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { PluginsAppView } from "../plugins-page.tsx";
import { pluginsRoute } from "../plugins-route.ts";
import { POLICY_PAGE, PolicySettingRow } from "../policy-page.tsx";
import { piJson, piJsonUnreadable } from "./policy-page.component.node.ts";

/**
 * The device policy: MCP files locked off (in force), a field the kind doesn't have (not applied), and nobody makes an
 * SSH machine.
 */
const DEVICE = {
	kinds: {
		"pi.mcp.files": { value: { machineFile: false, colour: "red" }, lock: true },
		"pi.ssh.host": { make: "none" },
	},
};

/** The Pi's own: a value waiting for its plugin. */
const WAITING = { kinds: { "acme.lamps.dimmer": { value: { level: 3 } } } };

/** How the owners' holds stand (what a refused case waits on before it looks). */
function HoldState() {
	const values = useHeld(PolicyValuesView, {}, NO_READ);
	const report = useHeld(PolicyReportView, {}, NO_READ);
	return <span data-policy-hold={values.kind} data-report-hold={report.kind} />;
}

/** A hold reading no member (`HoldState` reads only how it stands). */
const NO_READ = [] as const;

/** The page root: the page view the address names. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/**
 * The Policy page at `viewport`, for an owner or not, with This Pi's row beside it, under the device policy `device` and
 * the Pi's own `pi` (none: no such file); holds of `failing` refused.
 */
async function opened({
	owner = true,
	viewport = PHONE,
	device,
	pi,
	failing,
}: {
	readonly owner?: boolean;
	readonly viewport?: Viewport;
	readonly device?: object;
	readonly pi?: object;
	readonly failing?: { readonly name: string };
}): Promise<ComponentPage> {
	const { page } = await worldPage(
		{
			as: "viewer",
			builtIns: ["things"],
			facets: [
				{
					name: "plugins-app",
					facet: defineFacet((_host, self) =>
						appView(self, {
							id: PluginsApp,
							title: messages.message("plugins"),
							icon: ShapesIcon,
							component: PluginsAppView,
							route: pluginsRoute,
							listed: false,
						}),
					),
				},
			],
			viewport,
		},
		async ({ person, things }) => {
			if (owner) await things.setOwner({ person, owner: true });
			if (device !== undefined) await devicePolicy("pi.json", device);
			if (pi !== undefined) await piJson(JSON.stringify(pi));
			return { address: POLICY_PAGE };
		},
	);
	if (failing !== undefined) page.calls.refuseHolds(failing, "report unavailable");
	page.render(
		<>
			<Page />
			<PolicySettingRow />
			<HoldState />
		</>,
	);
	return page;
}

/** Waits until the status line says `text`. */
const status = (text: string) =>
	waitFor(() => assert.equal(document.querySelector("[data-chrome-policy-status]")?.textContent, text));

/** Waits until what `selector` matches says what `text` matches. */
const says = (selector: string, text: RegExp) =>
	waitFor(() => assert.match(document.querySelector(selector)?.textContent ?? "", text));

describe("the owner's Policy page", () => {
	for (const [ready, selector, failing] of [
		["values", '[data-policy-hold="ready"]', PolicyReportView],
		["restrictions", '[data-report-hold="ready"]', PolicyValuesView],
	] as const) {
		it(`leaves without an unused read when only ${ready} are ready`, async () => {
			const page = await opened({ failing });
			await present("[data-chrome-plugins-app]");
			await present(selector);
			await page.loaded();
			assert.ok(document.querySelector("[data-chrome-policy]") === null, "no page");
			assert.ok(document.querySelector("[data-chrome-policy-row]") === null, "no row");
		});
	}

	for (const [read, expected, changed] of [
		["read", "No policy set", undefined],
		// A file of bad bytes is read as its last good version (`kept`): one that can't be read at all holds its layer's.
		["held", "Using the last readable version of a policy file", piJsonUnreadable],
		["unreadable", "Can't read a policy file", () => piJson("{")],
	] as const) {
		it(`never reports success for a file with no policy (${read})`, async () => {
			await opened({ device: {}, ...(read === "unreadable" ? {} : { pi: {} }) });
			await says('[data-chrome-policy-file="admin"]', /^Read from:/);
			await says('[data-chrome-policy-file="pi"]', read === "unreadable" ? /^Not set/ : /^Read from:/);
			await status("No policy set");
			await changed?.();
			await status(expected);
			assert.equal((await present("[data-chrome-policy-status]")).getAttribute("aria-live"), "polite");
		});
	}

	it("does not count an empty value or a kind without a restriction as policy", async () => {
		await opened({ device: { kinds: { "pi.mcp.files": { value: {} } } } });
		await says('[data-chrome-policy-file="admin"]', /^Read from:/);
		await status("No policy set");
	});

	it("reports a restriction without fields or locks as applied", async () => {
		await opened({ device: { kinds: { "pi.ssh.host": { make: "none" } } } });
		await status("All settings applied");
	});

	it("reports a lock without fields or restrictions as applied", async () => {
		await opened({ device: { kinds: { "pi.mcp.files": { lock: true } } } });
		await status("All settings applied");
		assert.match(
			(await present("[data-chrome-policy-lock]")).textContent ?? "",
			/Locked: machineFile and projectFile$/,
		);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const at = viewport === DESKTOP ? "desktop" : "phone";
		it(`shows each layer's file, entries and restrictions, counting what isn't applied (${at})`, async () => {
			await opened({ viewport, device: DEVICE, pi: WAITING });
			await says('[data-chrome-policy-lock="pi.mcp.files"]', /Locked: machineFile and projectFile/);
			await status("1 not applied");
			await says('[data-chrome-policy-file="admin"]', /\/pi\.json$/);
			await waitFor(() =>
				assert.equal(
					document.querySelector('[data-chrome-policy-field="pi.mcp.files/machineFile"]')?.textContent,
					"pi.mcp.files › machineFile: false\nApplied",
				),
			);
			const unknown = await present('[data-chrome-policy-field="pi.mcp.files/colour"]');
			assert.ok(!(unknown.textContent ?? "").includes("colour"), "a key the kind doesn't have unnamed");
			assert.match(unknown.textContent ?? "", /Unknown field/);
			assert.match(
				(await present('[data-chrome-policy-restriction="pi.ssh.host"]')).textContent ?? "",
				/make: none/,
			);
			await says('[data-chrome-policy-field="acme.lamps.dimmer/level"]', /Waiting for acme\.lamps/);
			const row = await present("[data-chrome-policy-row]");
			assert.equal(row.closest("a")?.getAttribute("href") ?? row.getAttribute("href"), POLICY_PAGE);
		});

		it(`says what is still being applied, never that everything is applied (${at})`, async () => {
			await opened({ viewport, pi: WAITING });
			await present('[data-chrome-policy-field="acme.lamps.dimmer/level"]');
			await status("Being applied");
		});

		it(`distinguishes missing files from an applied policy (${at})`, async () => {
			await opened({ viewport });
			await status("No policy set");
			assert.match((await present('[data-chrome-policy-file="pi"]')).textContent ?? "", /^Not set$/);
		});

		it(`counts a field both reports name as left out once (${at})`, async () => {
			await opened({ viewport, device: { kinds: { "pi.mcp.files": DEVICE.kinds["pi.mcp.files"] } } });
			// The values' report names it on its row, the restrictions' as a problem.
			await present('[data-chrome-policy-field="pi.mcp.files/colour"]');
			await present('[data-chrome-policy-problem$="/colour"]');
			await status("1 not applied");
		});

		it(`takes the page and the row away when the owner flag is lost while it is open (${at})`, async () => {
			const page = await opened({ viewport, device: DEVICE });
			await present('[data-chrome-policy-lock="pi.mcp.files"]');
			await present("[data-chrome-policy-row]");
			await present('[data-policy-hold="ready"]');
			await page.things.setOwner({ person: page.person, owner: false });
			await waitFor(() =>
				assert.notEqual(document.querySelector("[data-policy-hold]")?.getAttribute("data-policy-hold"), "ready"),
			);
			await waitFor(() => assert.ok(document.querySelector("[data-chrome-policy]") === null, "the page gone"));
			assert.ok(document.querySelector("[data-chrome-policy-row]") === null, "the row gone");
			// No owner any more: the Plugins app itself says it isn't theirs.
			await present("[data-things-not-available]");
			assert.ok(document.querySelector("[data-chrome-plugins-app]") === null, "nor the app's frame");
		});

		it(`shows nothing to someone the reports refuse (${at})`, async () => {
			const page = await opened({ owner: false, viewport });
			await present("[data-things-not-available]");
			await page.loaded();
			assert.notEqual(document.querySelector("[data-policy-hold]")?.getAttribute("data-policy-hold"), "ready");
			assert.ok(document.querySelector("[data-chrome-policy]") === null, "no page");
			assert.ok(document.querySelector("[data-chrome-policy-row]") === null, "no row");
		});
	}
});
