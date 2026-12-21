// The sign-in form's page tests' helpers (`test/plugins/redirect-probe` as the page's root): the form's press, the
// tabs the page opened, and the probe's login flow's form.

import type { PageWorld } from "@earendil-works/pi-roam/v1/testing";
import { LOGIN_FLOW } from "../../../test/plugins/redirect-probe/own.ts";

/** The redirect probe plugin's folder. */
export const PROBE = new URL("../../../test/plugins/redirect-probe", import.meta.url).pathname;

/** Opens the form of the probe's login flow offering `methods` (comma-separated). */
export async function loginForm(w: PageWorld, methods: string): Promise<void> {
	await w.probe("form", { flow: "login", methods });
	// The form of the login flow, its press drawn.
	await w.shows("[data-providers-start]");
	await w.shows(`[data-providers-sign-in="${LOGIN_FLOW}"]`);
}

/** Presses the form's Sign in once it is drawn for good. */
export async function press(w: PageWorld): Promise<void> {
	await w.shows("[data-providers-start]");
	await w.page.browser.settled("[data-providers-start]");
	await w.page.browser.click("[data-providers-start]");
}

/** The addresses of the page's other tabs (its own browser context's pages but the page itself). */
export async function otherTabs(w: PageWorld): Promise<readonly string[]> {
	const { browser } = w.page;
	const own = String(await browser.evaluate("location.href"));
	const { targetInfos } = (await browser.call("Target.getTargets")) as {
		readonly targetInfos: readonly {
			readonly type: string;
			readonly url: string;
			readonly browserContextId: string;
		}[];
	};
	return targetInfos
		.filter(
			({ type, browserContextId, url }) => type === "page" && browserContextId === browser.context && url !== own,
		)
		.map(({ url }) => url);
}
