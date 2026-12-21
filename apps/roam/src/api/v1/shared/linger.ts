// Which contracts' page references never linger (`plugin(name).remote(short, declaration, { linger: false })`, target
// §18's `useHeld`, page.md "Holds"): holding one means something (a session's presence: holding it counts the reader
// in), so a reference no component uses any more is given back at the turn's end, not kept `HELD_LINGER_MS` for a
// return. Read by the page's held store. No imports: `plugin()` runs while `/v1` is still loading.

/** The contracts declared with `linger: false`. */
const unlingering = new WeakSet<object>();

/** Declares `contract`'s page references as never lingering. */
export function neverLingers(contract: object): void {
	unlingering.add(contract);
}

/** Whether a page reference of `contract` lingers once no component uses it. */
export function lingers(contract: object): boolean {
	return !unlingering.has(contract);
}
