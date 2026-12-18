// The Share chip's glyph (`session-here.tsx`): a person whose shoulders are a half circle, the head's circle resting
// on them, standing on a line with a plus in a gap at its middle. In strokes (`STROKE` thick: 1.5px as the chip draws
// it, as the composer footer's other icons are). Its box is the glyph with a little room around it (none may fall on
// its edge, where the frame would shave it), so the chip sizes it by its box's height. Decorative, as Elanor's
// icons are unnamed: the chip names itself.

/** The lines' width in the glyph's units: 1.5px, as the location icon's, where the chip draws the glyph 17.2px tall. */
const STROKE = 78;

/** The head: its circle's bottom on the shoulders' top. */
const HEAD = { cx: 480, cy: -670, r: 155 } as const;

/**
 * The shoulders and the ground: from the gap's left end along the ground to the left foot, the half circle over to the
 * right foot (its top the head's bottom, -515), back along the ground to the gap's right end. The gap is 545 wide: the
 * plus and 100 units clear of it each side.
 */
const BODY = "M207.5-167.5H132.5A347.5 347.5 0 0 1 827.5-167.5H752.5";

/** The plus in the gap, centred on the ground: two bars, square ended, 345 long. */
const PLUS = "M480-340V5M307.5-167.5H652.5";

/** The glyph (see the file's head), sized by its container (the chip's `.hereGlyph`). */
export function ShareGlyph() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			focusable="false"
			stroke="currentColor"
			strokeWidth={STROKE}
			viewBox="63 -876 834 897"
			xmlns="http://www.w3.org/2000/svg"
		>
			<circle cx={HEAD.cx} cy={HEAD.cy} r={HEAD.r} />
			<path d={BODY} strokeLinecap="butt" strokeLinejoin="miter" />
			<path d={PLUS} strokeLinecap="butt" />
		</svg>
	);
}
