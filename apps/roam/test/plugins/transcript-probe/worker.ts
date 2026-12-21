// The probe's worker facet: `TranscriptProbe`, writing the main conversation as Durable would through the session's
// open harness (`writes.ts`), and its model, which answers only once its run is aborted or `letAnswer` lets it.

import { allow, constant, defineFacet, type Provider, until } from "@earendil-works/pi-roam/v1";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { PROBE_PROVIDER, ProbeProvider, TranscriptProbe } from "./contract.ts";
import { probeClock, probeWrites } from "./writes.ts";

export default defineFacet((host, self) => {
	// Its model's code: a faux provider whose answer waits until its run is aborted (a test's Stop) or the probe's
	// `letAnswer` lets it ("released").
	const waiting: (() => void)[] = [];
	let released = 0;
	const waitingAnswer = (_context: unknown, options: { signal?: AbortSignal } | undefined) =>
		new Promise<ReturnType<typeof fauxAssistantMessage>>((resolve) => {
			if (released > 0) {
				released--;
				resolve(fauxAssistantMessage("released"));
				return;
			}
			const answer = () => resolve(fauxAssistantMessage("released"));
			waiting.push(answer);
			const stop = () => {
				// A stopped request takes no release.
				const at = waiting.indexOf(answer);
				if (at !== -1) waiting.splice(at, 1);
				resolve(fauxAssistantMessage("stopped"));
			};
			options?.signal?.addEventListener("abort", stop, { once: true });
		});
	thingHarness(self, ProbeProvider);
	self.contribute(ModelProviderCode, [
		{
			kind: ProbeProvider.name,
			load: async (): Promise<Provider> => {
				const faux = fauxProvider({ provider: PROBE_PROVIDER, models: [{ id: "m1" }] });
				return {
					...faux.provider,
					streamSimple: (model, context, options) => {
						faux.setResponses([waitingAnswer]);
						return faux.provider.streamSimple(model, context, options);
					},
				};
			},
		},
	]);
	// One clock for every probe object of the worker (each test's writer call holds one anew): two messages never share
	// a time, as two responses never do (the transcript tells a streaming answer from its committed entry by its time).
	const now = probeClock();
	host.serve(
		TranscriptProbe,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const open = async (ctx: Parameters<typeof until>[2]): Promise<OpenHarness> =>
				(await until(harness, (value) => value !== undefined, ctx))!;
			return {
				...probeWrites(async (ctx) => (await open(ctx)).durable, now),
				letAnswer: async () => {
					const answer = waiting.shift();
					if (answer === undefined) released++;
					else answer();
					return null;
				},
			};
		},
		{ admit: () => constant(allow({})) },
	);
});
