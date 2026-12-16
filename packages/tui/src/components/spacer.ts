import type { Component } from "../tui.ts";

/**
 * Spacer component that renders empty lines
 */
export class Spacer implements Component {
	private lines: number;

	constructor(lines: number = 1) {
		this.lines = lines;
	}

	setLines(lines: number): void {
		this.lines = lines;
	}

	invalidate(): void {
		// No cached state to invalidate currently
	}

	private cached: readonly string[] = [];

	render(_width: number): readonly string[] {
		// As many rows as the loop this replaced pushed: none for zero, negative or NaN, rounded up otherwise.
		const count = this.lines > 0 ? Math.ceil(this.lines) : 0;
		// One array across frames, so the parent sees an unchanged child by identity.
		if (this.cached.length !== count) this.cached = new Array<string>(count).fill("");
		return this.cached;
	}
}
