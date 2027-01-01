// The person's own modal route (`me-modal-route.tsx`, `me-profile.tsx`, `me-preferences.tsx`, `me-sign-ins.tsx`,
// `?modal=pi.chrome.me[/<section>]`) in a page of its own, over the chrome's frame, their sign-ins (`MySignIns`)
// the server's and this page's own sign-in named by its token in this tab's storage, a preference and a section of the case's own
// beside the chrome's. On a desktop: the person heads it on one line, the dialog's title (their initial and their name,
// their role the profile's alone); its sections in groups under their headings (You: Profile; Your preferences:
// Preferences, then each plugin's section; Sign-ins and security: Open Pi as an app, as the
// test's browser is a computer's, Sign in another device, Sign-ins), the start showing the profile, the chosen
// section's link taking the focus as it opens; a section's plain link chooses it in place (a replace, no step); a piece
// no section has (an old preference's) goes back to the start in place, a plugin's section no plugin adds is "Not
// available"; a plugin's section gets its own segments and changes them in place. The profile as the kit's rows (name,
// role: Owner or Person, groups, "None" for none), the name's field named as its row, then a plugin's row
// (`profileRow`), none for a plugin with nothing to say; the name in a field of its row, saved as it is left: a changed
// name sent once, an unchanged or empty one not (the field showing the name again), a refusal said under it with what
// was typed kept; Escape in it taking back the edit alone, the next closing the modal route. The preferences as every
// preference's row under its group's heading (the chrome's and the case's sharing Appearance, one of no group last),
// each drawn by its component from its title and line; a pick from a choice's list saved. The sign-ins: this browser's
// first under its heading wherever the server's order puts it, then the others in that order, each row its name and its
// facts (when last used, when and how it signed in), no sheet; each row's one control its Sign out, named for its
// sign-in, asking in place (Cancel focused): Cancel signs out nothing, the act revokes that sign-in once, its row goes,
// the focus moves to the next row's Sign out (the section's heading after the last one, a line then saying none is
// left) and the page says it was signed out; a refusal stays in the question, the row kept. Sign out neutral at the
// navigation's foot and asked in this browser's row, one request for two clicks while its answer is on its way, its
// failure in the chrome's words; the close button closes it in place for a page that came with it. On a phone: the
// head, the groups as rows, Sign out below them (the same), a row chooses its section in place, its bar Back, the
// section's title, then the close button, Back to the rows in place; a sign-in signed out in place as on a desktop.
// Where the page's host keeps its sign-in: no Sign out at the navigation's foot, below the phone's rows or in this
// browser's row, the other rows' kept. Sign in another device, above Sign-ins: the sign-in plugin's panel (its page
// facet's), which asks for a link at the page's origin as the section opens, once, and shows it; the Sign-ins page has
// none. In a browser (`me-modal-route.test.ts`): opened from the account at both widths and both colour schemes, Back
// and Forward, the sign-ins listed and signed out, Escape, the focus after a reload, the sizes.
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	PAGE_SIGN_IN_STORAGE,
	Person,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	SIGN_OUT_PATH,
	type SignInId,
	Translations,
	until,
} from "@earendil-works/pi-roam/v1";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type OnPiece, SettingsIcon, ValueRow } from "@earendil-works/pi-roam/v1/web";
import {
	type PreferenceControlProps,
	type PreferenceSectionProps,
	preferenceSection,
	preferenceView,
	profileRow,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { waitFor } from "@testing-library/dom";
import { BY, present, worldPage } from "../../../test/world-page.tsx";
import { CHROME, HOST_KEEPS, here, meOver, Root } from "./chrome-world.tsx";
import { ownSignIn, signedIn } from "./me-modal-route.component.node.ts";

/** What the chrome says when signing out failed. */
const SIGN_OUT_FAILED = "Signing out didn't work. Check the connection and try again.";

/** The case's own preferences: one in the chrome's Appearance group with a line, one in no group; and a section. */
const probe = plugin("x-me-probe");
const words = probe.messages({
	en: {
		motion: "Reduce motion",
		appearance: "Appearance",
		motionHint: "Fewer moving parts",
		sound: "Sound",
		section: "Probe",
	},
});

const MOTION = probe.preference("motion", { version: 1, schema: bool(), default: false });
const SOUND = probe.preference("sound", { version: 1, schema: bool(), default: false });

/** A preference's row as its plugin draws it: its title and line, a value at its end. */
function ProbeControl({ label, description }: PreferenceControlProps) {
	return <ValueRow data={{ "data-probe-control": label }} description={description} label={label} value="Off" />;
}

/** The case's section: its own segments shown, a button changing them (in place, as the modal route's every change). */
function ProbeSection({ piece, onPiece }: PreferenceSectionProps) {
	return (
		<button data-probe-section={piece.join("/")} onClick={() => deeper(onPiece)} type="button">
			Deeper
		</button>
	);
}

/** A plugin's row of the profile: a linked account's, its end a link. */
function ProbeAccountRow() {
	return (
		<ValueRow
			data={{ "data-probe-account": "" }}
			label="Probe account"
			value={<a href="https://account.test/">Settings</a>}
		/>
	);
}

/** A plugin's row of the profile with nothing to say of the person: no row. */
function ProbeNothingRow() {
	return null;
}

/** Asks for the section's piece `deeper`, as a step. */
function deeper(onPiece: OnPiece): void {
	onPiece(["deeper"], "push");
}

const preferences: PluginFacet<PiRoamPrincipal> = {
	name: "x-me-probe",
	facet: defineFacet((_host, self) => {
		self.contribute(Translations, words.translations);
		preferenceView(self, {
			preference: MOTION,
			title: words.message("motion"),
			group: words.message("appearance"),
			description: words.message("motionHint"),
			component: ProbeControl,
		});
		preferenceView(self, {
			preference: SOUND,
			title: words.message("sound"),
			component: ProbeControl,
		});
		profileRow(self, { slot: "profile", part: "x-me-probe.account", component: ProbeAccountRow });
		profileRow(self, { slot: "profile", part: "x-me-probe.nothing", component: ProbeNothingRow });
		preferenceSection(self, {
			name: "probe",
			title: words.message("section"),
			icon: SettingsIcon,
			component: ProbeSection,
		});
	}),
};

/** The modal route's address over home, at `section` (none: its start). */
const at = (section?: string) => meOver("/", section);

/** Another browser of Anna's, signed in by an invite link. */
const SAFARI = { label: "Safari · iPhone", provider: "invite" };

/** A browser that named neither itself nor its system. */
const UNNAMED = { label: "", provider: "test" };

/** The texts of what `selector` finds, in order. */
const texts = (selector: string) => [...document.querySelectorAll(selector)].map((element) => element.textContent);

/** The name's field, once there. */
const nameField = () => present("[data-me-name] input") as Promise<HTMLInputElement>;

/**
 * Tab from the name moves the focus on: to the case's profile row's link (else, as the modal's last field, through a
 * focus guard to Profile). Wait for that move: otherwise it can take the focus back just as the next edit starts,
 * sending another rename on blur.
 */
async function leaveName(page: ComponentPage): Promise<void> {
	await page.user.tab();
	await waitFor(() => assert.ok(document.activeElement?.closest("[data-me-name]") === null, "the name left"));
}

/** The section the modal route shows (`data-me-shown`), once one is. */
const shown = () => document.querySelector<HTMLElement>("[data-me-shown]")?.dataset.meShown;

/** The sign-ins the page revoked, in order. */
const revokes = (page: ComponentPage) =>
	page.calls.log.flatMap(({ method, args }) =>
		method === "revoke" ? args.map((ended) => (ended as { readonly signIn: SignInId }).signIn) : [],
	);

/** The groups of sign-ins shown: each one's key, its heading and its rows' sign-ins. */
const signInGroups = () =>
	[...document.querySelectorAll<HTMLElement>("[data-sign-in-group]")].map((group) => [
		group.dataset.signInGroup,
		group.querySelector("h3")?.textContent,
		[...group.querySelectorAll<HTMLElement>("[data-sign-in]")].map((row) => row.dataset.signIn),
	]);

/** Sign-in `signIn`'s row. */
const rowOf = (signIn: SignInId) => `[data-sign-in="${signIn}"]`;

/** The facts sign-in `signIn`'s row shows under its name, in order. */
const factsOf = (signIn: string) =>
	[...document.querySelectorAll(`[data-sign-in="${signIn}"] [data-sign-in-facts] > * > *`)].map(
		(fact) => fact.textContent,
	);

/** Sign-in `signIn`'s Sign out, once there. */
const signOutOf = (signIn: string) => present(`[data-sign-in-out="${signIn}"]`);

/** Opens sign-in `signIn`'s question from its Sign out; answers the question once it shows. */
async function asks(page: ComponentPage, signIn: string): Promise<HTMLElement> {
	await page.user.click(await signOutOf(signIn));
	return present(`[data-sign-in-ask="${signIn}"]`);
}

/** Whether the focus is on sign-in `signIn`'s Sign out. */
const focusedOn = (signIn: string) => document.activeElement?.getAttribute("data-sign-in-out") === signIn;

/** What the page last announced politely (Elanor's live region), once it says something. */
const announced = () => document.querySelector('[data-elanor-announcer="polite"]')?.textContent ?? "";

/** The renames the page sent, each its name. */
const renames = (page: ComponentPage) =>
	page.calls.log.flatMap(({ method, args }) =>
		method === "renamePerson" ? args.map((renamed) => (renamed as { readonly name: string }).name) : [],
	);

/**
 * Anna's page at `address`, an owner or a member, in the group Kids, this tab's sign-in her own (`own`), her other
 * sign-ins `others` (their ids in that order, the last the latest used) beside it, at `viewport`, the chrome's frame
 * drawn; `host` a host's facet beside it (none: a browser tab).
 */
async function opened(
	address: string,
	{
		viewport = DESKTOP,
		owner = false,
		others = [],
		host,
	}: {
		readonly viewport?: Viewport;
		readonly owner?: boolean;
		readonly others?: readonly { readonly label: string; readonly provider: string }[];
		readonly host?: PluginFacet<PiRoamPrincipal>;
	} = {},
) {
	const made = await worldPage(
		{
			as: "viewer",
			builtIns: [...CHROME, "sign-in"],
			facets: host === undefined ? [preferences] : [preferences, host],
			viewport,
		},
		async ({ person, things }) => {
			if (owner) await things.setOwner({ person, owner: true });
			// In it twice, by hand and by a source of its own: one group all the same.
			const kids = await things.makeGroup({ name: "Kids", managedBy: { kind: "people" } });
			for (const source of [{ kind: "manual" }, BY] as const)
				await things.addToGroup({ group: kids, person, source });
			const own = await ownSignIn(person);
			return { address, kids, own, others: await signedIn(person, others) };
		},
	);
	sessionStorage.setItem(PAGE_SIGN_IN_STORAGE, `${made.own}.secret`);
	made.page.render(<Root />);
	await present("[data-me]");
	// All its sections and rows: a later one would move what a case presses.
	await made.page.loaded();
	return made;
}

/**
 * Clicks `signOut` twice while the sign-out is on its way: one request, Sign out disabled (or pending) meanwhile, then
 * its failure (a 500) said in the chrome's words.
 */
async function signsOutOnce(page: ComponentPage, signOut: HTMLElement): Promise<void> {
	let sent = 0;
	let answer: (response: Response) => void = () => {};
	const realFetch = globalThis.fetch;
	try {
		globalThis.fetch = async (input) => {
			assert.equal(String(input), SIGN_OUT_PATH, "only the sign-out is sent");
			sent++;
			return new Promise<Response>((resolve) => {
				answer = resolve;
			});
		};
		await page.user.click(signOut);
		await waitFor(() =>
			assert.ok(
				sent === 1 && (signOut.hasAttribute("disabled") || signOut.getAttribute("aria-busy") === "true"),
				"sent once, disabled",
			),
		);
		signOut.click();
		answer(new Response(null, { status: 500 }));
		await waitFor(() => assert.equal(document.querySelector("[data-error-line]")?.textContent, SIGN_OUT_FAILED));
		assert.equal(sent, 1, "one sign-out for two clicks");
	} finally {
		globalThis.fetch = realFetch;
	}
}

describe("the person's own modal route on a desktop", () => {
	it("is headed by the person on one line, its title: their initial and their name, nothing more", async () => {
		await opened(at(), { owner: true });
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
				["profile", "preferences", "probe", "pi-this-device", "another-device", "sign-ins"],
			),
		);
		assert.deepEqual(
			[...document.querySelectorAll("[data-me] nav > div")].map((group) => [
				group.firstElementChild?.textContent,
				[...group.querySelectorAll("[data-me-section]")].map((link) => link.textContent),
			]),
			[
				["You", ["Profile"]],
				["Your preferences", ["Preferences", "Probe"]],
				["Sign-ins and security", ["Open Pi as an app", "Sign in another device", "Sign-ins"]],
			],
		);
		await waitFor(() => assert.equal(shown(), "profile"));
		const profile = document.querySelector("[data-me-section='profile']");
		assert.equal(profile?.getAttribute("aria-current"), "page");
		await waitFor(() =>
			assert.ok(profile !== null && document.activeElement === profile, "the chosen section's link focused"),
		);
	});

	it("focuses the chosen section's link as it opens on a section", async () => {
		await opened(at("sign-ins"));
		const link = await present("[data-me-section='sign-ins']");
		await waitFor(() => assert.ok(document.activeElement === link, "the chosen section's link focused"));
	});

	it("chooses a section by its plain link in place: a replace, no step", async () => {
		const { page } = await opened(at("profile"));
		const link = await present("[data-me-section='sign-ins']");
		assert.equal(link.getAttribute("href"), at("sign-ins"), "a real link");
		assert.ok(!link.hasAttribute("data-in-place"), "nothing marked on it");
		const before = page.moves.length;
		await page.user.click(link);
		await waitFor(() => assert.equal(shown(), "sign-ins"));
		assert.deepEqual(page.moves.slice(before), [{ kind: "replace", to: at("sign-ins") }]);
		await present("[data-sign-ins] [data-this-browser]");
	});

	it("goes back to its start in place for a piece no section has (a preference's of old)", async () => {
		const { page } = await opened(at("pi.chrome.theme"));
		await waitFor(() => assert.equal(here(), at()));
		assert.deepEqual(page.moves, [{ kind: "replace", to: at() }]);
		await waitFor(() => assert.equal(shown(), "profile"));
	});

	it("says Not available for a plugin's section no plugin adds, the address kept", async () => {
		await opened(at("gone"));
		await waitFor(() => assert.equal(shown(), "unknown"));
		assert.ok(document.querySelector('[data-me-shown="unknown"]')?.textContent !== "", "Not available said");
		assert.equal(here(), at("gone"));
	});

	it("draws a plugin's section at its own segments, and changes them in place", async () => {
		const { page } = await opened(at("probe/first"));
		const section = await present('[data-me-shown="probe"] [data-probe-section="first"]');
		assert.equal(document.querySelector("[data-me] h3")?.textContent, "Probe", "its title over it");
		const before = page.moves.length;
		await page.user.click(section);
		await waitFor(() => assert.equal(here(), at("probe/deeper")));
		assert.deepEqual(page.moves.slice(before), [{ kind: "replace", to: at("probe/deeper") }], "in place");
		await present('[data-probe-section="deeper"]');
	});

	it("shows the profile as rows under its heading: name, role, groups, the name's field named as its row", async () => {
		await opened(at("profile"), { owner: true });
		await waitFor(() => assert.equal(document.querySelector("[data-me-groups]")?.textContent, "GroupsKids"));
		assert.equal(document.querySelector("[data-me-shown] h3, [data-me] h3")?.textContent, "Profile");
		assert.equal(document.querySelector("[data-me-role]")?.textContent, "RoleOwner", "an owner's role");
		const field = await nameField();
		assert.equal(field.value, "Anna");
		assert.equal(field.getAttribute("aria-label"), "Name", "the field named as its row");
		assert.equal(field.closest("[data-me-name]")?.textContent, "Name", "in its row, after the row's label");
	});

	it("draws a plugin's row after the groups, and none for a plugin with nothing to say", async () => {
		await opened(at("profile"), { owner: true });
		const row = await present("[data-probe-account]");
		assert.equal(row.textContent, "Probe accountSettings");
		// Each row is its list item's first child.
		const rows = [...row.closest("ul")!.children].map((item) => item.firstElementChild);
		assert.equal(
			rows.indexOf(row),
			rows.indexOf(document.querySelector("[data-me-groups]")!) + 1,
			"after the groups",
		);
		assert.equal(rows.at(-1), row, "the last: the plugin with nothing to say drew none");
	});

	it("says None for no group, and Person for a member's role", async () => {
		const { page, kids } = await opened(at("profile"));
		await waitFor(() => assert.equal(document.querySelector("[data-me-groups]")?.textContent, "GroupsKids"));
		for (const source of [{ kind: "manual" }, BY] as const)
			await page.things.removeFromGroup({ group: kids, person: page.person, source });
		await waitFor(() => assert.equal(document.querySelector("[data-me-groups]")?.textContent, "GroupsNone"));
		assert.equal(document.querySelector("[data-me-role]")?.textContent, "RolePerson", "a member's role");
	});
});

