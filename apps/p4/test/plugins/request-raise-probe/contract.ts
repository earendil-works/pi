// A request declared outside the Things and harness bundles.

import { bool, obj, participant, plugin, str } from "@earendil-works/p4/v1";

export const Review = plugin("p4-test-request-raise-probe").request("review", {
	version: 1,
	input: obj({ subject: str() }),
	answer: obj({ accepted: bool() }),
	answeredBy: { atLeast: participant },
	workerRaise: true,
});
