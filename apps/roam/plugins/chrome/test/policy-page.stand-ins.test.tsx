// The owner's Policy page (`policy-page.tsx`, the Plugins app's piece `["policy"]`) on page stand-ins, drawn at its
// address as the page root draws it, the owners' values and restrictions served by the test, at both widths: per layer
// its heading, how its file was read and from where, its problems, each field's and lock's state (a field the kind
// doesn't have unnamed, a shown value under its row) and its restrictions; the status line counting what isn't
// applied (a field both reports name once), or what is still being applied. Someone the reports refuse (no owner, or
// the flag lost) sees nothing; an owner who loses the flag while it is open sees it go, row and page, with no error.
// This Pi's Policy row links to it.
// With only one report ready, neither part shows and leaving gives no unused-read warning.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	type AdmitSelf,
	allow,
	bool,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	deny,
	type PolicyReport,
	PolicyReportView,
	type PolicyValues,
	PolicyValuesView,
	plugin,
} from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { appView, PageView, ShapesIcon, useHeld, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { PluginsApp } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { PluginsAppView } from "../plugins-page.tsx";
import { pluginsRoute } from "../plugins-route.ts";
import { POLICY_PAGE, PolicySettingRow } from "../policy-page.tsx";

/**
 * The values: device policy locks MCP files off (in force) and sets a field the kind doesn't have (not applied);
 * pi.json's entry waits for its plugin.
 */
const VALUES: PolicyValues = {
	generation: 3,
	files: [
		{ layer: "admin", label: "device policy", sources: ["/etc/pi/pi.json"] },
		{ layer: "pi", label: "pi.json", sources: ["/home/ana/.config/pi/server/default/pi.json"] },
	],
	entries: [
		{
			layer: "admin",
			key: "pi.mcp.files",
			fields: [
				{ field: "machineFile", known: true, state: { kind: "pushed" }, effective: false },
				{
					field: "colour",
					known: false,
					state: { kind: "leftOut", why: { namespace: "pi.things", key: "policyNoSuchField", params: [] } },
				},
			],
			lock: { kind: "inForce", fields: ["machineFile", "projectFile"] },
		},
		{
			layer: "pi",
			key: "acme.lamps.dimmer",
			waiting: "acme.lamps",
			fields: [{ field: "level", known: false, state: { kind: "waiting", for: "acme.lamps" } }],
			lock: null,
		},
	],
};

/** The restrictions: device policy lets nobody make an SSH machine. */
const REPORT: PolicyReport = {
	generation: 3,
	layers: [
		{ layer: "admin", label: "device policy", read: "read" },
		{ layer: "pi", label: "pi.json", read: "read" },
	],
	kinds: [
		{ name: ids.kind("pi.ssh.machine"), restriction: { make: "none", allow: 0, deny: 0, by: "admin" }, problems: [] },
	],
	problems: [],
};

/** Whether the page's person holds the owner flag now: the reports' admission follows it, as `admitOwner` does. */
const OwnerFlag = plugin("test.policy-page").local("owner-flag", { version: 1, params: {}, members: { on: bool() } });

/** The owners' reports `values` and `report`, admitting while `owner` is set. */
function reports(owner: ReturnType<typeof standInValue<boolean>>, values: PolicyValues, report: PolicyReport): StandIn {
	const admit = (_params: unknown, _principal: unknown, self: AdmitSelf) =>
		self.derive([self.get(OwnerFlag, {}).on], ([on]) => (on ? allow({}) : deny("not an owner")));
	return {
		serve: (host) => {
			host.serve(OwnerFlag, (_params, self) => ({ on: owner.watch(self) }));
			host.serve(PolicyValuesView, () => ({ values: constant(values) }), { admit });
			host.serve(PolicyReportView, () => ({ report: constant(report) }), { admit });
		},
	};
}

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

let page: PageStandIns | undefined;

/** The page's person's owner flag (set by `opened`; a case takes it away). */
let ownerFlag = standInValue<boolean>(true);

afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

/** The Policy page at `viewport`, for an owner or not, with This Pi's row beside it, of `values` and `report`. */
async function opened(
	owner: boolean,
	viewport: Viewport,
	values: PolicyValues = VALUES,
	report: PolicyReport = REPORT,
	failing?: { readonly name: string },
): Promise<PageStandIns> {
	ownerFlag = standInValue<boolean>(owner);
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" },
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
			serve: [reports(ownerFlag, values, report)],
			address: POLICY_PAGE,
			viewport,
		},
		context,
	);
	if (failing !== undefined) page.behavior.failHolds(failing, "report unavailable");
	page.render(
		<>
			<Page />
			<PolicySettingRow />
			<HoldState />
		</>,
	);
	return page;
}

