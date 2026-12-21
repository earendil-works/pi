// The answer writer's worker facet: `TranscriptAnswer`, appending a finished answer, a run's step, a finished tool
// call, an input by an author, a run started or ended, a script calling `open` step by step, or a script's call whose
// output streams and goes as it ends (or that waits), through the session's open harness as Durable would
// (`writes.ts`).

import { type Context, defineFacet, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { SessionHarness, Shows } from "@earendil-works/pi-roam/v1/worker/harness";
import { ADMIT, TranscriptAnswer } from "./contract.ts";
import { answerWrites } from "./writes.ts";

export default defineFacet((host) => {
	host.serve(
		TranscriptAnswer,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const open = async (ctx: Context) => (await until(harness, (value) => value !== undefined, ctx))!;
			const shows = self.get(Shows, {});
			return answerWrites(
				async (ctx) => (await open(ctx)).durable,
				async (things, ctx) => {
					// The probe's things are a test's text: ids of things it made.
					for (const thing of things) await shows.show({ thing: thing as ThingId }, ctx);
				},
			);
		},
		ADMIT,
	);
});
