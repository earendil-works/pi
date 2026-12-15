// The person's own modal route (`me-modal-route.tsx`, `?modal=pi.chrome.me[/<section>]`) on page stand-ins, over the
// chrome's frame, their sign-ins (`MySignIns`) the case's and this page's own sign-in its token in this tab's storage,
// a preference row of the case's own beside the chrome's. On a desktop: the person heads it on one line, the dialog's
// title (their initial and their name, their role the profile's alone); its sections in groups under their headings
// (You: Profile; Your preferences: Preferences; Sign-ins and security: Sign-ins), the start showing the profile, the
// chosen section's link taking the focus as it opens; a section's plain link chooses it in place (a replace, no step);
// a piece no section has (an old preference's) goes back to the start in place; the profile as rows (name, role: Owner
// or Person, groups, "None" for none), the name renamed in a sheet of its own, Escape in its field ending the edit
// alone, the modal route dimmed meanwhile; the preferences as every preference's row under its group's heading (the
// chrome's and the case's sharing Appearance, one of no group last), a description under its title; Sign out neutral
// (at the navigation's foot, in this browser's sheet), one request for two clicks while its answer is on its way, its
// failure in the chrome's words; the close button closes it in place for a page that came with it. On a phone: the
// head, the groups as rows, Sign out below them (the same), a row chooses its section in place, its bar Back, the
// section's title, then the close button, Back to the rows in place. In a browser (`me-modal-route.test.ts`): opened
// from the account at both widths and both colour schemes, Back and Forward, the sign-ins listed and ended, Escape, the
// focus after a reload, the sizes.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	ordered,
	type P4Principal,
	PAGE_SIGN_IN_STORAGE,
	type PiPersonRow,
	type PluginFacet,
	plugin,
	SIGN_OUT_PATH,
	Translations,
} from "@earendil-works/p4/v1";
import { MySignIn, MySignIns } from "@earendil-works/p4/v1/sign-in";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInGroup,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { RowList, ValueRow } from "@earendil-works/p4/v1/web";
import { type PreferenceRowProps, preferenceView } from "@earendil-works/p4/v1/web/preferences";
import { waitFor } from "@testing-library/dom";
import { SIGN_OUT_FAILED } from "./chrome-page.ts";
import { Root } from "./chrome-stand-ins.tsx";

const anna = ids.person("anna");

/** This page's own sign-in. */
const OWN: MySignIn = {
	signIn: ids.signIn("s1"),
	provider: "test",
	label: "Chrome · Linux",
	kind: "browser",
	createdAt: ids.epochMs(1000),
	lastUsedAt: ids.epochMs(2000),
};

/** Anna's sign-ins: this browser's. */
const SIGN_INS: StandIn = (() => {
	const rows = standInRows("my-sign-ins", ordered(MySignIn, { key: ["signIn"] }), [OWN]);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(MySignIns, (_params, _principal, self) => ({
				list: rows.list(self, "list").value,
				more: async () => null,
				revoke: async () => true,
			}));
		},
	};
})();

/** Kids, managed by the owners, with Anna in it (twice: by hand and by a link: one group all the same). */
const KIDS: StandInGroup = {
	info: { group: ids.group("kids"), name: "Kids", managedBy: { kind: "people" } },
	members: [{ person: anna, name: "Anna", source: { kind: "manual" }, removable: true }],
};

/** The case's own preferences: one in the chrome's Appearance group with a line, one in no group. */
const probe = plugin("x-me-probe");
const words = probe.messages({
	en: { motion: "Reduce motion", appearance: "Appearance", motionHint: "Fewer moving parts", sound: "Sound" },
});
const MOTION = probe.preference("motion", { version: 1, schema: bool(), default: false });
const SOUND = probe.preference("sound", { version: 1, schema: bool(), default: false });

/** A preference's row as its plugin draws it: its label and its line, read only. */
function ProbeRow({ label, description }: PreferenceRowProps) {
	return (
		<RowList>
			<ValueRow data={{ "data-probe-row": label }} description={description} label={label} value="Off" />
		</RowList>
	);
}

