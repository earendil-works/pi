// The Pi mark (`/v1/web`): p2's favicon (`apps/p2/public/icons/favicon.svg`), the pixel π in the brand colours, drawn
// inline (four cells square, crisp at any size); the chrome's app switcher (Home) and the coding app's start.

/** The Pi mark at `size` px; decorative (its control names it). */
export function PiMark({ size }: { readonly size: number }) {
	return (
		<svg
			aria-hidden="true"
			height={size}
			shapeRendering="crispEdges"
			viewBox="0 0 4 4"
			width={size}
			xmlns="http://www.w3.org/2000/svg"
		>
			<rect fill="rgb(228 138 122)" height="1" width="3" x="0" y="0" />
			<rect fill="rgb(228 138 122)" height="1" width="1" x="2" y="1" />
			<rect fill="rgb(79 142 179)" height="3" width="1" x="0" y="1" />
			<rect fill="rgb(79 142 179)" height="1" width="1" x="1" y="2" />
			<rect fill="rgb(234 182 93)" height="2" width="1" x="3" y="2" />
		</svg>
	);
}
