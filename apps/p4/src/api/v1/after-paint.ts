// Running something once what the page shows now has been painted (`/v1/web`): a navigation from a menu or a sheet
// that just closed waits for it, because a browser's back transition (Chrome on Android, Safari's swipe) shows a
// history entry as it was last painted, and the entry left must not be painted with the closed popup still on it.

/** A window's frames, as `afterPaint` uses them. */
export type PaintFrames = { requestAnimationFrame(callback: () => void): unknown };

/**
 * Runs `then` once the page's current state has been painted: after the next frame's paint (the second animation frame
 * from now, the first one running before that paint).
 */
export function afterPaint(frames: PaintFrames, then: () => void): void {
	frames.requestAnimationFrame(() => frames.requestAnimationFrame(then));
}
