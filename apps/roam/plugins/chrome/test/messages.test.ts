// The chrome plugin's messages: every key of its catalog has a text, and a second catalog renders instead.

import { it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { checkCatalog } from "../../../test/things/catalog.ts";
import { messages } from "../messages.ts";

it("has a text for every key, and a second catalog renders in its place", () => {
	const plugins = [["Notes", "Polls"]];
	checkCatalog(messages, {
		policyLocked: [["machineFile", "projectFile"]],
		policyChanged: [["deny"], ["/etc/pi/pi.d/50-ports.json"]],
		refusedAlso: plugins,
		refusals: [["No plugin is named polls.", "This switches Notes too."]],
		alsoOffRow: plugins,
		alsoOnRow: plugins,
		alsoFrom: plugins,
		removeWhat: plugins,
		removeWhole: ["Its plugins stop.", ["Polls needs Votes"]],
		groupNames: [["Kids", "Parents"]],
	});
});
