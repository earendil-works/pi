// The tour's motion read in code: Elanor's fade (`fadeMs`, the page's `--semantic-transition-fade-duration`), and
// whether the person asked for reduced motion. Timings around Home's squares and flight are Home's components' own.

/** Elanor's fade duration in milliseconds, read from the page's tokens when a motion starts (none loaded: 0). */
export function fadeMs(): number {
	const value = getComputedStyle(document.documentElement)
		.getPropertyValue("--semantic-transition-fade-duration")
		.trim();
	// Trust boundary: a CSS value, in `ms` or `s`.
	const amount = Number.parseFloat(value);
	if (!Number.isFinite(amount)) return 0;
	return value.endsWith("ms") ? amount : amount * 1000;
}

/** Whether the person asked for reduced motion (read when a motion starts, so a change applies to the next one). */
export function reducedMotion(): boolean {
	return matchMedia("(prefers-reduced-motion: reduce)").matches;
}
