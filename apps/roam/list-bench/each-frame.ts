// Looks at each frame as it was painted: right after it, in the first task behind it. In `requestAnimationFrame` itself what the frame still
// changes (rows drawn, code coloured) would count as shown, and reading would force a layout the frame does anyway.

/** Calls `look` after each frame, with the frame's time, until the answer is called. */
export function eachFrame(look: (at: number) => void): () => void {
	let on = true;
	let at = 0;
	const { port1, port2 } = new MessageChannel();
	port1.onmessage = () => {
		if (on) look(at);
	};
	const frame = (now: number) => {
		if (!on) return;
		at = now;
		port2.postMessage(undefined);
		requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);
	return () => {
		on = false;
		port1.close();
	};
}
