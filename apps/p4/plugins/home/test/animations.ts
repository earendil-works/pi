// Web Animations for home's page stand-ins: jsdom has none, and home's motion animates through them. Each animation
// is done at once (its `finished` resolved), so a motion's awaits go on as with reduced motion. Set in the page's
// window after it opened (each page stand-in has a window of its own).

/** Gives the page's elements an `animate` whose animations are done at once. */
export function animationsDoneAtOnce(): void {
	Element.prototype.animate = function animate(this: Element) {
		const done: Pick<Animation, "finished" | "cancel" | "effect"> = {
			get finished() {
				return Promise.resolve(animation);
			},
			cancel: () => undefined,
			effect: null,
		};
		// SAFETY: home's motion reads only `finished`, `cancel` and `effect` of an animation.
		const animation = done as Animation;
		return animation;
	};
}
