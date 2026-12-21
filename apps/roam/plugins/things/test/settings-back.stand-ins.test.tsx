// A Settings face's way up by where it was opened from (`settings-up.tsx`, `app-order.ts`'s arrival) on page
// stand-ins: opened from an app drawing no Settings face of its own (Home's rows), the base's face goes back to that app
// ("‹ Home", its address keeping `?from=`), not up to its place's Settings, and the link lands on the app again;
// reached any other way (a link with no app, an address typed), it goes up as before; opened from an app with a
// Settings piece of its own (the coding app's), the face shows in that app, its way up as before.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import {
	type AppProps,
	appView,
	FolderIcon,
	PageView,
	Settings,
	useLinks,
	usePageView,
} from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";

const pi = ids.workspace("pi");
const radius = ids.thing("radius");
const RADIUS = { kind: "thing", workspace: pi, thing: radius } as const;

const probe = plugin("roam-home-probe");
const messages = probe.messages({ en: { home: "Home", own: "Own" } });

/** Home's stand-in: an app with no Settings face of its own, its row opening Radius's Settings. */
const HOME = probe.app("home");

/** The coding app's stand-in: an app with a Settings piece of its own, drawing the focus's Settings face there. */
const OWN = probe.app("own");

const facet = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { id: HOME, title: messages.message("home"), icon: FolderIcon, component: HomeApp });
	appView<"main" | "settings">(self, {
		id: OWN,
		title: messages.message("own"),
		icon: FolderIcon,
		component: OwnApp,
		route: {
			parse: (piece) =>
				piece.length === 0
					? { value: "main", inner: [] }
					: piece[0] === "~settings"
						? { value: "settings", inner: piece.slice(1) }
						: undefined,
			format: (value) => (value === "settings" ? ["~settings"] : []),
		},
		settingsPiece: "settings",
	});
});

/** Home's stand-in: a row opening Radius's Settings, as Home's Machines row does. */
function HomeApp() {
	const links = useLinks();
	return (
		<button data-home-row="" onClick={() => links.open(RADIUS, { kind: "settings" })} type="button">
			Machines
		</button>
	);
}

/** The own-settings app: the row, or Radius's Settings face in its own piece. */
function OwnApp({ route }: AppProps<"main" | "settings">) {
	const links = useLinks();
	if (route.value === "settings") return <Settings target={RADIUS} />;
	return (
		<button data-own-row="" onClick={() => links.open(RADIUS, { kind: "settings" })} type="button">
			Settings
		</button>
	);
}

/** The page: what its address shows. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

describe("a Settings face's way up by where it was opened from", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		const opened = page;
		page = undefined;
		if (opened === undefined) return;
		try {
			assert.deepEqual(opened.errors, []);
		} finally {
			await opened.close(context);
		}
	});

	async function opened(address: string): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: radius, kind: ids.kind("roam-home-probe.account"), name: "Radius", ticks: ["read"] }],
				},
				builtIns: ["things"],
				facets: [{ name: "roam-home-probe", facet }],
				address,
			},
			context,
		);
		page.render(<Page />);
		return page;
	}

	it("goes back to an app with no Settings face of its own, not up to the place's Settings", async () => {
		const at = await opened(`/?app=${HOME}`);
		await at.user.click(await present("[data-home-row]"));
		const back = await present(`[data-things-settings-back="${HOME}"]`);
		assert.equal(
			at.history.url,
			`/w/${pi}/t/${radius}/settings?from=${HOME}`,
			"the address keeps where it came from",
		);
		assert.equal(back.textContent, "Home");
		assert.equal(back.getAttribute("href"), `/?app=${HOME}`);
		assert.ok(document.querySelector("[data-things-settings-up]") === null, "no way up to Global's Settings");
		await at.user.click(back);
		await present("[data-home-row]");
		assert.equal(at.history.url, `/?app=${HOME}`, "back on Home");
	});

	it("goes up to the place's Settings when reached any other way", async () => {
		await opened(`/w/${pi}/t/${radius}/settings`);
		await present(`[data-things-settings-up="${pi}"]`);
		assert.ok(document.querySelector("[data-things-settings-back]") === null, "no way back to an app");
	});

	it("shows in an app with a Settings piece of its own, its way up as before", async () => {
		const at = await opened(`/w/${pi}?app=${OWN}`);
		await at.user.click(await present("[data-own-row]"));
		await present(`[data-things-settings-up="${pi}"]`);
		assert.equal(at.history.url, `/w/${pi}/t/${radius}/-/~settings?app=${OWN}`, "in the app");
		assert.ok(document.querySelector("[data-things-settings-back]") === null, "no way back to an app");
	});
});
