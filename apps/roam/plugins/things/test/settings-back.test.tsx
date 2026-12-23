// A Settings face's way up by where it was opened from (`settings-up.tsx`, `app-order.ts`'s arrival) in a
// page: opened from an app drawing no Settings face of its own (Home's rows), the base's face goes back to that app
// ("‹ Home", its address keeping `?from=`), not up to its place's Settings, and the link lands on the app again;
// reached any other way (a link with no app, an address typed), it goes up as before; opened from an app with a
// Settings piece of its own (the coding app's), the face shows in that app, its way up as before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, plugin, type ThingId, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	type AppProps,
	appView,
	FolderIcon,
	PageView,
	Settings,
	type Target,
	useLinks,
	usePageView,
} from "@earendil-works/pi-roam/v1/web";
import { absent, present, worldPage } from "../../../test/world-page.tsx";

/** The case's Radius, a thing in Pi (`opened`). */
let RADIUS: Extract<Target, { readonly kind: "thing" }>;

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

/** Where the page is. */
const here = () => location.pathname + location.search;

/** The page of Pi's owner at what `address` makes of Pi and Radius. */
async function opened(address: (pi: WorkspaceId, radius: ThingId) => string) {
	const made = await worldPage(
		{ as: "owner", builtIns: ["things"], facets: [{ name: "roam-home-probe", facet }] },
		async ({ pi, thing }) => {
			const radius = await thing(DocumentKind, "Radius", pi);
			RADIUS = { kind: "thing", workspace: pi, thing: radius };
			return { address: address(pi, radius), radius, pi };
		},
	);
	made.page.render(<Page />);
	return made;
}

describe("a Settings face's way up by where it was opened from", () => {
	it("goes back to an app with no Settings face of its own, not up to the place's Settings", async () => {
		const { page, pi, radius } = await opened(() => `/?app=${HOME}`);
		await page.user.click(await present("[data-home-row]"));
		const back = await present(`[data-things-settings-back="${HOME}"]`);
		assert.equal(here(), `/w/${pi}/t/${radius}/settings?from=${HOME}`, "the address keeps where it came from");
		assert.equal(back.textContent, "Home");
		assert.equal(back.getAttribute("href"), `/?app=${HOME}`);
		assert.ok(absent("[data-things-settings-up]"), "no way up to Global's Settings");
		await page.user.click(back);
		await present("[data-home-row]");
		assert.equal(here(), `/?app=${HOME}`, "back on Home");
	});

	it("goes up to the place's Settings when reached any other way", async () => {
		const { pi } = await opened((pi, radius) => `/w/${pi}/t/${radius}/settings`);
		await present(`[data-things-settings-up="${pi}"]`);
		assert.ok(absent("[data-things-settings-back]"), "no way back to an app");
	});

	it("shows in an app with a Settings piece of its own, its way up as before", async () => {
		const { page, pi, radius } = await opened((pi) => `/w/${pi}?app=${OWN}`);
		await page.user.click(await present("[data-own-row]"));
		await present(`[data-things-settings-up="${pi}"]`);
		assert.equal(here(), `/w/${pi}/t/${radius}/-/~settings?app=${OWN}`, "in the app");
		assert.ok(absent("[data-things-settings-back]"), "no way back to an app");
	});
});
