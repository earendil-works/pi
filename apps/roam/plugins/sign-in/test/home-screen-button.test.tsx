// "Add to home screen" on Pi's page on an iPhone (`home-screen-button.tsx`): a button to the page with the steps, in the
// language Pi's page has, which leaves its mark for that page at the press alone (what that page makes of it:
// `home-screen-page.test.ts`).

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { HomeScreenButton } from "../home-screen-button.tsx";
import { HOME_SCREEN_PRESSED } from "../home-screen-names.ts";

it("leads to the page with the steps, leaving its mark at the press alone", async () => {
	const page = await componentPage({ builtIns: ["things", "sign-in"] });
	page.render(<HomeScreenButton />);
	const link = await page.screen.findByRole("link", { name: "Show me how" });
	const { lang } = document.documentElement;
	assert.equal(link.getAttribute("href"), `/_pi-roam/sign-in/home-screen/?language=${lang}`);
	assert.equal(sessionStorage.getItem(HOME_SCREEN_PRESSED), null);
	link.addEventListener("click", (event) => event.preventDefault());
	await page.user.click(link);
	assert.notEqual(sessionStorage.getItem(HOME_SCREEN_PRESSED), null);
	sessionStorage.clear();
});
