// Radius's symbol (elanor.earendil.com/brand), in the page's four logo tokens: the icon of the Radius connection
// (`RadiusAccount`) and of Radius's models provider (`RadiusModels`), and the `RadiusMark` token (for pi-ai's built-in
// `radius` type), so every page drawing these kinds' icons or a provider mark (the providers' `ProviderMark`) draws
// Radius's own symbol, which only this plugin supplies.

import styles from "./radius-symbol.module.css";

/** Radius's symbol, decorative (its name stands beside it), at the place's provider mark size, else the icon size. */
export function RadiusSymbol() {
	return (
		<svg aria-hidden="true" className={styles.symbol} data-radius-symbol="" viewBox="0 0 560 560">
			<path
				className={styles.yellow}
				d="M560 461.005L461.005 560L333.019 432.014C372.288 406.005 406.005 372.288 432.014 333.019L560 461.005Z"
			/>
			<path className={styles.blue} d="M140 560H0V140H140V560Z" />
			<path className={styles.coral} d="M560 0V140H140V0H560Z" />
			<path
				className={styles.cyan}
				d="M490 140C490 333.3 333.3 490 140 490V350C255.98 350 350 255.98 350 140H490Z"
			/>
		</svg>
	);
}