const preferences: PluginFacet<P4Principal> = {
	name: "x-me-probe",
	facet: defineFacet((_host, self) => {
		self.contribute(Translations, words.translations);
		preferenceView(self, {
			preference: MOTION,
			title: words.message("motion"),
			group: words.message("appearance"),
			description: words.message("motionHint"),
			component: ProbeRow,
		});
		preferenceView(self, {
			preference: SOUND,
			title: words.message("sound"),
			component: ProbeRow,
		});
	}),
};

/** The modal route's address over home, at `section` (none: its start). */
const at = (section?: string) => `/?modal=pi.chrome.me${section === undefined ? "" : `/${section}`}`;

let page: PageStandIns | undefined;
const realFetch = globalThis.fetch;

afterEach(async () => {
	globalThis.fetch = realFetch;
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The texts of what `selector` finds, in order. */
const texts = (selector: string) => [...document.querySelectorAll(selector)].map((element) => element.textContent);

/** The section the modal route shows (`data-me-shown`), once one is. */
const shown = () => document.querySelector<HTMLElement>("[data-me-shown]")?.dataset.meShown;

/** Anna's page at `address`, an owner or a member, this tab's sign-in `s1`, at `viewport`, the chrome's frame drawn. */
async function opened(address: string, viewport: Viewport = DESKTOP, owner = false): Promise<PageStandIns> {
	const row: PiPersonRow = { person: anna, name: "Anna", owner, machineOwner: false, firstRole: null, roleCount: 0 };
	page = await pageStandIns(
		{
			as: { person: anna, name: "Anna", owner },
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
			people: [row],
			groups: [KIDS],
			serve: [SIGN_INS],
			builtIns: ["chrome", "things", "layout", "preferences"],
			facets: [preferences],
			address,
			viewport,
		},
		context,
	);
	sessionStorage.setItem(PAGE_SIGN_IN_STORAGE, "s1.secret");
	page.render(<Root />);
	await present("[data-me]");
	return page;
}

/**
 * Clicks `signOut` twice while the sign-out is on its way: one request, Sign out disabled meanwhile, then its failure
 * (a 500) said in the chrome's words.
 */
async function signsOutOnce(signOut: HTMLElement): Promise<void> {
	let sent = 0;
	let answer: (response: Response) => void = () => {};
	globalThis.fetch = async (input) => {
		assert.equal(String(input), SIGN_OUT_PATH, "only the sign-out is sent");
		sent++;
		return new Promise<Response>((resolve) => {
			answer = resolve;
		});
	};
	await page!.user.click(signOut);
	await waitFor(() => assert.ok(sent === 1 && signOut.hasAttribute("disabled"), "sent once, disabled"));
	signOut.click();
	answer(new Response(null, { status: 500 }));
	await waitFor(() => assert.equal(document.querySelector("[data-error-line]")?.textContent, SIGN_OUT_FAILED));
	assert.equal(sent, 1, "one sign-out for two clicks");
}

describe("the person's own modal route on a desktop", () => {
	// Review round 2 (B): the person heads it, one line, no "Your page"; their role is the profile's alone.
	it("is headed by the person on one line, its title: their initial and their name, nothing more", async () => {
		await opened(at(), DESKTOP, true);
		const title = await present("[data-me] h2");
		await waitFor(() => assert.equal(title.textContent, "Anna"));
		assert.equal(document.querySelector("[data-me]")?.getAttribute("aria-labelledby"), title.id, "the dialog's name");
		assert.deepEqual(
			[...title.parentElement!.children].map((child) =>
				child === title ? "name" : child.hasAttribute("data-person-initial") ? "initial" : child.outerHTML,
			),
			["initial", "name"],
			"the initial and the name alone",
		);
	});

	it("lists its sections in groups under their headings, shows the profile at its start, its link focused", async () => {
		await opened(at());
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-me-section]")].map((link) => link.dataset.meSection),
				["profile", "preferences", "sign-ins"],
			),
		);
		assert.deepEqual(
			[...document.querySelectorAll("[data-me] nav > div")].map((group) => [
				group.firstElementChild?.textContent,
				[...group.querySelectorAll("[data-me-section]")].map((link) => link.textContent),
			]),
			[
				["You", ["Profile"]],
				["Your preferences", ["Preferences"]],
				["Sign-ins and security", ["Sign-ins"]],
			],
		);
		await waitFor(() => assert.equal(shown(), "profile"));
		const profile = document.querySelector("[data-me-section='profile']");
		assert.equal(profile?.getAttribute("aria-current"), "page");
		await waitFor(() =>
			assert.ok(profile !== null && document.activeElement === profile, "the chosen section's link focused"),
		);
	});

	// Review round 2 (B): the focus went to the first link whatever the section.
	it("focuses the chosen section's link as it opens on a section", async () => {
		await opened(at("sign-ins"));
		const link = await present("[data-me-section='sign-ins']");
		await waitFor(() => assert.ok(document.activeElement === link, "the chosen section's link focused"));
	});

	// Review round 2 (A.3): a plain link, no mark: the address decides it is in place.
	it("chooses a section by its plain link in place: a replace, no step", async () => {
		const page = await opened(at("profile"));
		const link = await present("[data-me-section='sign-ins']");
		assert.equal(link.getAttribute("href"), at("sign-ins"), "a real link");
		assert.ok(!link.hasAttribute("data-in-place"), "nothing marked on it");
		const before = page.log.moves.length;
		await page.user.click(link);
		await waitFor(() => assert.equal(shown(), "sign-ins"));
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: at("sign-ins") }]);
		await present("[data-sign-ins] [data-this-browser]");
	});

	it("goes back to its start in place for a piece no section has (a preference's of old)", async () => {
		const page = await opened(at("pi.chrome.theme"));
		await waitFor(() => assert.equal(page.history.url, at()));
		assert.deepEqual(page.log.moves.slice(1), [{ kind: "replace", to: at() }]);
		await waitFor(() => assert.equal(shown(), "profile"));
	});

	it("shows the profile as rows under its heading: name, role, groups", async () => {
		await opened(at("profile"), DESKTOP, true);
		await waitFor(() => assert.equal(document.querySelector("[data-me-groups]")?.textContent, "GroupsKids"));
		assert.equal(document.querySelector("[data-me-shown] h3, [data-me] h3")?.textContent, "Profile");
		assert.equal(document.querySelector("[data-me-name]")?.textContent, "NameAnna");
		assert.equal(document.querySelector("[data-me-role]")?.textContent, "RoleOwner", "an owner's role");
	});

	it("says None for no group, and Person for a member's role", async () => {
		const page = await opened(at("profile"));
		page.behavior.setGroups([]);
		await waitFor(() => assert.equal(document.querySelector("[data-me-groups]")?.textContent, "GroupsNone"));
		assert.equal(document.querySelector("[data-me-role]")?.textContent, "RolePerson", "a member's role");
	});

	// Review round 2 (A.7): Escape in the field closed the modal route with the edit.
	it("renames in a sheet of its own; Escape in its field ends the edit alone, the next closes the modal route", async () => {
		const page = await opened(at("profile"));
		// The modal route's focus lands on the chosen section's link as it opens: a field focused before it would lose it.
		await waitFor(() =>
			assert.ok(document.activeElement?.getAttribute("data-me-section") === "profile", "the modal route's focus"),
		);
		// A button once the person's hold says they may rename (drawn with their name before).
		await page.user.click(await present("button[data-me-name]"));
		const field = await present("[data-me-rename] [data-things-row-rename]");
		await waitFor(() => assert.ok(document.activeElement === field, "the name's field focused"));
		await waitFor(() => assert.ok(document.querySelector("[data-me][data-nested-dialog-open]") !== null, "dimmed"));
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-me-rename]") === null, "the edit ended"));
		assert.ok(document.querySelector("[data-me]") !== null, "the modal route stays");
		await waitFor(() => assert.ok(document.querySelector("[data-me][data-nested-dialog-open]") === null));
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-me]") === null, "then the modal route closes"));
	});

	// Review round 2 (B): one Preferences section, rows by group.
	it("lists every preference's row under its group's heading, a group shared by its text, one of none last", async () => {
		await opened(at("preferences"));
		await present("[data-probe-row='Sound']");
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-preference-group]")].map((group) => [
				group.dataset.preferenceGroup,
				[...group.querySelectorAll("[data-preference-choice], [data-probe-row]")].map(
					(row) => row.getAttribute("data-preference-choice") ?? row.getAttribute("data-probe-row"),
				),
			]),
			[
				["Appearance", ["pi.chrome.theme", "Reduce motion"]],
				["Language and region", ["pi.chrome.language"]],
				["", ["Sound"]],
			],
		);
		assert.deepEqual(texts("[data-preference-group] h3"), ["Appearance", "Language and region"]);
		assert.equal(
			document.querySelector("[data-probe-row='Reduce motion']")?.textContent,
			"Reduce motionFewer moving partsOff",
		);
		assert.equal(document.querySelector("[data-preference-choice='pi.chrome.theme']")?.textContent, "ThemeSystem");
	});

	// Astra, ERNDL-1271 round 1: a second click while the first is on its way.
	it("sends one sign-out for two clicks at the navigation's foot, and shows its failure", async () => {
		await opened(at());
		await signsOutOnce(await present("[data-me-sign-out]"));
	});

	it("sends one sign-out for two clicks in this browser's sheet, neutral there too, and shows its failure", async () => {
		await opened(at("sign-ins"));
		await page!.user.click(await present("[data-this-browser]"));
		const signOut = await present("[data-sign-in-out]");
		assert.equal(signOut.dataset.tone, "plain", "not in the danger colour");
		await signsOutOnce(signOut);
	});

	it("closes in place for a page that came with it, the page under it kept", async () => {
		const page = await opened(at("profile"));
		const before = page.log.moves.length;
		await page.user.click(await present("[data-me-close]"));
		await waitFor(() => assert.ok(document.querySelector("[data-me]") === null, "closed"));
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: "/" }]);
	});
});

