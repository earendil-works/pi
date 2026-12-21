// The page's script time per drawn frame, from a CPU profile of its main thread (Chromium's `Profiler.stop`, sampled
// every 100 µs) and the frames' start times the page recorded (`requestAnimationFrame`'s timestamps, the page's
// `performance.now()` clock). The two clocks are tied by a mark: the page runs `CLOCK_MARK` for a known span of its own
// time, and that function's samples place the span on the profile's clock. The samples, in time order, each last until
// the next one, so no time counts twice; a sample's time is script unless the sampler found the thread idle or in the
// browser's own work (`(idle)`, `(program)`; `(root)` is the tree's top) or in the mark. Each drawn frame, from its
// start to the next frame's (a long frame is one frame), gets the script time inside it. The collector's time counts:
// the script made its garbage.

/** A CPU profile as `Profiler.stop` answers it (the fields read here; times in microseconds). */
export type CpuProfile = {
	readonly nodes: readonly { readonly id: number; readonly callFrame: { readonly functionName: string } }[];
	readonly startTime: number;
	readonly endTime: number;
	readonly samples?: readonly number[];
	readonly timeDeltas?: readonly number[];
};

/** The function the page runs to tie its clock to the profile's (`pageClock`): its samples are no script. */
export const CLOCK_MARK = "__transcriptBenchClock";

/** The profile's nodes that are no script: the tree's top, an idle thread, the browser's own work, the clock's mark. */
const NOT_SCRIPT = new Set(["(root)", "(idle)", "(program)", CLOCK_MARK]);

/**
 * The script time in each drawn frame, in milliseconds: frame `i` from `starts[i]` to `starts[i + 1]` (profile
 * microseconds, `pageClock`'s; only the starts within the profile, whose frames it saw), so one fewer than those.
 */
export function scriptPerFrame(profile: CpuProfile, frameStarts: readonly number[]): number[] {
	const starts = frameStarts.filter((at) => at >= profile.startTime && at <= profile.endTime);
	const script = nodesWhere(profile, (name) => !NOT_SCRIPT.has(name));
	const frames = new Array<number>(Math.max(starts.length - 1, 0)).fill(0);
	const samples = timed(profile);
	let frame = 0;
	for (let i = 0; i < samples.length; i++) {
		if (!script.has(samples[i]!.node)) continue;
		const from = samples[i]!.at;
		const to = i + 1 < samples.length ? samples[i + 1]!.at : profile.endTime;
		// Samples and frames both run forward: the frame reached so far is where the next interval starts looking.
		while (frame < frames.length && starts[frame + 1]! <= from) frame++;
		for (let f = frame; f < frames.length && starts[f]! < to; f++) {
			const inside = Math.min(to, starts[f + 1]!) - Math.max(from, starts[f]!);
			if (inside > 0) frames[f]! += inside / 1000;
		}
	}
	return frames;
}

/**
 * The 95th percentile of the script time per drawn frame (`scriptPerFrame`); it throws when the profile saw no whole
 * frame: no frame measured is no measurement, never 0 ms.
 */
export function scriptP95(profile: CpuProfile, frameStarts: readonly number[]): number {
	const frames = scriptPerFrame(profile, frameStarts);
	if (frames.length === 0) throw new Error("frame-script: the profile saw no whole drawn frame");
	return frames.toSorted((a, b) => a - b)[Math.min(frames.length - 1, Math.floor(0.95 * frames.length))]!;
}

/**
 * The page's `performance.now()` times on the profile's clock, in microseconds: `CLOCK_MARK` ran from `from` to `to`
 * (the page's milliseconds), and its first and last samples, each up to one sampling interval (`interval`,
 * microseconds) inside that span, place it. A mark whose samples span less (the sampler missed its start or end) can't
 * place the clock within that bound, and throws: the measurement fails rather than shifting every frame.
 */
export function pageClock(profile: CpuProfile, from: number, to: number, interval: number): (ms: number) => number {
	const mark = nodesWhere(profile, (name) => name === CLOCK_MARK);
	const marked = timed(profile).filter((sample) => mark.has(sample.node));
	const span = marked.length === 0 ? 0 : marked.at(-1)!.at - marked[0]!.at;
	if (Math.abs((to - from) * 1000 - span) > 2 * interval) {
		throw new Error(
			`frame-script: the clock's mark ran ${((to - from) * 1000).toFixed(0)} µs, its samples span ${span.toFixed(0)} µs: the clock can't be placed`,
		);
	}
	const offset = (marked[0]!.at - from * 1000 + (marked.at(-1)!.at - to * 1000)) / 2;
	return (ms) => ms * 1000 + offset;
}

/** The ids of `profile`'s nodes whose function's name passes `test`. */
function nodesWhere(profile: CpuProfile, test: (name: string) => boolean): Set<number> {
	return new Set(profile.nodes.filter((node) => test(node.callFrame.functionName)).map((node) => node.id));
}

/** `profile`'s samples with their times (microseconds), in time order (V8 can record one out of order). */
function timed(profile: CpuProfile): { readonly node: number; readonly at: number }[] {
	const deltas = profile.timeDeltas ?? [];
	let at = profile.startTime;
	const samples = (profile.samples ?? []).map((node, i) => {
		at += deltas[i]!;
		return { node, at };
	});
	return samples.sort((a, b) => a.at - b.at);
}
