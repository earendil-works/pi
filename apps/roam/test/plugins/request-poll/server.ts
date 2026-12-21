// A majority-vote request declared and contributed through the public plugin API.

import { defineFacet, majority, obj, type RequestDeclaration, type RequestType, str } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { requestPollPlugin } from "./plugin.ts";

const input = obj({ question: str() });
const answer = obj({ vote: str() });
const declaration = {
	version: 1,
	input,
	answer,
	answeredBy: { atLeast: "participant" },
	resolve: majority("vote"),
} satisfies RequestDeclaration<typeof input, typeof answer, unknown>;
const poll = requestPollPlugin.request("release", declaration) satisfies RequestType;

export default defineFacet((_host, self) => serveRequestTypes(self, [poll]));