describe("the person's name in their own modal route", () => {
	it("saves a changed name as its field is left, once, and shows the name saved", async () => {
		const { page } = await opened(at("profile"));
		const field = await nameField();
		await page.user.clear(field);
		await page.user.type(field, "  Anna Maria ");
		assert.deepEqual(renames(page), [], "nothing sent while typing");
		await leaveName(page);
		await waitFor(() => assert.deepEqual(renames(page), ["Anna Maria"], "sent as it was left, trimmed"));
		await waitFor(() => assert.equal(field.value, "Anna Maria", "the name saved"));
		assert.equal((await page.things.person(page.person))?.name, "Anna Maria", "the server has it");
		await page.user.click(field);
		await leaveName(page);
		assert.deepEqual(renames(page), ["Anna Maria"], "left again unchanged: nothing more");
	});

	it("saves nothing for a name unchanged or empty, the field showing the name again", async () => {
		const { page } = await opened(at("profile"));
		const field = await nameField();
		await page.user.clear(field);
		await page.user.type(field, "Anna");
		await leaveName(page);
		await page.user.clear(field);
		await leaveName(page);
		await waitFor(() => assert.equal(field.value, "Anna", "the name again"));
		assert.deepEqual(renames(page), [], "nothing sent");
	});

	it("says a refusal under the field and keeps what was typed; typing again takes the refusal away", async () => {
		const { page } = await opened(at("profile"));
		page.calls.refuse(Person, "renamePerson", new Error("That name is taken."));
		const field = await nameField();
		await page.user.clear(field);
		await page.user.type(field, "Bo");
		await leaveName(page);
		// The refusal under the name's row, in its list.
		const row = field.closest("ul")!;
		await waitFor(() =>
			assert.equal(row.querySelector("[data-error-line]")?.textContent, "That didn't work: That name is taken."),
		);
		assert.equal(field.value, "Bo", "what was typed kept");
		assert.equal(field.getAttribute("aria-invalid"), "true");
		await page.user.click(field);
		await leaveName(page);
		assert.deepEqual(renames(page), ["Bo"], "the refused name not sent again as it stands");
		await page.user.type(field, "b");
		await waitFor(() => assert.ok(row.querySelector("[data-error-line]") === null, "the refusal gone"));
		assert.equal(field.getAttribute("aria-invalid"), "false");
	});

	it("holds the field and its name while the name is on its way; Escape then closes nothing", async () => {
		const { page } = await opened(at("profile"));
		const rename = page.calls.hold(Person, "renamePerson");
		const field = await nameField();
		await page.user.clear(field);
		await page.user.type(field, "Bo");
		await page.user.keyboard("{Enter}");
		await rename.made;
		await waitFor(() => assert.equal(field.readOnly, true, "read only while it is on its way"));
		await page.user.keyboard("{Escape}");
		assert.equal(field.value, "Bo", "the name on its way kept");
		assert.ok(document.querySelector("[data-me]") !== null, "the modal route stays");
		rename.refuse(new Error("That name is taken."));
		await waitFor(() => assert.equal(field.readOnly, false, "editable once it answered"));
		await waitFor(() =>
			assert.equal(
				field.closest("ul")!.querySelector("[data-error-line]")?.textContent,
				"That didn't work: That name is taken.",
			),
		);
		assert.equal(field.value, "Bo", "the refused name shown, under its refusal");
		assert.deepEqual(renames(page), ["Bo"]);
	});

	it("takes back an edit on Escape and stops there; the next Escape closes the modal route", async () => {
		const { page } = await opened(at("profile"));
		const field = await nameField();
		await page.user.clear(field);
		await page.user.type(field, "Bo");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(field.value, "Anna", "the edit taken back"));
		assert.ok(document.querySelector("[data-me]") !== null, "the modal route stays");
		assert.ok(document.activeElement === field, "the field keeps the focus");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-me]") === null, "then the modal route closes"));
		assert.deepEqual(renames(page), [], "nothing sent");
	});
});

