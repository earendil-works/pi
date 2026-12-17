// Home's Radius card (`setup-card.tsx`, `RadiusSetupCard`) on page stand-ins:
// - the Radius thing's hold failing says why on the card, instead of drawing no card;
// - while remote access is being turned on, Not now waits: put off meanwhile, the step's refusal would show nowhere;
// - once Auth's attempt is done and the Radius thing takes it over, the card says it signs in, with neither Sign in nor
//   Not now to press;
// - a member present in Pi, no owner, gets no card and holds nothing for it.
// The card in a browser on the real server: `setup-card.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, PI_WORKSPACE, Workspace } from "@earendil-works/p4/v1";
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { componentOf, useMe, useWorkspace } from "@earendil-works/p4/v1/web";
import { SignInForm, type SignInFormProps } from "@earendil-works/p4/v1/web/auth";
import { waitFor } from "@testing-library/dom";
import { type AccountState, RadiusAccount } from "../contract.ts";
import { RadiusSetupCard } from "../setup-card.tsx";

const pi = ids.workspace("pi");
const account = ids.thing("radius", RadiusAccount);

/** What the stand-in Radius thing does: its sign-in, its acts, and whether its object fails. */
type Served = {
	readonly account?: AccountState;
	readonly signIn?: () => Promise<null>;
	readonly setRemote?: () => Promise<null>;
	readonly broken?: boolean;
	/** Kim, a member present in Pi and no owner, reads Home (by default Anna, Pi's owner). */
	readonly member?: boolean;
};

/** Auth's form, stood in: Sign in hands a done attempt over at once (`onDone`), and draws its `secondary`. */
function FakeSignInForm({ onDone, secondary }: SignInFormProps) {
	return (
		<div data-fake-sign-in="">
			<button data-providers-start="" onClick={() => onDone("attempt-1" as AttemptId)} type="button">
				Sign in
			</button>
			{secondary}
		</div>
	);
}

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/**
 * Who reads the page, once Me answers and then one more answer came: Pi held by its id, its hold sent after a card's
 * would be, so a card held for the reader would have held Pi (as "the Pi", `PI_WORKSPACE`) by then.
 */
function Reader() {
	const me = useMe();
	return me?.kind === "person" ? <Settled name={me.name} /> : null;
}

/** `name`, once Pi's info, held by its id, answered. */
function Settled({ name }: { readonly name: string }) {
	const held = useWorkspace(pi, INFO);
	return <p data-reader="">{held.kind === "ready" && held.held.data.info.present ? name : ""}</p>;
}

const INFO = ["info"] as const;

/** Home's card for Anna, Pi's owner (or Kim, a member: `member`), over the stand-in Radius thing. */
async function card(served: Served): Promise<PageStandIns> {
	const on = await pageStandIns(
		{
			// `ErrorLine`, the things plugin's.
			builtIns: ["things"],
			as:
				served.member === true
					? { person: ids.person("kim"), name: "Kim" }
					: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: account, kind: RadiusAccount.name, name: "Radius", ticks: ["manage"] }],
			},
			components: [componentOf(SignInForm, FakeSignInForm)],
			serve: [
				standIn(RadiusAccount, ({ answer }) => {
					if (served.broken === true) throw new Error("test: the Radius thing is broken");
					return {
						account: () => constant(served.account ?? { status: "signedOut" }),
						sync: () => constant(true),
						listing: () => constant({ kind: "none" }),
						machines: () => constant({ rows: [], moreAfter: false }),
						models: () => constant(true),
						tools: () => constant(false),
						remote: () => constant(false),
						remoteStatus: () => constant({ status: "off" }),
						remoteName: () => constant({ chosen: null, device: "studio" }),
						signIn: async () => (served.signIn ?? (async () => null))(),
						signOut: (args, ctx) => answer("signOut", args, ctx),
						setSync: (args, ctx) => answer("setSync", args, ctx),
						addMachine: (args, ctx) => answer("addMachine", args, ctx),
						enroll: (args, ctx) => answer("enroll", args, ctx),
						setModels: (args, ctx) => answer("setModels", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						setRemote: async () => (served.setRemote ?? (async () => null))(),
						setRemoteName: (args, ctx) => answer("setRemoteName", args, ctx),
					};
				}),
			],
		},
		context,
	);
	page = on;
	on.render(
		<>
			<RadiusSetupCard />
			<Reader />
		</>,
	);
	return on;
}

/** The element `selector` finds, once there. */
function present<E extends Element = HTMLElement>(selector: string): Promise<E> {
	return waitFor(() => {
		const found = document.querySelector<E>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

describe("Home's Radius card", () => {
	it("says why when the Radius thing's hold fails, instead of drawing no card", async () => {
		// Page audit round 2: a failed hold was drawn as no card.
		await card({ broken: true });
		await present('[data-radius-setup="failed"] [data-error-line]');
	});

	it("keeps Not now waiting while remote access is being turned on", async () => {
		// Page audit round 2: Not now during the turn-on unmounted the step, and its refusal showed nowhere.
		const turning = Promise.withResolvers<null>();
		const on = await card({
			account: { status: "signedIn", user: "owner", organization: "org", gateway: "https://radius.example" },
			setRemote: () => turning.promise,
		});
		await on.user.click(await present('[data-radius-setup="remote"] [data-radius-remote]'));
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-radius-later]")?.disabled, true),
		);
		turning.reject(new Error("Radius refused remote access."));
		await waitFor(() =>
			assert.match(document.querySelector('[data-radius-setup="remote"]')?.textContent ?? "", /refused remote/),
		);
		assert.equal(document.querySelector<HTMLButtonElement>("[data-radius-later]")?.disabled, false);
	});

	it("says it signs in while the Radius thing takes Auth's attempt over, with nothing to press", async () => {
		// Page audit round 2: Auth's form, its attempt adopted, offered Sign in and Not now again while the Pi signed in.
		const signing = Promise.withResolvers<null>();
		const on = await card({ signIn: () => signing.promise });
		await on.user.click(await present('[data-radius-setup="sign-in"] [data-providers-start]'));
		await present("[data-radius-signing-in]");
		assert.ok(document.querySelector("[data-providers-start]") === null, "no Sign in");
		assert.ok(document.querySelector("[data-radius-later]") === null, "no Not now");
		signing.reject(new Error("The Radius account changed."));
		await present('[data-radius-setup="sign-in"] [data-providers-start]');
		assert.match(document.querySelector('[data-radius-setup="sign-in"]')?.textContent ?? "", /account changed/);
	});

	it("shows a member present in Pi no card", async () => {
		const on = await card({ member: true });
		await waitFor(() =>
			assert.equal(document.querySelector("[data-reader]")?.textContent, "Kim", "Me and then Pi's info answered"),
		);
		assert.ok(document.querySelector("[data-radius-setup]") === null, "no card");
		assert.deepEqual(
			on.frames
				.holds()
				.filter(
					({ contract, params }) =>
						contract === Workspace.name && params === JSON.stringify({ workspace: PI_WORKSPACE }),
				),
			[],
			"the Pi not held for a card",
		);
		assert.deepEqual(on.errors, []);
	});
});