/** What `selector` matches, once drawn. */
const shown = (selector: string) =>
	waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} drawn`);
		return found;
	});

describe("the owner's Policy page, on stand-ins", () => {
	for (const [ready, selector, failing] of [
		["values", '[data-policy-hold="ready"]', PolicyReportView],
		["restrictions", '[data-report-hold="ready"]', PolicyValuesView],
	] as const) {
		it(`leaves without an unused read when only ${ready} are ready`, async () => {
			await opened(true, PHONE, VALUES, REPORT, failing);
			await shown("[data-chrome-plugins-app]");
			await shown(selector);
			assert.ok(document.querySelector("[data-chrome-policy]") === null, "no page");
			assert.ok(document.querySelector("[data-chrome-policy-row]") === null, "no row");
		});
	}

	for (const [read, expected] of [
		["read", "No policy set"],
		["held", "Using the last readable version of a policy file"],
		["unreadable", "Can't read a policy file"],
	] as const) {
		it(`never reports success for a file with no policy (${read})`, async () => {
			await opened(
				true,
				PHONE,
				{ ...VALUES, entries: [] },
				{
					...REPORT,
					layers: REPORT.layers.map((layer) => (layer.layer === "pi" ? { ...layer, read } : layer)),
					kinds: [],
				},
			);
			const status = await shown("[data-chrome-policy-status]");
			assert.equal(status.textContent, expected);
			assert.equal(status.getAttribute("aria-live"), "polite");
		});
	}

	it("does not count an empty value or a kind without a restriction as policy", async () => {
		await opened(
			true,
			PHONE,
			{
				...VALUES,
				entries: [{ layer: "admin", key: "pi.mcp.files", fields: [], lock: null }],
			},
			{ ...REPORT, kinds: [{ name: ids.kind("pi.mcp.files"), problems: [] }] },
		);
		assert.equal((await shown("[data-chrome-policy-status]")).textContent, "No policy set");
	});

	it("reports a restriction without fields or locks as applied", async () => {
		await opened(true, PHONE, { ...VALUES, entries: [] });
		assert.equal((await shown("[data-chrome-policy-status]")).textContent, "All settings applied");
	});

	it("reports a lock without fields or restrictions as applied", async () => {
		await opened(
			true,
			PHONE,
			{
				...VALUES,
				entries: [
					{ layer: "admin", key: "pi.mcp.files", fields: [], lock: { kind: "inForce", fields: ["machineFile"] } },
				],
			},
			{ ...REPORT, kinds: [] },
		);
		assert.equal((await shown("[data-chrome-policy-status]")).textContent, "All settings applied");
		assert.match((await shown("[data-chrome-policy-lock]")).textContent ?? "", /Locked: machineFile/);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const at = viewport === DESKTOP ? "desktop" : "phone";
		it(`shows each layer's file, entries and restrictions, counting what isn't applied (${at})`, async () => {
			await opened(true, viewport);
			assert.equal((await shown("[data-chrome-policy-status]")).textContent, "1 not applied");
			assert.match((await shown('[data-chrome-policy-file="admin"]')).textContent ?? "", /\/etc\/pi\/pi\.json/);
			const field = await shown('[data-chrome-policy-field="pi.mcp.files/machineFile"]');
			assert.equal(field.textContent, "pi.mcp.files › machineFile: false\nApplied");
			const unknown = await shown('[data-chrome-policy-field="pi.mcp.files/colour"]');
			assert.ok(!(unknown.textContent ?? "").includes("colour"), "a key the kind doesn't have unnamed");
			assert.match(unknown.textContent ?? "", /Unknown field/);
			assert.match(
				(await shown('[data-chrome-policy-lock="pi.mcp.files"]')).textContent ?? "",
				/Locked: machineFile and projectFile/,
			);
			assert.match(
				(await shown('[data-chrome-policy-restriction="pi.ssh.machine"]')).textContent ?? "",
				/make: none/,
			);
			assert.match(
				(await shown('[data-chrome-policy-field="acme.lamps.dimmer/level"]')).textContent ?? "",
				/Waiting for acme\.lamps/,
			);
			const row = await shown("[data-chrome-policy-row]");
			assert.equal(row.closest("a")?.getAttribute("href") ?? row.getAttribute("href"), POLICY_PAGE);
		});

		it(`says what is still being applied, never that everything is applied (${at})`, async () => {
			await opened(true, viewport, { ...VALUES, entries: VALUES.entries.slice(1) });
			await shown('[data-chrome-policy-field="acme.lamps.dimmer/level"]');
			assert.equal((await shown("[data-chrome-policy-status]")).textContent, "Being applied");
		});

		it(`distinguishes missing files from an applied policy (${at})`, async () => {
			await opened(
				true,
				viewport,
				{ ...VALUES, entries: [] },
				{
					...REPORT,
					kinds: [],
					layers: REPORT.layers.map((layer) => ({ ...layer, read: "absent" })),
				},
			);
			assert.equal((await shown("[data-chrome-policy-status]")).textContent, "No policy set");
		});

		it(`counts a field both reports name as left out once (${at})`, async () => {
			const colour = {
				layer: "admin" as const,
				at: "/kinds/pi.mcp.files/value/colour",
				why: { namespace: "pi.things", key: "policyNoSuchField", params: [] },
			};
			await opened(
				true,
				viewport,
				{ ...VALUES, entries: VALUES.entries.slice(0, 1) },
				{ ...REPORT, kinds: [{ name: ids.kind("pi.mcp.files"), problems: [colour] }] },
			);
			assert.equal((await shown("[data-chrome-policy-status]")).textContent, "1 not applied");
		});

		it(`takes the page and the row away when the owner flag is lost while it is open (${at})`, async () => {
			await opened(true, viewport);
			await shown('[data-chrome-policy-lock="pi.mcp.files"]');
			await shown("[data-chrome-policy-row]");
			ownerFlag.set(false);
			await waitFor(() =>
				assert.notEqual(document.querySelector("[data-policy-hold]")?.getAttribute("data-policy-hold"), "ready"),
			);
			await waitFor(() => assert.ok(document.querySelector("[data-chrome-policy]") === null, "the page gone"));
			assert.ok(document.querySelector("[data-chrome-policy-row]") === null, "the row gone");
			assert.ok(document.querySelector("[data-chrome-plugins-app]") !== null, "the Plugins app still drawn");
		});

		it(`shows nothing to someone the reports refuse (${at})`, async () => {
			await opened(false, viewport);
			await shown("[data-chrome-plugins-app]");
			await waitFor(() =>
				assert.notEqual(document.querySelector("[data-policy-hold]")?.getAttribute("data-policy-hold"), "loading"),
			);
			assert.ok(document.querySelector("[data-chrome-policy]") === null, "no page");
			assert.ok(document.querySelector("[data-chrome-policy-row]") === null, "no row");
		});
	}
});
