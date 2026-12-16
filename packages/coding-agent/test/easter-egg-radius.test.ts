import { describe, expect, it } from "vitest";
import {
	RADIUS_DURATION,
	RADIUS_FEATURES,
	RADIUS_RAINBOW,
	type RadiusColors,
	radiusCaptions,
	radiusFrame,
} from "../src/modes/interactive/components/easter-egg-radius.ts";

const colors: RadiusColors = {
	coral: [228, 138, 122],
	blue: [79, 142, 179],
	yellow: [234, 182, 93],
	teal: [120, 190, 196],
};

/** Cell (column, row) of the 4 x 4 logo that a prism's outline centers on, from model space. */
function cellOf(outline: ReadonlyArray<readonly [number, number]>): string {
	const xs = outline.map(([x]) => x);
	const ys = outline.map(([, y]) => y);
	const column = Math.floor((Math.min(...xs) + Math.max(...xs)) / 2 + 2);
	const row = Math.floor((Math.min(...ys) + Math.max(...ys)) / 2 + 2);
	return `${column},${row}`;
}

describe("radiusFrame", () => {
	it("starts as the pi logo: ten one-cell blocks in its cells, face on", () => {
		const frame = radiusFrame(0, colors);
		expect(frame.yaw).toBeCloseTo(0, 9);
		expect(frame.pitch).toBeCloseTo(0, 9);
		expect(frame.prisms.every((prism) => prism.z === 0)).toBe(true);
		const cells = frame.prisms.map((prism) => cellOf(prism.outline)).sort();
		// "ccc.", "b.c.", "bb.y", "b..y"
		expect(cells).toEqual(["0,0", "0,1", "0,2", "0,3", "1,0", "1,2", "2,0", "2,1", "3,2", "3,3"].sort());
	});

	it("never shows more than ten blocks' worth of pieces", () => {
		for (let time = 0; time <= 18; time += 0.05) {
			const frame = radiusFrame(time, colors);
			// The blue and yellow blocks overlapping show as three bands; otherwise one prism per block.
			expect(frame.prisms.length).toBeLessThanOrEqual(11);
			expect(frame.prisms.length).toBeGreaterThanOrEqual(8);
		}
	});

	it("ends as the Radius logo in color: bars, swoop and leg, face on", () => {
		const frame = radiusFrame(18, colors);
		expect(frame.yaw).toBeCloseTo(0, 9);
		expect(frame.pitch).toBeCloseTo(0, 9);
		expect(frame.prisms).toHaveLength(8);
		for (const prism of frame.prisms) expect(prism.z).toBeCloseTo(0, 9);
		const count = (color: readonly [number, number, number]) =>
			frame.prisms.filter((prism) => prism.color === color).length;
		expect([count(colors.blue), count(colors.coral), count(colors.teal), count(colors.yellow)]).toEqual([3, 3, 1, 1]);
		// The swoop reaches from the coral bar (x = 1.5 at angle 0) around to the blue bar (y = 1.5 at 90 degrees).
		const points = frame.prisms.flatMap((prism) => prism.outline);
		const extent = (pick: (point: readonly [number, number]) => number) => [
			Math.min(...points.map(pick)),
			Math.max(...points.map(pick)),
		];
		expect(extent(([x]) => x)[0]).toBeCloseTo(-2, 9);
		expect(extent(([x]) => x)[1]).toBeCloseTo(2, 9);
		expect(extent(([, y]) => y)[0]).toBeCloseTo(-2, 9);
		expect(extent(([, y]) => y)[1]).toBeCloseTo(2, 9);
	});

	it("bends the turquoise block into the swoop where the three blocks met, without moving it", () => {
		const teal = (time: number) => radiusFrame(time, colors).prisms.find((prism) => prism.color === colors.teal)!;
		// The area centroid, by the shoelace formula.
		const center = (outline: ReadonlyArray<readonly [number, number]>) => {
			let area = 0;
			let x = 0;
			let y = 0;
			for (let i = 0; i < outline.length; i++) {
				const [xa, ya] = outline[i]!;
				const [xb, yb] = outline[(i + 1) % outline.length]!;
				const cross = xa * yb - xb * ya;
				area += cross;
				x += (xa + xb) * cross;
				y += (ya + yb) * cross;
			}
			return [x / (3 * area), y / (3 * area)];
		};
		// Just after the blocks have met (5.83 s), and once the block has bent into the swoop's first wedge (6.26 s).
		const met = center(teal(5.86).outline);
		const bent = center(teal(6.25).outline);
		expect(Math.hypot(bent[0]! - met[0]!, bent[1]! - met[1]!)).toBeLessThan(0.05);
	});

	it("tilts to a still three-quarter view while the blocks move", () => {
		// The tilt ends at 1.79 s, the blocks start moving at 1.88 s and finish at 3.85 s.
		const start = radiusFrame(1.85, colors);
		const end = radiusFrame(3.8, colors);
		expect(start.yaw).toBeCloseTo(-0.5, 9);
		expect(start.pitch).toBeCloseTo(0.62, 9);
		expect(end.yaw).toBe(start.yaw);
		expect(end.pitch).toBe(start.pitch);
	});
});

describe("radiusCaptions", () => {
	/** Seconds at which a caption kind first shows, sampled every 10 ms. */
	function firstShown(kind: string, signUp: boolean): number {
		for (let time = 0; time < 30; time += 0.01) {
			if (radiusCaptions(time, signUp).some((caption) => caption.kind === kind)) return time;
		}
		return Infinity;
	}

	it("shows the title as the morph finishes", () => {
		const title = firstShown("title", true);
		expect(title).toBeGreaterThan(RADIUS_DURATION - 2);
		expect(title).toBeLessThan(RADIUS_DURATION);
	});

	it("shows the hint to leave only after every other caption", () => {
		for (const signUp of [true, false]) {
			const hint = firstShown("hint", signUp);
			for (const kind of ["title", "feature"]) expect(firstShown(kind, signUp)).toBeLessThan(hint);
		}
		expect(firstShown("sign-up", true)).toBeLessThan(firstShown("hint", true));
	});

	it("offers sign-up only when asked to", () => {
		expect(firstShown("sign-up", false)).toBe(Infinity);
		expect(firstShown("sign-up", true)).toBeLessThan(Infinity);
	});

	it("has the rainbow text in a feature", () => {
		expect(RADIUS_FEATURES.some((feature) => feature.includes(RADIUS_RAINBOW))).toBe(true);
	});

	it("holds longer features longer", () => {
		const shown = (text: string) => {
			let total = 0;
			for (let time = 0; time < 60; time += 0.01) {
				const feature = radiusCaptions(time, true).find((caption) => caption.kind === "feature");
				if (feature?.kind === "feature" && feature.text === text) total += 0.01;
			}
			return total;
		};
		expect(shown(RADIUS_FEATURES[0]!)).toBeGreaterThan(shown("Usage analytics") + 3);
		expect(shown("Usage analytics")).toBeGreaterThan(3);
	});

	it("cycles through every feature in order, one at a time", () => {
		const seen: string[] = [];
		for (let time = 0; time < 120; time += 0.05) {
			const features = radiusCaptions(time, true).filter((caption) => caption.kind === "feature");
			expect(features.length).toBeLessThanOrEqual(1);
			const text = features[0]?.kind === "feature" ? features[0].text : undefined;
			if (text && seen[seen.length - 1] !== text) seen.push(text);
		}
		expect(seen.slice(0, RADIUS_FEATURES.length)).toEqual(RADIUS_FEATURES);
		expect(seen[RADIUS_FEATURES.length]).toBe(RADIUS_FEATURES[0]);
	});
});
