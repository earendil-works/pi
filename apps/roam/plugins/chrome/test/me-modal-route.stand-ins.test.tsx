// The person's own modal route (`me-modal-route.tsx`, `me-profile.tsx`, `me-preferences.tsx`, `me-sign-ins.tsx`,
// `?modal=pi.chrome.me[/<section>]`) on page stand-ins, over the chrome's frame, their sign-ins (`MySignIns`) the
// case's and this page's own sign-in its token in this tab's storage, a preference and a section of the case's own
// beside the chrome's. On a desktop: the person heads it on one line, the dialog's title (their initial and their name,
// their role the profile's alone); its sections in groups under their headings (You: Profile; Your preferences:
// Preferences, then each plugin's section; Sign-ins and security: Sign-ins), the start showing the profile, the chosen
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

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	ordered,
	PAGE_SIGN_IN_STORAGE,
	type PiPersonRow,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	SIGN_OUT_PATH,
	type SignInId,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { MySignIn, MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInGroup,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { type OnPiece, SettingsIcon, ValueRow } from "@earendil-works/pi-roam/v1/web";
import {
	type PreferenceControlProps,
	type PreferenceSectionProps,
	preferenceSection,
	preferenceView,
	profileRow,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { waitFor } from "@testing-library/dom";
import { SIGN_OUT_FAILED } from "./chrome-page.ts";
import { HOST_KEEPS, Root } from "./chrome-stand-ins.tsx";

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

/** Anna's sign-ins, as the server orders them: the latest used first. This browser's alone unless a case sets more. */
const SIGN_IN_ROWS = standInRows(
	"my-sign-ins",
	ordered(MySignIn, { key: ["signIn"], order: ["lastUsedAt"], direction: "desc" }),
	[OWN],
);

/** Anna's sign-ins: `revoke` recorded and answered by the case (`revoking`). */
const SIGN_INS: StandIn = {
	serve: (host, calls) => {
		SIGN_IN_ROWS.serve(host);
		host.serve(MySignIns, (_params, _principal, self) => ({
			list: SIGN_IN_ROWS.list(self, "list").value,
			more: async () => null,
			revoke: (args, ctx) => calls.answer({ contract: "pi.sign-in.mine", params: {}, method: "revoke", args }, ctx),
			linkDevice: (args, ctx) =>
				calls.answer({ contract: "pi.sign-in.mine", params: {}, method: "linkDevice", args }, ctx),
		}));
	},
};

/** Kids, managed by the owners, with Anna in it (twice: by hand and by a link: one group all the same). */
const KIDS: StandInGroup = {
	info: { group: ids.group("kids"), name: "Kids", managedBy: { kind: "people" } },
	members: [{ person: anna, name: "Anna", source: { kind: "manual" }, removable: true }],
};

/** The case's own preferences: one in the chrome's Appearance group with a line, one in no group; and a section. */
const probe = plugin("x-me-probe");
const words = probe.messages({
	en: {
		motion: "Reduce motion",
		appearance: "Appearance",
		motionHint: "Fewer moving parts",
		sound: "Sound",
		section: "Probe",
		inviteLink: "Invite link",
	},
});

/** Another browser of Anna's, signed in by an invite link and used after this one. */
const SAFARI: MySignIn = {
	signIn: ids.signIn("s2"),
	provider: "invite",
	via: words.message("inviteLink"),
	label: "Safari · iPhone",
	kind: "browser",
	createdAt: ids.epochMs(500),
	lastUsedAt: ids.epochMs(3000),
};

/** A browser that named neither itself nor its system, used before this one. */
const UNNAMED: MySignIn = {
	signIn: ids.signIn("s3"),
	provider: "test",
	label: "",
	kind: "browser",
	createdAt: ids.epochMs(100),
	lastUsedAt: ids.epochMs(1000),
};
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
const at = (section?: string) => `/?modal=pi.chrome.me${section === undefined ? "" : `/${section}`}`;

let page: PageStandIns | undefined;

afterEach(async () => {
	renamed = () => undefined;
	revoking = revoked;
	SIGN_IN_ROWS.set([OWN]);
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

/** The name's field, once there. */
const nameField = () => present("[data-me-name] input") as Promise<HTMLInputElement>;

/**
 * Tab from the name moves the focus on: to the case's profile row's link (else, as the modal's last field, through a
 * focus guard to Profile). Wait for that move: otherwise it can take the focus back just as the next edit starts,
 * sending another rename on blur.
 */
async function leaveName(page: PageStandIns): Promise<void> {
	await page.user.tab();
	await waitFor(() => assert.ok(document.activeElement?.closest("[data-me-name]") === null, "the name left"));
}

/** The section the modal route shows (`data-me-shown`), once one is. */
const shown = () => document.querySelector<HTMLElement>("[data-me-shown]")?.dataset.meShown;

/** How the case answers a rename of Anna (`Person.renamePerson`): none (the default) refuses it. */
let renamed: (name: string) => unknown = () => undefined;

/** Revokes sign-in `signIn` as the server does: its row goes from the list, then the call answers. */
function revoked(signIn: SignInId): boolean {
	SIGN_IN_ROWS.set(SIGN_IN_ROWS.rows.filter((row) => row.signIn !== signIn));
	return true;
}

/** How the case answers a revoke of one of Anna's sign-ins (`MySignIns.revoke`): by default as the server does. */
let revoking: (signIn: SignInId) => boolean = revoked;

/** The sign-ins the page revoked, in order. */
const revokes = () =>
	page!.log.calls.flatMap(({ method, args }) =>
		// The log keeps a call's arguments as sent: `revoke`'s, which its schema checked.
		method === "revoke" ? [(args as { readonly signIn: SignInId }).signIn] : [],
	);

/** The groups of sign-ins shown: each one's key, its heading and its rows' sign-ins. */
const signInGroups = () =>
	[...document.querySelectorAll<HTMLElement>("[data-sign-in-group]")].map((group) => [
		group.dataset.signInGroup,
		group.querySelector("h3")?.textContent,
		[...group.querySelectorAll<HTMLElement>("[data-sign-in]")].map((row) => row.dataset.signIn),
	]);

/** The facts sign-in `signIn`'s row shows under its name, in order. */
const factsOf = (signIn: string) =>
	[...document.querySelectorAll(`[data-sign-in="${signIn}"] [data-sign-in-facts] > * > *`)].map(
		(fact) => fact.textContent,
	);

/** Sign-in `signIn`'s Sign out, once there. */
const signOutOf = (signIn: string) => present(`[data-sign-in-out="${signIn}"]`);

/** Opens sign-in `signIn`'s question from its Sign out; answers the question once it shows. */
async function asks(signIn: string): Promise<HTMLElement> {
	await page!.user.click(await signOutOf(signIn));
	return present(`[data-sign-in-ask="${signIn}"]`);
}

/** Whether the focus is on sign-in `signIn`'s Sign out. */
const focusedOn = (signIn: string) => document.activeElement?.getAttribute("data-sign-in-out") === signIn;

/** What the page last announced politely (Elanor's live region), once it says something. */
const announced = () => document.querySelector('[data-elanor-announcer="polite"]')?.textContent ?? "";

/** Anna as the Pi's people list her, named `name`. */
const annaRow = (name: string, owner: boolean): PiPersonRow => ({
	person: anna,
	name,
	owner,
	machineOwner: false,
	firstRole: null,
	roleCount: 0,
});

/** The renames the page sent, each its name. */
const renames = () =>
	page!.log.calls.flatMap(({ method, args }) =>
		method === "renamePerson" ? [(args as { readonly name: string }).name] : [],
	);

/**
 * Anna's page at `address`, an owner or a member, this tab's sign-in `s1`, at `viewport`, the chrome's frame drawn;
 * `host` a host's facet beside it (none: a browser tab).
 */
async function opened(
	address: string,
	viewport: Viewport = DESKTOP,
	owner = false,
	host?: PluginFacet<PiRoamPrincipal>,
): Promise<PageStandIns> {
	const row = annaRow("Anna", owner);
	page = await pageStandIns(
		{
			as: { person: anna, name: "Anna", owner },
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
			people: [row],
			groups: [KIDS],
			serve: [SIGN_INS],
			builtIns: ["chrome", "things", "layout", "preferences", "sign-in"],
			facets: host === undefined ? [preferences] : [preferences, host],
			address,
			viewport,
			// A rename's and a revoke's arguments as their schemas checked them.
			answers: (call) =>
				call.method === "renamePerson"
					? renamed((call.args as { readonly name: string }).name)
					: call.method === "revoke"
						? revoking((call.args as { readonly signIn: SignInId }).signIn)
						: call.method === "linkDevice"
							? {
									url: `${(call.args as { readonly origin: string }).origin}/_pi-roam/sign-in/link/#anna.secret`,
									expiresAt: Date.now() + 10 * 60_000,
								}
							: undefined,
		},
		context,
	);
	sessionStorage.setItem(PAGE_SIGN_IN_STORAGE, "s1.secret");
	page.render(<Root />);
	await present("[data-me]");
	return page;
}

/**
 * Clicks `signOut` twice while the sign-out is on its way: one request, Sign out disabled (or pending) meanwhile, then
 * its failure (a 500) said in the chrome's words.
 */
async function signsOutOnce(signOut: HTMLElement): Promise<void> {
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
		await page!.user.click(signOut);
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
				["profile", "preferences", "probe", "another-device", "sign-ins"],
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
				["Sign-ins and security", ["Sign in another device", "Sign-ins"]],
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

	it("says Not available for a plugin's section no plugin adds, the address kept", async () => {
		const page = await opened(at("gone"));
		await waitFor(() => assert.equal(shown(), "unknown"));
		assert.ok(document.querySelector('[data-me-shown="unknown"]')?.textContent !== "", "Not available said");
		assert.equal(page.history.url, at("gone"));
	});

	it("draws a plugin's section at its own segments, and changes them in place", async () => {
		const page = await opened(at("probe/first"));
		const section = await present('[data-me-shown="probe"] [data-probe-section="first"]');
		assert.equal(document.querySelector("[data-me] h3")?.textContent, "Probe", "its title over it");
		const before = page.log.moves.length;
		await page.user.click(section);
		await waitFor(() => assert.equal(page.history.url, at("probe/deeper")));
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: at("probe/deeper") }], "in place");
		await present('[data-probe-section="deeper"]');
	});

	it("shows the profile as rows under its heading: name, role, groups, the name's field named as its row", async () => {
		await opened(at("profile"), DESKTOP, true);
		await waitFor(() => assert.equal(document.querySelector("[data-me-groups]")?.textContent, "GroupsKids"));
		assert.equal(document.querySelector("[data-me-shown] h3, [data-me] h3")?.textContent, "Profile");
		assert.equal(document.querySelector("[data-me-role]")?.textContent, "RoleOwner", "an owner's role");
		const field = await nameField();
		assert.equal(field.value, "Anna");
		assert.equal(field.getAttribute("aria-label"), "Name", "the field named as its row");
		assert.equal(field.closest("[data-me-name]")?.textContent, "Name", "in its row, after the row's label");
	});

	it("draws a plugin's row after the groups, and none for a plugin with nothing to say", async () => {
		await opened(at("profile"), DESKTOP, true);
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
		const page = await opened(at("profile"));
		page.behavior.setGroups([]);
		await waitFor(() => assert.equal(document.querySelector("[data-me-groups]")?.textContent, "GroupsNone"));
		assert.equal(document.querySelector("[data-me-role]")?.textContent, "RolePerson", "a member's role");
	});
});

