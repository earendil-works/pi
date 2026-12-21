// The chrome's thing fixtures on the server: the shape's owner, the card kind and the tag kind, so a test makes real
// cards and tags through the things store and the World places them (`Locate`) as it places any thing.

import { constant, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingInterface, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CardKind, ShapeV1, TagKind } from "./contract.ts";

export default defineFacet((host) => {
	thingInterface(host, ShapeV1);
	thingServer(host, CardKind, { implement: () => ({ size: constant("") }) });
	thingServer(host, TagKind, { implement: () => ({}) });
});
