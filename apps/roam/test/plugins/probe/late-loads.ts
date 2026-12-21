// What the probe checks of pi-ai's late loads on the host it runs on (test code): Anthropic's OAuth flow and Bedrock's
// request code, which pi-ai loads at their first use, by the literal imports Pi Roam registers for them
// (`loadProvider`'s module); a release's bundle without them answers a module not found. The server and a worker run
// the same checks with their own `loadProvider` and `createModels`.

import type { Provider } from "@earendil-works/pi-roam/v1";
import type { createModels } from "@earendil-works/pi-roam/v1/worker";
import { ASKED, PAYLOAD_MADE } from "./contract.ts";

/**
 * Starts Anthropic's OAuth sign-in and ends it at its first question: answers `ASKED` once it asked one, else the error
 * that ended the sign-in before one.
 */
export async function oauthAsks(anthropic: Provider | undefined): Promise<string> {
	const oauth = anthropic?.auth.oauth;
	if (oauth === undefined) return "no Anthropic OAuth";
	const ended = new AbortController();
	let asked = false;
	try {
		await oauth.login({
			signal: ended.signal,
			prompt: async () => {
				asked = true;
				ended.abort();
				throw new Error("probe: asked");
			},
			notify: () => {},
		});
		return "signed in";
	} catch (error) {
		return asked ? ASKED : error instanceof Error ? error.message : String(error);
	}
}

/**
 * Makes a request to Bedrock's first model, ended where its payload is made, before it is sent: answers the error it
 * ends with, `PAYLOAD_MADE` once its request code loaded.
 */
export async function bedrockPayload(
	bedrock: Provider | undefined,
	models: ReturnType<typeof createModels>,
): Promise<string> {
	if (bedrock === undefined) return "no Bedrock provider";
	models.setProvider(bedrock);
	const model = models.getModels(bedrock.id)[0];
	if (model === undefined) return "no Bedrock model";
	// A bearer token, no proxy, and an end before the request is sent: no AWS account or network connection is needed
	// (pi-ai's own Bedrock tests end a request at its payload too).
	const message = await models.completeSimple(
		model,
		{ messages: [{ role: "user", content: "probe", timestamp: 0 }] },
		{
			apiKey: "probe",
			env: { NO_PROXY: "*" },
			onPayload: () => {
				throw new Error(PAYLOAD_MADE);
			},
		},
	);
	return message.errorMessage ?? "no error";
}
