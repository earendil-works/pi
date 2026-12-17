// The model providers' marks (`ProviderMark`, contract.web.ts): a logo from `provider-logos.ts` (models.dev's, MIT, in
// the text colour), Radius's symbol (elanor.earendil.com/brand, the page's four logo tokens), OpenRouter's glyph (its
// brand page's `glyph-grape.svg`, its cloud colourway on dark), else the first letter of the provider's name in the
// same box. Sized by `size`, else by the place's `--provider-mark-size`. Each built-in kind's icon (`providerIcon`,
// web.tsx) is its mark at the icon size, so the add sheet, the make sheet, the provider's page and Global's lists show
// it; a type with no logo keeps the model providers' brain icon there.

import { NeurologyIcon } from "@earendil-works/p4/v1/web";
import type { ComponentType, CSSProperties } from "react";
import type { ProviderMarkProps } from "./contract.web.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { LOGOS } from "./provider-logos.ts";
import styles from "./provider-marks.module.css";

/** The mark of provider type `providerType` (see the file's head). */
export function ProviderMarkView({ providerType, name, labelled, size }: ProviderMarkProps) {
	const named = name ?? BUILT_IN_PROVIDERS.find((provider) => provider.providerType === providerType)?.name;
	// Read out only when asked and named; else hidden, its name beside it.
	const label = labelled === true ? named : undefined;
	const shared = {
		"data-provider-mark": providerType,
		style: size === undefined ? undefined : ({ "--provider-mark-size": size } as CSSProperties),
	};
	if (providerType === "radius")
		return (
			<svg
				{...shared}
				aria-hidden={label === undefined}
				aria-label={label}
				className={styles.mark}
				role="img"
				viewBox="0 0 560 560"
			>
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
	if (providerType === "openrouter")
		return (
			<svg
				{...shared}
				aria-hidden={label === undefined}
				aria-label={label}
				className={`${styles.mark} ${styles.openrouter}`}
				role="img"
				viewBox="0 0 1024 730"
			>
				<path
					className={styles.grape}
					d="M795.893 0C915.776 0 1012.95 97.9963 1012.95 218.88C1012.95 339.764 915.776 437.76 795.893 437.76L1011.2 654.869C1038.55 682.447 1019.18 729.6 980.504 729.6H361.77C161.97 729.6 0 566.273 0 364.8C0 163.327 161.97 0 361.77 0L795.893 0ZM361.77 145.92C241.89 145.92 144.708 243.916 144.708 364.8C144.708 485.684 241.89 583.68 361.77 583.68C481.649 583.68 578.831 485.684 578.831 364.8C578.831 243.916 481.649 145.92 361.77 145.92Z"
				/>
			</svg>
		);
	const logo = LOGOS[providerType];
	if (logo !== undefined)
		return (
			<svg
				{...shared}
				aria-hidden={label === undefined}
				aria-label={label}
				className={styles.mark}
				role="img"
				viewBox={logo.viewBox}
			>
				{logo.paths.map((d) => (
					<path d={d} key={d} />
				))}
			</svg>
		);
	return (
		<span
			{...shared}
			aria-hidden={label === undefined}
			aria-label={label}
			className={`${styles.mark} ${styles.letter}`}
			role="img"
		>
			{(named ?? providerType).slice(0, 1).toUpperCase()}
		</span>
	);
}

/**
 * Built-in provider type `providerType`'s kind icon: its mark at the icon size (where the place sizes its icons, at
 * theirs), the brain icon for a type with no logo. Made once per kind, as the facet registers its page.
 */
export function providerIcon(providerType: string): ComponentType {
	if (providerType !== "radius" && providerType !== "openrouter" && LOGOS[providerType] === undefined)
		return NeurologyIcon;
	const Icon = () => <ProviderMarkView providerType={providerType} />;
	Icon.displayName = `ProviderIcon(${providerType})`;
	return Icon;
}
