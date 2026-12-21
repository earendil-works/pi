// A request declared outside the Things and harness bundles.

import { bool, obj, participant, plugin, str } from "@earendil-works/pi-roam/v1";

export const Review = plugin("roam-test-request-raise-probe").request("review", {
	version: 1,
	input: obj({ subject: str() }),
	answer: obj({ accepted: bool() }),
	title: "Review",
	describe: ({ subject }) => subject,
	answeredBy: { atLeast: participant },
	workerRaise: true,
});
