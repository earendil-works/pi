// What a check has the page write down while it scrolls, and the moves a check makes. Shared by `check.mjs` and `accept.mjs`; the page is the bench's or
// the app's own, as both answer with `window.bench`.

/**
 * In the page: how far what the reader sees went (`bench.track`), against what the wheel asked for, from one rest to the next. Beyond what was
 * asked, or the other way, it is a jump; less is wheel without effect (an edge, a deaf scroller). WebKit scrolls before it tells the page
 * of the wheel, so the two are set off only at rest; a frame that goes against the wheel's direction counts at once.
 * Beside it, each frame as painted: code without its colours, a hole or a sleeping row in view, how long it took; older rows coming in; how
 * long the loaded top held a wheel that went on.
 */
export function watchRow() {
	const bench = window.bench;
	const watch = {
		jumps: [],
		back: 0,
		frames: 0,
		lost: 0,
		gone: 0,
		asked: 0,
		/** Frames with code without colour, and the most px of it; in the block being written apart. */
		bare: 0,
		most: 0,
		written: 0,
		mostWritten: 0,
		/** What stood there without colour, and for how many frames. */
		plain: [],
		empty: 0,
		emptiest: 0,
		/** Times older rows came in above. */
		batches: 0,
		/** How long each stop at the loaded top took, in ms, and whether older rows ended it (or the hand gave up). */
		waits: [],
		/** Whether the loaded top was in view at all. */
		atTop: false,
		longest: 0,
		over50: 0,
		quiet: 0,
		stop: false,
	};
	window.watch = watch;
	const moved = bench.track();
	moved();
	let asked = 0;
	let went = 0;
	let quiet = 0;
	let way = 0;
	let turned = 0;
	let step = 0;
	let early = 0;
	let wheeled = 0;
	let before = 0;
	let second;
	let touched = 0;
	// Since the last rest: whether the list stood on its end (column-reverse), and whether older rows came in above. WebKit here runs on then by itself after a
	// wheel step, which real Safari doesn't (the judge, 2 January): such a jump is told apart.
	let reversed = false;
	let came = false;
	const scroller = () => [...document.querySelectorAll("[data-transcript-scroller]")].find((each) => each.clientHeight > 0);
	addEventListener(
		"wheel",
		(event) => {
			if (event.deltaY === 0) return;
			asked -= event.deltaY;
			step = Math.abs(event.deltaY);
			watch.asked += Math.abs(event.deltaY);
			quiet = 0;
			wheeled = performance.now();
			const now = Math.sign(-event.deltaY);
			if (now !== way) turned = performance.now();
			way = now;
			watch.quiet = 0;
		},
		{ passive: true, capture: true },
	);
	const settle = () => {
		const beyond = asked > 0 ? (went < 0 ? went : Math.max(0, went - asked)) : asked < 0 ? (went > 0 ? went : Math.min(0, went - asked)) : went;
		// One step further than asked may be a wheel the page hears of only now: it counts once the next rest still has it.
		if (way !== 0 && early === 0 && Math.abs(beyond) > 2 && Math.abs(beyond) <= step + 2) {
			early = beyond;
			asked = 0;
			went = beyond;
			return;
		}
		early = 0;
		if (Math.abs(beyond) > 2) watch.jumps.push({ by: Math.round(beyond), at: Math.round(performance.now()), rows: bench.rows, runaway: reversed && came });
		else watch.lost += Math.abs(asked - went);
		reversed = false;
		came = false;
		asked = 0;
		went = 0;
		way = 0;
	};
	watch.settle = settle;
	const rows = () => bench.units();
	const end = bench.eachFrame((at) => {
		if (watch.stop) return end();
		watch.frames += 1;
		if (before > 0) {
			watch.longest = Math.max(watch.longest, Math.round(at - before));
			if (at - before > 50) watch.over50 += 1;
		}
		before = at;
		const by = moved();
		if (by === undefined) watch.gone += 1;
		else {
			went += by;
			if (way !== 0 && performance.now() - turned > 500 && by * way < -2) watch.back = Math.max(watch.back, Math.abs(Math.round(by)));
			quiet = Math.abs(by) < 0.5 ? quiet + 1 : 0;
			if (quiet === 12) settle();
			// At the end, following, the list moves the rows as it should, and a wheel further down has nowhere to go.
			if (way <= 0 && bench.following) {
				asked = 0;
				went = 0;
			}
			watch.quiet = quiet;
		}
		const { px, written, words } = bench.uncoloured();
		if (words !== undefined && (px > 0 || written > 0)) {
			const last = watch.plain.at(-1);
			const what = `${written > 0 ? "being written" : "settled"}, ${words}`;
			// The same piece a few letters on is the same.
			if (last !== undefined && last.what.slice(0, 40) === what.slice(0, 40)) {
				last.frames += 1;
				last.px = Math.max(last.px, px + written);
				last.what = what;
			} else if (watch.plain.length < 60) watch.plain.push({ what, frames: 1, px: px + written, at: Math.round(performance.now()) });
		}
		if (px > 0) watch.bare += 1;
		watch.most = Math.max(watch.most, px);
		if (written > 0) watch.written += 1;
		watch.mostWritten = Math.max(watch.mostWritten, written);
		const { none, asleep } = bench.missing();
		if (none + asleep > 2) watch.empty += 1;
		watch.emptiest = Math.max(watch.emptiest, none + asleep);
		// The first row below the chat's upper edge: another one stands there as older rows come in.
		const all = rows();
		if (second !== undefined && all[1] !== second && second.isConnected) {
			watch.batches += 1;
			came = true;
		}
		const list = scroller();
		if (list !== undefined && getComputedStyle(list).flexDirection === "column-reverse") reversed = true;
		second = all[1];
		// At the loaded top: nothing above what is drawn, the chat going on there, and the hand still asking.
		const edge = all[0]?.dataset.rowKey === "edge" ? all[0] : undefined;
		const more = edge?.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge !== "start";
		const held = edge !== undefined && more && edge.getBoundingClientRect().top >= bench.area.top - 1;
		const asking = way > 0 && at - wheeled < 150;
		if (held) watch.atTop = true;
		if (held && asking && touched === 0) touched = at;
		else if (touched > 0 && (!held || !asking)) {
			watch.waits.push({ ms: Math.round(at - touched), ended: !held });
			touched = 0;
		}
	});
}

/** Ends the page's watch and answers what it wrote down. */
export function watched(page) {
	const webkit = page.context().browser()?.browserType().name() === "webkit";
	return page.evaluate((webkit) => {
		const { watch, bench } = window;
		watch.stop = true;
		watch.settle();
		watch.settle();
		const { settle: _, ...rest } = watch;
		return { ...rest, webkit, now: bench.now(), elements: bench.elements };
	}, webkit);
}

/** Waits until nothing moved for a while, or the list follows its end. */
export async function rest(page, longest = 10_000) {
	await page.waitForTimeout(250);
	await page.waitForFunction(() => window.watch.quiet >= 14 || window.bench.following, null, { timeout: longest }).catch(() => {});
}

/** Turns the wheel `times` times by `by` px, a step every `every` ms. */
export async function wheel(page, by, times, every = 16) {
	for (let n = 0; n < times; n++) {
		await page.mouse.wheel(0, by);
		await page.waitForTimeout(every);
	}
}