describe("the preferences in the person's own modal route", () => {
	it("lists every preference's row under its group's heading, a group shared by its text, one of none last", async () => {
		await opened(at("preferences"));
		await present('[data-probe-control="Sound"]');
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-preference-group]")].map((group) => [
				group.dataset.preferenceGroup,
				[...group.querySelectorAll<HTMLElement>("li > :first-child")].map(
					(row) => row.dataset.preferenceChoice ?? row.dataset.probeControl,
				),
			]),
			[
				["Appearance", ["pi.chrome.theme", "Reduce motion"]],
				["Language and region", ["pi.chrome.language"]],
				["", ["Sound"]],
			],
		);
		assert.deepEqual(texts("[data-preference-group] h3"), ["Appearance", "Language and region"]);
	});

	it("draws each row from its title and its line where it has one", async () => {
		await opened(at("preferences"));
		const motion = await present('[data-probe-control="Reduce motion"]');
		assert.equal(motion.textContent, "Reduce motionFewer moving partsOff");
		const theme = await present('[data-preference-choice="pi.chrome.theme"]');
		assert.equal(theme.textContent, "ThemeSystem", "the chrome's choice: its title, the chosen value");
	});

	it("saves a choice picked from its list, the chosen one checked for a screen reader", async () => {
		const { page } = await opened(at("preferences"));
		const theme = await present('[data-preference-choice="pi.chrome.theme"]');
		await page.user.click(theme);
		const chosen = await present('[data-pick-option="system"]');
		assert.equal(chosen.getAttribute("role"), "menuitemradio");
		assert.equal(chosen.getAttribute("aria-checked"), "true", "the chosen one");
		assert.equal(document.querySelector('[data-pick-option="dark"]')?.getAttribute("aria-checked"), "false");
		await page.user.click(await present('[data-pick-option="dark"]'));
		await waitFor(() =>
			assert.deepEqual(
				page.calls.log.flatMap(({ method, args }) =>
					method === "set" ? args.map((set) => (set as { readonly value: unknown }).value) : [],
				),
				["dark"],
			),
		);
		await waitFor(() => assert.equal(theme.textContent, "ThemeDark", "the pick shown"));
	});
});

