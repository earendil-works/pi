// The things plugin's page components' messages (`page-messages.ts`): every key of the catalog has a text (the texts
// that join a list given their lists), and a second catalog renders instead.

import { it } from "node:test";
// `/v1` first: it re-exports the things plugin's shared modules, which import it in turn (target §2).
import "@earendil-works/pi-roam/v1";
import { messages as page } from "@earendil-works/pi-roam/v1/things";
import { checkCatalog } from "./catalog.ts";

it("has a text for every key, and a second catalog renders in its place", () => {
	const names = ["Ann", "Kim"];
	checkCatalog(page, {
		defaultsFrom: ["pi", ["Model", "Thinking"]],
		moveLostPeople: [names],
		moveLostThings: [names],
		previewAgentMachines: [["Box", "This device"]],
		revokeGoesLine: [names],
		revokePeopleGroupLine: [names, "Design"],
		revokePeopleLine: [names],
		roleList: [["Editor", "Moderator"]],
	});
});
