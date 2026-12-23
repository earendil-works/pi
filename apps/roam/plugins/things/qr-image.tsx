// `QrCode { text, label }` (this plugin's contract): `text` as a QR code a phone scans, dark on light in every theme (scanners read
// a dark code on a light ground), in its quiet zone of 4 modules; `label` names it for a screen reader. The invite
// sheet shows its link with it.

import { qrCode } from "@earendil-works/pi-roam/v1/web/kit";
import { useMemo } from "react";
import styles from "./qr-image.module.css";

/** `QrCode`'s implementation (see the file's head). */
export function QrImage({ text, label }: { readonly text: string; readonly label: string }) {
	const modules = useMemo(() => qrCode({ text }), [text]);
	const size = modules.length + 8;
	const path = modules
		.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : [])))
		.join("");
	return (
		<svg
			aria-label={label}
			className={styles.qr}
			data-things-qr=""
			role="img"
			shapeRendering="crispEdges"
			viewBox={`0 0 ${size} ${size}`}
		>
			<path d={path} />
		</svg>
	);
}
