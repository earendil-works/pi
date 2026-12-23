// The page the owner's plugin commands' component tests open: the chrome's frame with the commands plugin, everything it
// asked for in.

import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CHROME, Root } from "./chrome-world.tsx";

/** The page of the Pi's owner, or of an Editor who is none. */
export async function commandsPage(owner = true): Promise<ComponentPage> {
	const page = await componentPage({ as: owner ? "owner" : "editor", builtIns: [...CHROME, "commands"] });
	page.render(<Root />);
	await page.loaded();
	return page;
}
