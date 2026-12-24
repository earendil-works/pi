// What the sign-in form's and the sign-in press's component tests share: the person's page over a sign-in flow that does
// what the case says (`test/plugins/scripted-sign-in`), no tab opened, the calls the page made of the person's sign-ins,
// and the steps of a login in the browser. A file on it names the plugin (`// roam-test: plugins`).

import { afterEach, beforeEach } from "node:test";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ScriptedStep, SignInScript } from "../../../test/plugins/scripted-sign-in/contract.ts";
import { attemptOf, signInDoes } from "../../../test/scripted-sign-in.node.ts";
import type { Attempt } from "../contract.ts";
import { authPlugin } from "../plugin.ts";

/** Where a loopback-only login has the browser come back to: this page's browser reaches it, as the page is loopback too. */
export const NEAR = "http://localhost:53692/callback";

/** The path Pi itself takes the browser back at (`OAUTH_CALLBACK_PATH`, server code's). */
export const CALLBACK = authPlugin.route("callback");

/** Where a login started on another machine's page has it come back to: this page's browser can't. */
export const FAR = "https://pi.example.test/callback";

/**
 * What a login in the browser that comes back to `back` does: shows the provider's address, then asks for the address
 * the browser ended on (pi-ai's own words).
 */
export const waitsOn = (back: string): ScriptedStep[] => [
	{ does: "opens", url: `https://claude.ai/oauth/authorize?redirect_uri=${encodeURIComponent(back)}` },
	{
		does: "asks",
		question: {
			type: "manual_code",
			message: "Complete login in your browser, or paste the final redirect URL here:",
			returnTo: back,
		},
	},
];

/** The addresses the page asked a tab for, each test's own. */
export const opens: string[] = [];

/** Each test of the suite this is called in runs in a browser that refuses a tab: that is `provider-tab.test.ts`'s. */
export function noTab(): void {
	const { open } = window;
	beforeEach(() => {
		opens.length = 0;
		window.open = (url) => {
			opens.push(String(url));
			return null;
		};
	});
	afterEach(() => {
		window.open = open;
	});
}

/** The person's page, nothing drawn yet, whose sign-ins do `script`, at `viewport` (the desktop's unless said). */
export async function signInPage(script: SignInScript, viewport?: Viewport): Promise<ComponentPage> {
	const page = await componentPage({ builtIns: ["things", "auth"], ...(viewport === undefined ? {} : { viewport }) });
	await signInDoes(script);
	return page;
}

/** What the page's calls of `method` on the person's sign-ins asked, in order. */
export const asked = (page: ComponentPage, method: "start" | "answer" | "cancel"): unknown[] =>
	page.calls.log.flatMap((call) => (call.method === method ? [call.args[0]] : []));

/** The person's attempt on the server, once `ready` holds for it. */
export async function attempt(page: ComponentPage, ready: (now: Attempt) => boolean = () => true): Promise<Attempt> {
	return waitFor(async () => {
		const now = await attemptOf(page.person);
		if (now === null || !ready(now)) throw new Error(`the attempt is ${JSON.stringify(now)}`);
		return now;
	});
}

/** The question the person's attempt asks now: its id. */
export async function question(page: ComponentPage): Promise<string> {
	const now = await attempt(page, (each) => each.status === "working" && each.prompt !== null);
	if (now.status !== "working" || now.prompt === null) throw new Error("nothing is asked");
	return now.prompt.prompt;
}

/** Waits until the person has no attempt on the server. */
export async function noAttempt(page: ComponentPage): Promise<void> {
	await waitFor(async () => {
		const now = await attemptOf(page.person);
		if (now !== null) throw new Error(`the attempt is ${JSON.stringify(now)}`);
	});
}