describe("the person's own modal route's sign-ins, Sign out and close on a desktop", () => {
	// Astra, ERNDL-1271 round 1: a second click while the first is on its way.
	it("sends one sign-out for two clicks at the navigation's foot, and shows its failure", async () => {
		const { page } = await opened(at());
		await signsOutOnce(page, await present("[data-me-sign-out]"));
	});

	it("asks before signing this browser out, in its row, and sends one sign-out for two clicks, its failure in it", async () => {
		const { page, own } = await opened(at("sign-ins"));
		const signOut = await signOutOf(own);
		assert.equal(signOut.getAttribute("aria-label"), "Sign out of this browser");
		const question = await asks(page, own);
		assert.equal(question.querySelector("h2")?.textContent, "Sign out of this browser?");
		assert.equal(question.querySelector("p")?.textContent, "This browser has to sign in again.");
		await signsOutOnce(page, question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		assert.ok(question.querySelector("[data-error-line]") !== null, "its failure said in the question");
	});

	it("closes in place for a page that came with it, the page under it kept", async () => {
		const { page } = await opened(at("profile"));
		const before = page.moves.length;
		await page.user.click(await present("[data-me-close]"));
		await waitFor(() => assert.ok(document.querySelector("[data-me]") === null, "closed"));
		assert.deepEqual(page.moves.slice(before), [{ kind: "replace", to: "/" }]);
	});
});

describe("the person's own sign-ins in their modal route", () => {
	it("signs in another device in a section of its own: without a host name, a link at the page's origin on a press", async () => {
		const { page } = await opened(at("another-device"));
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in another browser on this device" }));
		await waitFor(() =>
			assert.match(
				document.querySelector<HTMLInputElement>("[data-another-device] [data-device-link-url]")?.value ?? "",
				new RegExp(`^${window.location.origin}/_pi-roam/sign-in/link/#\\S+$`),
			),
		);
		assert.equal(page.calls.log.filter(({ method }) => method === "linkDevice").length, 1, "one link");
		await page.screen.findByRole("button", { name: "Make a new link" });
	});

	it("offers no device link on the Sign-ins page: it has its own section", async () => {
		await opened(at("sign-ins"));
		await present("[data-sign-ins] [data-this-browser]");
		assert.ok(document.querySelector("[data-sign-ins] [data-device-link]") === null, "none");
	});

	it("lists this browser first under its heading, then the others in the server's order, each one's facts in its row", async () => {
		const {
			page,
			own,
			others: [unnamed, safari],
		} = await opened(at("sign-ins"), { others: [UNNAMED, SAFARI] });
		await present(rowOf(unnamed!));
		// The server lists the latest used first: this browser, signed in before the others, is its last.
		const mine = await page.host.get(MySignIns, {}, context);
		const { rows } = await until(mine.list, ({ rows }) => rows.length === 3, context);
		assert.deepEqual(
			rows.map(({ signIn }) => signIn),
			[safari, unnamed, own],
		);
		assert.deepEqual(signInGroups(), [
			["here", "This browser", [own]],
			["others", "Other sign-ins", [safari!, unnamed!]],
		]);
		assert.deepEqual(texts("[data-sign-in] [data-sign-in-name]"), ["component test", "Safari · iPhone", "A browser"]);
		const [here] = factsOf(own);
		assert.match(here ?? "", /^Signed in \S/, "this browser: how it signed in alone");
		assert.ok(!here?.includes(" with "), "its provider gone: no title");
		assert.equal(factsOf(own).length, 1);
		const [used, signedIn] = factsOf(safari!);
		assert.match(used ?? "", /^Last used \S/);
		assert.match(signedIn ?? "", /^Signed in \S.* with Invite link$/);
		assert.equal(factsOf(unnamed!).length, 2);
	});

	it("opens no sheet from a row: its one control is Sign out, named for its sign-in", async () => {
		const {
			page,
			others: [safari],
		} = await opened(at("sign-ins"), { others: [SAFARI] });
		const row = await present(rowOf(safari!));
		assert.deepEqual(
			[...row.querySelectorAll("button, a, [tabindex]")].map((control) => control.getAttribute("aria-label")),
			["Sign out Safari · iPhone"],
		);
		await page.user.click(row.querySelector<HTMLElement>("[data-sign-in-name]")!);
		assert.ok(document.querySelector("[data-things-row-sheet], [data-sign-in-ask]") === null, "nothing opens");
	});

	it("asks in place with Cancel focused; Cancel signs out nothing, the focus back on Sign out", async () => {
		const {
			page,
			others: [unnamed, safari],
		} = await opened(at("sign-ins"), { others: [UNNAMED, SAFARI] });
		const question = await asks(page, safari!);
		assert.equal(question.querySelector("h2")?.textContent, "Sign out Safari · iPhone?");
		assert.match(question.querySelector("p")?.textContent ?? "", /^Last used \S.*\. It has to sign in again\.$/);
		assert.equal(question.querySelector("[data-things-confirm-go]")?.textContent, "Sign out");
		await waitFor(() =>
			assert.ok(document.activeElement?.hasAttribute("data-things-confirm-cancel") === true, "Cancel focused"),
		);
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-cancel]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-sign-in-ask]") === null, "closed"));
		await waitFor(() => assert.ok(focusedOn(safari!), "the focus back on its Sign out"));
		assert.deepEqual(revokes(page), []);
		assert.deepEqual(signInGroups()[1]?.[2], [safari!, unnamed!], "every row kept");
	});

	it("signs another out once: its row goes, the focus on the next row's Sign out, the page saying so", async () => {
		const {
			page,
			others: [unnamed, safari],
		} = await opened(at("sign-ins"), { others: [UNNAMED, SAFARI] });
		const question = await asks(page, safari!);
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(document.querySelector(rowOf(safari!)) === null, "its row gone"));
		assert.deepEqual(revokes(page), [safari], "revoked once, by its id");
		await waitFor(() => assert.ok(focusedOn(unnamed!), "the next row's Sign out focused"));
		await waitFor(() => assert.equal(announced(), "Signed out Safari · iPhone"));
		assert.ok(document.querySelector("[data-sign-in-ask]") === null, "the question gone with it");
	});

	it("puts the focus on the section's heading once the last row is signed out, and says none is left", async () => {
		const {
			page,
			others: [safari],
		} = await opened(at("sign-ins"), { others: [SAFARI] });
		const question = await asks(page, safari!);
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(document.querySelector(rowOf(safari!)) === null, "its row gone"));
		await waitFor(() =>
			assert.ok(
				document.activeElement?.tagName === "H3" && document.activeElement.textContent === "Sign-ins",
				"the section's heading focused",
			),
		);
		assert.equal(
			document.querySelector('[data-sign-in-group="others"]')?.textContent,
			"Other sign-insNo other browser or device is signed in as you.",
		);
		await waitFor(() => assert.equal(announced(), "Signed out Safari · iPhone"));
	});

	it("keeps the row and says a refusal in the question, which stays open", async () => {
		const {
			page,
			others: [safari],
		} = await opened(at("sign-ins"), { others: [SAFARI] });
		page.calls.refuse(MySignIns, "revoke", new Error("The server is busy."));
		const question = await asks(page, safari!);
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() =>
			assert.equal(question.querySelector("[data-error-line]")?.textContent, "The server is busy."),
		);
		assert.deepEqual(revokes(page), [safari]);
		assert.ok(question.isConnected, "the question open");
		assert.ok(document.querySelector(rowOf(safari!)) !== null, "the row kept");
	});

	it("signs another out in place on a phone too", async () => {
		const {
			page,
			others: [unnamed],
		} = await opened(at("sign-ins"), { viewport: PHONE, others: [UNNAMED, SAFARI] });
		const question = await asks(page, unnamed!);
		assert.equal(question.querySelector("h2")?.textContent, "Sign out A browser?");
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(document.querySelector(rowOf(unnamed!)) === null, "its row gone"));
		assert.deepEqual(revokes(page), [unnamed!]);
		await waitFor(() =>
			assert.ok(
				document.activeElement?.tagName === "H2" && document.activeElement.textContent === "Sign-ins",
				"the section's heading focused",
			),
		);
	});
});

