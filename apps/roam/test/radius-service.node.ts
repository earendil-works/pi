// What a component test with a stand-in Radius (`radius-service.ts`) does in the test process.

import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { caseServer } from "./case-server.ts";
import { signInRadius } from "./radius-stand-in.ts";

/** Signs the case's Pi in to the stand-in Radius, as its owner's command does. */
export async function signInToRadius(): Promise<void> {
	await signInRadius(caseServer().host, context);
}
