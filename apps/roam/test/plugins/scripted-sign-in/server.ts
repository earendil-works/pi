// The scripted sign-in's server facet (test code): its flow, and the driver that tells it what to do (`contract.ts`).
// roam-test: keeps state (its script and the attempt started last; `src/api/v1/testing/kept-servers.ts`)

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { messages } from "@earendil-works/pi-roam/v1/auth";
import { CredentialFlows, type CredentialInteraction } from "@earendil-works/pi-roam/v1/server/auth";
import {
	SCRIPTED_FLOW,
	type ScriptedMethod,
	type ScriptedNotice,
	type ScriptedQuestion,
	type ScriptedStep,
	SignInDriver,
	type SignInScript,
} from "./contract.ts";

/** The attempt started last: its page, and what finishes it. */
type Last = { readonly interaction: CredentialInteraction; readonly finish: AbortController };

export default defineFacet((host, self) => {
	let script: SignInScript = {};
	let last: Last | undefined;
	self.contribute(CredentialFlows, [
		{
			flow: SCRIPTED_FLOW,
			methods: [
				{ method: "oauth", label: messages.message("withBrowser"), browser: true },
				{ method: "key", label: messages.message("pasteCode") },
				{ method: "code", label: messages.message("pasteCode") },
			],
			run: async (interaction, { method }) => {
				const finish = new AbortController();
				last = { interaction, finish };
				// The attempts start only a method the flow lists.
				for (const step of script[method as ScriptedMethod] ?? WAITS) {
					if (finish.signal.aborted) break;
					await run(step, interaction, finish.signal);
				}
				return { signed: "in" };
			},
		},
	]);
	host.serve(SignInDriver, () => ({
		script: async (args) => {
			script = args.script;
			return null;
		},
		tells: async ({ notice }) => {
			if (last !== undefined) tell(notice, last.interaction);
			return null;
		},
		finishes: async () => {
			last?.finish.abort();
			return null;
		},
	}));
});

const WAITS: readonly ScriptedStep[] = [{ does: "waits" }];

/** Does `step`; one that waits or asks ends once `finish` aborts, and with the attempt. */
async function run(step: ScriptedStep, interaction: CredentialInteraction, finish: AbortSignal): Promise<void> {
	switch (step.does) {
		case "opens":
		case "notes":
		case "shows-code":
			tell(step, interaction);
			return;
		case "asks":
			await interaction.prompt({ ...promptOf(step.question), signal: finish }).catch((error: unknown) => {
				if (!finish.aborted) throw error;
			});
			return;
		case "waits":
			return new Promise<void>((resolve, reject) => {
				finish.addEventListener("abort", () => resolve(), { once: true });
				const { signal } = interaction;
				signal.addEventListener("abort", () => reject(signal.reason), { once: true });
			});
		case "fails":
			throw new Error(step.message);
	}
}

function tell(notice: ScriptedNotice, interaction: CredentialInteraction): void {
	switch (notice.does) {
		case "opens":
			interaction.notify({ type: "auth_url", url: notice.url });
			return;
		case "notes":
			interaction.notify({ type: "info", message: notice.message });
			return;
		case "shows-code":
			interaction.notify({
				type: "device_code",
				userCode: notice.code,
				verificationUri: notice.uri,
				...(notice.complete === undefined ? {} : { verificationUriComplete: notice.complete }),
			});
			return;
	}
}

/** `question` as a flow asks it: a pasted code's address is its placeholder. */
function promptOf(question: ScriptedQuestion) {
	if (question.type !== "manual_code") return question;
	const { type, message, returnTo: placeholder } = question;
	return { type, message, placeholder };
}