describe("the person's name in their own modal route", () => {
	it("saves a changed name as its field is left, once, and shows the name saved", async () => {
		const page = await opened(at("profile"));
		renamed = (name) => {
			page.behavior.setPiPeople([annaRow(name, false)]);
			return null;
		};
		const field = await nameField();
		await page.user.clear(field);
		await page.user.type(field, "  Anna Maria ");
		assert.deepEqual(renames(), [], "nothing sent while typing");
		await leaveName(page);
		await waitFor(() => assert.deepEqual(renames(), ["Anna Maria"], "sent as it was left, trimmed"));
		await waitFor(() => assert.equal(field.value, "Anna Maria", "the name saved"));
		await page.user.click(field);
		await leaveName(page);
		assert.deepEqual(renames(), ["Anna Maria"], "left again unchanged: nothing more");
	});

	it("saves nothing for a name unchanged or empty, the field showing the name again", async () => {
		const page = await opened(at("profile"));
		const field = await nameField();
		await page.user.clear(field);
		await page.user.type(field, "Anna");
		await leaveName(page);
		await page.user.clear(field);
		await leaveName(page);
		await waitFor(() => assert.equal(field.value, "Anna", "the name again"));
		assert.deepEqual(renames(), [], "nothing sent");
	});

	it("says a refusal under the field and keeps what was typed; typing again takes the refusal away", async () => {
		const page = await opened(at("profile"));
		renamed = () => {
			throw new Error("That name is taken.");
		};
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
		assert.deepEqual(renames(), ["Bo"], "the refused name not sent again as it stands");
		await page.user.type(field, "b");
		await waitFor(() => assert.ok(row.querySelector("[data-error-line]") === null, "the refusal gone"));
		assert.equal(field.getAttribute("aria-invalid"), "false");
	});

	it("holds the field and its name while the name is on its way; Escape then closes nothing", async () => {
		const page = await opened(at("profile"));
		const answer = Promise.withResolvers<never>();
		renamed = () => answer.promise;
		const field = await nameField();
		await page.user.clear(field);
		await page.user.type(field, "Bo{Enter}");
		await waitFor(() => assert.equal(field.readOnly, true, "read only while it is on its way"));
		await page.user.keyboard("{Escape}");
		assert.equal(field.value, "Bo", "the name on its way kept");
		assert.ok(document.querySelector("[data-me]") !== null, "the modal route stays");
		answer.reject(new Error("That name is taken."));
		await waitFor(() => assert.equal(field.readOnly, false, "editable once it answered"));
		await waitFor(() =>
			assert.equal(
				field.closest("ul")!.querySelector("[data-error-line]")?.textContent,
				"That didn't work: That name is taken.",
			),
		);
		assert.equal(field.value, "Bo", "the refused name shown, under its refusal");
		assert.deepEqual(renames(), ["Bo"]);
	});

	it("takes back an edit on Escape and stops there; the next Escape closes the modal route", async () => {
		const page = await opened(at("profile"));
		const field = await nameField();
		await page.user.clear(field);
		await page.user.type(field, "Bo");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(field.value, "Anna", "the edit taken back"));
		assert.ok(document.querySelector("[data-me]") !== null, "the modal route stays");
		assert.ok(document.activeElement === field, "the field keeps the focus");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-me]") === null, "then the modal route closes"));
		assert.deepEqual(renames(), [], "nothing sent");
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
		const page = await opened(at("preferences"));
		const theme = await present('[data-preference-choice="pi.chrome.theme"]');
		await page.user.click(theme);
		const chosen = await present('[data-pick-option="system"]');
		assert.equal(chosen.getAttribute("role"), "menuitemradio");
		assert.equal(chosen.getAttribute("aria-checked"), "true", "the chosen one");
		assert.equal(document.querySelector('[data-pick-option="dark"]')?.getAttribute("aria-checked"), "false");
		await page.user.click(await present('[data-pick-option="dark"]'));
		await waitFor(() =>
			assert.deepEqual(
				page.log.calls.flatMap(({ method, args }) =>
					method === "set" ? [(args as { readonly value: unknown }).value] : [],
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
		await opened(at());
		await signsOutOnce(await present("[data-me-sign-out]"));
	});

	it("asks before signing this browser out, in its row, and sends one sign-out for two clicks, its failure in it", async () => {
		await opened(at("sign-ins"));
		const signOut = await signOutOf("s1");
		assert.equal(signOut.getAttribute("aria-label"), "Sign out of this browser");
		const question = await asks("s1");
		assert.equal(question.querySelector("h2")?.textContent, "Sign out of this browser?");
		assert.equal(question.querySelector("p")?.textContent, "You'll have to sign in again in this browser.");
		await signsOutOnce(question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		assert.ok(question.querySelector("[data-error-line]") !== null, "its failure said in the question");
	});

	it("closes in place for a page that came with it, the page under it kept", async () => {
		const page = await opened(at("profile"));
		const before = page.log.moves.length;
		await page.user.click(await present("[data-me-close]"));
		await waitFor(() => assert.ok(document.querySelector("[data-me]") === null, "closed"));
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: "/" }]);
	});
});

