// Home's Radius card (`setup-card.tsx`, `RadiusSetupCard`) on page stand-ins:
// - the Radius thing's hold failing says why on the card, instead of drawing no card;
// - while remote access is being turned on, Not now waits: put off meanwhile, the step's refusal would show nowhere;
// - once Auth's attempt is done and the Radius thing takes it over, the card says it signs in, with neither Sign in nor
//   Not now to press.
// The card in a browser on the real server: `setup-card.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { AttemptId } from "@earendil-works/p4/v1/auth";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { componentOf } from "@earendil-works/p4/v1/web";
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

/** Home's card for Anna, Pi's owner, over the stand-in Radius thing. */
async function card(served: Served): Promise<PageStandIns> {
	const on = await pageStandIns(
		{
			// `ErrorLine`, the things plugin's.
			builtIns: ["things"],
			as: { person: ids.person("anna"), name: "Anna", owner: true },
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
						signIn: async () => (served.signIn ?? (async () => null))(),
						signOut: (args, ctx) => answer("signOut", args, ctx),
						setSync: (args, ctx) => answer("setSync", args, ctx),
						addMachine: (args, ctx) => answer("addMachine", args, ctx),
						enroll: (args, ctx) => answer("enroll", args, ctx),
						setModels: (args, ctx) => answer("setModels", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						setRemote: async () => (served.setRemote ?? (async () => null))(),
					};
				}),
			],
		},
		context,
	);
	page = on;
	on.render(<RadiusSetupCard />);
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
});
