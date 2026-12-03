// The page's script time per frame, from a CPU profile of its main thread (Chromium's `Profiler.stop`, sampled every
// 100 µs): each sample's time, up to the next sample, counts as script unless the sampler found the thread idle or in
// the browser's own work (`(idle)`, `(program)`; `(root)` is the tree's top), and is split over the 60 Hz frames
// (16.7 ms windows from the profile's start) it falls in. The collector's time counts: the script made its garbage.

/** A CPU profile as `Profiler.stop` answers it (the fields read here; times in microseconds). */
export type CpuProfile = {
	readonly nodes: readonly { readonly id: number; readonly callFrame: { readonly functionName: string } }[];
	readonly startTime: number;
	readonly endTime: number;
	readonly samples?: readonly number[];
	readonly timeDeltas?: readonly number[];
};

/** A 60 Hz frame, in microseconds (the profile's unit). */
const FRAME_US = 1_000_000 / 60;

/** The profile's nodes that are no script: the tree's top, an idle thread, the browser's own work. */
const NOT_SCRIPT = new Set(["(root)", "(idle)", "(program)"]);

/** The script time in each 60 Hz frame of `profile`, in milliseconds, frames without script as 0. */
export function scriptPerFrame(profile: CpuProfile): number[] {
	const script = new Set(
		profile.nodes.filter((node) => !NOT_SCRIPT.has(node.callFrame.functionName)).map((node) => node.id),
	);
	const start = profile.startTime;
	const frames = new Array<number>(Math.max(Math.ceil((profile.endTime - start) / FRAME_US), 1)).fill(0);
	const samples = profile.samples ?? [];
	const deltas = profile.timeDeltas ?? [];
	let at = start;
	for (let i = 0; i < samples.length; i++) {
		at += deltas[i]!;
		if (!script.has(samples[i]!)) continue;
		// V8 can record a sample out of order (a negative delta): such an interval counts nothing.
		const end = Math.min(i + 1 < samples.length ? at + deltas[i + 1]! : profile.endTime, profile.endTime);
		spread(frames, Math.max(at, start) - start, end - start);
	}
	return frames;
}

/** Adds the interval `[from, to)` (microseconds from the profile's start) to `frames`, in ms, split at their edges. */
function spread(frames: number[], from: number, to: number): void {
	let at = from;
	for (let frame = Math.min(Math.floor(at / FRAME_US), frames.length - 1); at < to && frame < frames.length; frame++) {
		// The last frame takes the rest (the profile's end may fall a rounding short of its edge).
		const edge = frame === frames.length - 1 ? to : Math.min((frame + 1) * FRAME_US, to);
		if (edge <= at) continue;
		frames[frame]! += (edge - at) / 1000;
		at = edge;
	}
}
