// A small seeded random number generator for the random tests (mulberry32): the same seed gives the same commits, so
// a failure names its seed to replay; its numbers are spread evenly over [0, 1) at every bit, unlike a linear
// congruential generator's low bits.

/** The generator of seed `seed`: each call a number in [0, 1). */
export function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
