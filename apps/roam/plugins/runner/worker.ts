// The runner plugin on a session's worker: the worker stops itself once idle for its idle time (no holds, calls, jobs
// or lingering objects, every `WorkerBusy` count 0). How long, and whether to stop at all, is the runner's choice; the
// base only closes. An ending worker is never stopped here, even by a timer armed before: its end stops it once what
// the end owes is done.

import { contribute, defineFacet, untilAborted } from "@earendil-works/pi-roam/v1";
import { WorkerBusy, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { runnerPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, runnerPlugin.id("idle"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const busy = self.registry(WorkerBusy);
		self.onLive(async (ctx) => {
			const { host: worker, idleMs, close } = runtime.value;
			const idle = (): boolean => {
				// The live latch, read at each check and when the timer fires: the end owns an ending worker's stop.
				if (runtime.value.ending) return false;
				const { references, calls, jobs, lingering } = worker.activity.value;
				return references + calls + jobs + lingering === 0 && busy.value === 0;
			};
			let timer: ReturnType<typeof setTimeout> | undefined;
			const check = (): void => {
				clearTimeout(timer);
				timer = idle() ? setTimeout(() => (idle() ? close() : check()), idleMs) : undefined;
			};
			const stops: (() => Promise<unknown>)[] = [];
			// One cleanup for every exit, an abort while a watch is being taken included.
			try {
				const activity = await worker.activity.watch(ctx);
				stops.push(() => activity.stop());
				const counts = await busy.watch(ctx);
				stops.push(() => counts.stop());
				activity.start(async () => check());
				counts.start(async () => check());
				check();
				await untilAborted(ctx);
			} finally {
				clearTimeout(timer);
				for (const stop of stops) await stop();
			}
		});
	});
});
