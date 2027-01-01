// A server host of the Radius plugin's texts alone (`followTexts`), for cases that call its code without a server: with
// the providers plugin's texts, until `providersOff`.

import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { PROVIDER_TEXTS } from "../../../test/provider-texts.ts";
import { eventually } from "../../../test/until.ts";
import { followTexts, redacted } from "../problems.ts";

/** The host: the providers plugin turned off under it, and its close. */
export type TextsHost = { providersOff(): Promise<void>; close(): Promise<void> };

/** Starts the host; its texts are read once it answers. */
export async function textsHost(): Promise<TextsHost> {
	const host = createHost<PiRoamPrincipal>({ onError: (error) => console.error(error) });
	const radius = { name: "pi.radius", facet: defineFacet(followTexts) };
	await host.load([PROVIDER_TEXTS, radius], context);
	await eventually(
		() => redacted("an answer", ""),
		(text) => text === "an answer",
	);
	return {
		providersOff: async () => void (await host.reload([radius], context)),
		close: () => host.close(context),
	};
}