describe("the person's own modal route on a phone", () => {
	it("lists the head and its groups as rows; a row chooses one in place, Back to the rows in place", async () => {
		const { page } = await opened(at(), { viewport: PHONE });
		await present("[data-me-sections] [data-me-section='sign-ins']");
		assert.equal(shown(), "", "the rows");
		assert.equal((await present("[data-me] h2")).textContent, "Anna", "the person, the sheet's title");
		assert.deepEqual(texts("[data-me] [data-me-shown] h3"), ["You", "Your preferences", "Sign-ins and security"]);
		const before = page.moves.length;
		await page.user.click(await present("[data-me-section='sign-ins']"));
		await waitFor(() => assert.equal(shown(), "sign-ins"));
		await present("[data-sign-ins] [data-this-browser]");
		await page.user.click(await present("[data-me-back]"));
		await waitFor(() => assert.equal(shown(), ""));
		assert.deepEqual(page.moves.slice(before), [
			{ kind: "replace", to: at("sign-ins") },
			{ kind: "replace", to: at() },
		]);
	});

	it("uses one Back control to return to the account list and then dismiss it", async () => {
		const { page } = await opened(at("sign-ins"), { viewport: PHONE });
		const back = await present("[data-me-back]");
		const bar = back.parentElement!;
		assert.equal(bar.children.length, 2);
		assert.equal(bar.lastElementChild?.textContent, "Sign-ins");
		assert.ok(bar.querySelector("[data-me-close]") === null);
		await page.user.click(back);
		await waitFor(() => assert.equal(shown(), ""));
		const close = await present("[data-me-close]");
		assert.equal(bar.children.length, 1);
		assert.ok(bar.firstElementChild === close);
		await page.user.click(close);
		await waitFor(() => assert.ok(document.querySelector("[data-me]") === null));
	});

	it("offers Sign out below the sections' rows: one sign-out for two clicks, its failure said", async () => {
		const { page } = await opened(at(), { viewport: PHONE });
		await signsOutOnce(page, await present("[data-me-sign-out]"));
	});
});

describe("the person's own modal route where the page's host keeps its sign-in", () => {
	it("offers no Sign out at the navigation's foot on a desktop, and Pi as no other app", async () => {
		await opened(at(), { host: HOST_KEEPS });
		await present("[data-me-section='profile']");
		assert.ok(document.querySelector("[data-me-section='pi-this-device']") === null, "an app already");
		assert.ok(document.querySelector("[data-me-sign-out]") === null, "no Sign out");
	});

	it("offers no Sign out below the sections' rows on a phone", async () => {
		await opened(at(), { viewport: PHONE, host: HOST_KEEPS });
		await present("[data-me-section='sign-ins']");
		assert.ok(document.querySelector("[data-me-sign-out]") === null, "no Sign out");
	});

	it("offers no Sign out in this browser's row, the other rows' kept", async () => {
		const {
			own,
			others: [safari],
		} = await opened(at("sign-ins"), { host: HOST_KEEPS, others: [SAFARI] });
		await signOutOf(safari!);
		await present("[data-this-browser]");
		assert.ok(document.querySelector(`[data-sign-in-out="${own}"]`) === null, "none for this browser");
	});
});