describe("the person's own sign-ins in their modal route", () => {
	it("signs in another device in a section of its own: without a host name, a link at the page's origin on a press", async () => {
		const page = await opened(at("another-device"));
		await page.user.click(await page.screen.findByRole("button", { name: "Sign in another browser on this device" }));
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLInputElement>("[data-another-device] [data-device-link-url]")?.value,
				`${window.location.origin}/_pi-roam/sign-in/link/#anna.secret`,
			),
		);
		assert.equal(page.log.calls.filter(({ method }) => method === "linkDevice").length, 1, "one link");
		await page.screen.findByRole("button", { name: "Make a new link" });
	});

	it("offers no device link on the Sign-ins page: it has its own section", async () => {
		await opened(at("sign-ins"));
		await present("[data-sign-ins] [data-this-browser]");
		assert.ok(document.querySelector("[data-sign-ins] [data-device-link]") === null, "none");
	});

	it("lists this browser first under its heading, then the others in the server's order, each one's facts in its row", async () => {
		SIGN_IN_ROWS.set([OWN, SAFARI, UNNAMED]);
		await opened(at("sign-ins"));
		await present('[data-sign-in="s3"]');
		assert.deepEqual(signInGroups(), [
			["here", "This browser", ["s1"]],
			["others", "Other sign-ins", ["s2", "s3"]],
		]);
		assert.deepEqual(texts("[data-sign-in] [data-sign-in-name]"), ["Chrome · Linux", "Safari · iPhone", "A browser"]);
		const [here] = factsOf("s1");
		assert.match(here ?? "", /^Signed in \S/, "this browser: how it signed in alone");
		assert.ok(!here?.includes(" with "), "its provider gone: no title");
		assert.equal(factsOf("s1").length, 1);
		const [used, signedIn] = factsOf("s2");
		assert.match(used ?? "", /^Last used \S/);
		assert.match(signedIn ?? "", /^Signed in \S.* with Invite link$/);
		assert.equal(factsOf("s3").length, 2);
	});

	it("opens no sheet from a row: its one control is Sign out, named for its sign-in", async () => {
		SIGN_IN_ROWS.set([OWN, SAFARI]);
		const page = await opened(at("sign-ins"));
		const row = await present('[data-sign-in="s2"]');
		assert.deepEqual(
			[...row.querySelectorAll("button, a, [tabindex]")].map((control) => control.getAttribute("aria-label")),
			["Sign out Safari · iPhone"],
		);
		await page.user.click(row.querySelector<HTMLElement>("[data-sign-in-name]")!);
		assert.ok(document.querySelector("[data-things-row-sheet], [data-sign-in-ask]") === null, "nothing opens");
	});

	it("asks in place with Cancel focused; Cancel signs out nothing, the focus back on Sign out", async () => {
		SIGN_IN_ROWS.set([OWN, SAFARI, UNNAMED]);
		const page = await opened(at("sign-ins"));
		const question = await asks("s2");
		assert.equal(question.querySelector("h2")?.textContent, "Sign out Safari · iPhone?");
		assert.match(
			question.querySelector("p")?.textContent ?? "",
			/^Last used \S.*\. That browser or device will have to sign in again\.$/,
		);
		assert.equal(question.querySelector("[data-things-confirm-go]")?.textContent, "Sign out");
		await waitFor(() =>
			assert.ok(document.activeElement?.hasAttribute("data-things-confirm-cancel") === true, "Cancel focused"),
		);
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-cancel]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-sign-in-ask]") === null, "closed"));
		await waitFor(() => assert.ok(focusedOn("s2"), "the focus back on its Sign out"));
		assert.deepEqual(revokes(), []);
		assert.deepEqual(signInGroups()[1]?.[2], ["s2", "s3"], "every row kept");
	});

	it("signs another out once: its row goes, the focus on the next row's Sign out, the page saying so", async () => {
		SIGN_IN_ROWS.set([OWN, SAFARI, UNNAMED]);
		const page = await opened(at("sign-ins"));
		const question = await asks("s2");
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(document.querySelector('[data-sign-in="s2"]') === null, "its row gone"));
		assert.deepEqual(revokes(), ["s2"], "revoked once, by its id");
		await waitFor(() => assert.ok(focusedOn("s3"), "the next row's Sign out focused"));
		await waitFor(() => assert.equal(announced(), "Signed out Safari · iPhone"));
		assert.ok(document.querySelector("[data-sign-in-ask]") === null, "the question gone with it");
	});

	it("puts the focus on the section's heading once the last row is signed out, and says none is left", async () => {
		SIGN_IN_ROWS.set([OWN, SAFARI]);
		const page = await opened(at("sign-ins"));
		const question = await asks("s2");
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(document.querySelector('[data-sign-in="s2"]') === null, "its row gone"));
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
		SIGN_IN_ROWS.set([OWN, SAFARI]);
		revoking = () => {
			throw new Error("The server is busy.");
		};
		const page = await opened(at("sign-ins"));
		const question = await asks("s2");
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() =>
			assert.equal(question.querySelector("[data-error-line]")?.textContent, "The server is busy."),
		);
		assert.deepEqual(revokes(), ["s2"]);
		assert.ok(question.isConnected, "the question open");
		assert.ok(document.querySelector('[data-sign-in="s2"]') !== null, "the row kept");
	});

	it("signs another out in place on a phone too", async () => {
		SIGN_IN_ROWS.set([OWN, SAFARI, UNNAMED]);
		const page = await opened(at("sign-ins"), PHONE);
		const question = await asks("s3");
		assert.equal(question.querySelector("h2")?.textContent, "Sign out A browser?");
		await page.user.click(question.querySelector<HTMLElement>("[data-things-confirm-go]")!);
		await waitFor(() => assert.ok(document.querySelector('[data-sign-in="s3"]') === null, "its row gone"));
		assert.deepEqual(revokes(), ["s3"]);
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

	it("uses one Back control to return to the account list and then dismiss it", async () => {
		const page = await opened(at("sign-ins"), PHONE);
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
		await opened(at(), PHONE);
		await signsOutOnce(await present("[data-me-sign-out]"));
	});
});

describe("the person's own modal route where the page's host keeps its sign-in", () => {
	it("offers no Sign out at the navigation's foot on a desktop", async () => {
		await opened(at(), DESKTOP, false, HOST_KEEPS);
		await present("[data-me-section='profile']");
		assert.ok(document.querySelector("[data-me-sign-out]") === null, "no Sign out");
	});

	it("offers no Sign out below the sections' rows on a phone", async () => {
		await opened(at(), PHONE, false, HOST_KEEPS);
		await present("[data-me-section='sign-ins']");
		assert.ok(document.querySelector("[data-me-sign-out]") === null, "no Sign out");
	});

	it("offers no Sign out in this browser's row, the other rows' kept", async () => {
		SIGN_IN_ROWS.set([OWN, SAFARI]);
		await opened(at("sign-ins"), DESKTOP, false, HOST_KEEPS);
		await signOutOf("s2");
		await present("[data-this-browser]");
		assert.ok(document.querySelector('[data-sign-in-out="s1"]') === null, "none for this browser");
	});
});
