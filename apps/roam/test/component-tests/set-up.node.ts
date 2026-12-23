// What the servers' set-ups left, read in the test process (`set-up-kept.tsx`, `set-up-alone.tsx`).
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { caseServer } from "../../src/api/v1/testing/in-page/case-server.ts";
import { ends } from "./set-up.ts";

/** Asks for a restart as the page's button does; what the supervisor has heard. */
export async function restart(): Promise<readonly string[]> {
	const runtime = (await caseServer().host.registry(ServerRuntime, context)).value!;
	if (!runtime.supervised) throw new Error("no supervisor");
	runtime.restart();
	return ends;
}

export async function seen(): Promise<{ readonly port: number; readonly env: readonly (string | null)[] }> {
	return { port: caseServer().port, env: [process.env.SET_UP ?? null, process.env.SET_UP_ONCE ?? null] };
}