describe("the person's own modal route on a phone", () => {
	it("lists the head and its groups as rows; a row chooses one in place, Back to the rows in place", async () => {
		const page = await opened(at(), PHONE);
		await present("[data-me-sections] [data-me-section='sign-ins']");
		assert.equal(shown(), "", "the rows");
		assert.equal((await present("[data-me] h2")).textContent, "Anna", "the person, the sheet's title");
		assert.deepEqual(texts("[data-me] [data-me-shown] h3"), ["You", "Your preferences", "Sign-ins and security"]);
		const before = page.log.moves.length;
		await page.user.click(await present("[data-me-section='sign-ins']"));
		await waitFor(() => assert.equal(shown(), "sign-ins"));
		await present("[data-sign-ins] [data-this-browser]");
		await page.user.click(await present("[data-me-back]"));
		await waitFor(() => assert.equal(shown(), ""));
		assert.deepEqual(page.log.moves.slice(before), [
			{ kind: "replace", to: at("sign-ins") },
			{ kind: "replace", to: at() },
		]);
	});

	// Review round 2 (B): the bar as a sheet's: Back first, the title, the close button last on every page.
	it("bars a section's page with Back, its title, then the close button; the rows' page with the close button", async () => {
		await opened(at("sign-ins"), PHONE);
		const bar = (await present("[data-me-back]")).parentElement!;
		assert.deepEqual(
			[...bar.children].map((child) =>
				child.hasAttribute("data-me-back")
					? "back"
					: child.hasAttribute("data-me-close")
						? "close"
						: child.textContent,
			),
			["back", "Sign-ins", "close"],
		);
		await page!.user.click(document.querySelector<HTMLElement>("[data-me-back]")!);
		await waitFor(() => assert.equal(shown(), ""));
		assert.deepEqual(
			[...bar.children].map((child) => (child.hasAttribute("data-me-close") ? "close" : "other")),
			["close"],
		);
	});

	it("offers Sign out below the sections' rows: one sign-out for two clicks, its failure said", async () => {
		await opened(at(), PHONE);
		await signsOutOnce(await present("[data-me-sign-out]"));
	});
});
