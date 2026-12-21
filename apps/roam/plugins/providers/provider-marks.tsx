// The model providers' marks (`ProviderMark`, contract.web.ts), by the provider thing's kind: a built-in kind's logo
// from `provider-logos.ts` (models.dev's, MIT, in the text colour) or OpenRouter's glyph (its brand page's
// `glyph-grape.svg`, its cloud colourway on dark); the built-in `radius` type Radius's symbol as the Radius plugin
// offers it (`RadiusMark`); another plugin's kind its own icon (as its plugin registered it: no plugin draws another's
// brand, Radius's symbol is the Radius plugin's); else the first letter of the provider's name in the same box. Sized
// by `size`, else by the place's `--provider-mark-size`. Each built-in kind's icon (`providerIcon`, web.tsx) is its mark
// at the icon size, so the add sheet, the make sheet, the provider's page and Global's lists show it; every built-in
// type but `radius` has a logo, and `radius` keeps the model providers' brain icon there while the Radius plugin is off.

import type { KindName } from "@earendil-works/pi-roam/v1";
import { NeurologyIcon, useComponent, useKindIcon } from "@earendil-works/pi-roam/v1/web";
import { RadiusMark } from "@earendil-works/pi-roam/v1/web/radius";
import type { ComponentType, CSSProperties } from "react";
import { builtInKindOf, builtInModelProviders, CompatibleKind } from "./contract.ts";
import type { ProviderMarkProps } from "./contract.web.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { LOGOS } from "./provider-logos.ts";
import styles from "./provider-marks.module.css";

/**
 * The mark of a provider thing of kind `kind` (see the file's head); `icon`: as the kind's icon (`providerIcon`), its
 * logo optically balanced with the icons beside it in lists and headers (provider-marks.module.css).
 */
export function ProviderMarkView({
	kind,
	name,
	labelled,
	size,
	icon,
}: ProviderMarkProps & { readonly icon?: boolean }) {
	const iconOf = useKindIcon();
	const Radius = useComponent(RadiusMark);
	const builtIn = BUILT_IN_OF_KIND.get(kind);
	const named = name ?? builtIn?.name;
	// Read out only when asked and named; else hidden, its name beside it.
	const label = labelled === true ? named : undefined;
	const shared = {
		"data-provider-mark": builtIn?.providerType ?? kind,
		"data-provider-icon": icon === true ? "" : undefined,
		style: size === undefined ? undefined : ({ "--provider-mark-size": size } as CSSProperties),
	};
	if (builtIn?.providerType === "openrouter")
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
	const logo = builtIn === undefined ? undefined : LOGOS[builtIn.providerType];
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
				{logo.paths.map((path) =>
					typeof path === "string" ? (
						<path d={path} key={path} />
					) : (
						<path d={path.d} key={path.d} opacity={path.opacity} />
					),
				)}
			</svg>
		);
	const Icon =
		builtIn?.providerType === RADIUS
			? Radius
			: builtIn === undefined && kind !== CompatibleKind.name
				? iconOf(kind)
				: undefined;
	if (Icon !== undefined)
		return (
			<span
				{...shared}
				aria-hidden={label === undefined}
				aria-label={label}
				className={`${styles.mark} ${styles.icon}`}
				role="img"
			>
				<Icon />
			</span>
		);
	return (
		<span
			{...shared}
			aria-hidden={label === undefined}
			aria-label={label}
			className={`${styles.mark} ${styles.letter}`}
			role="img"
		>
			{(named ?? kind).slice(0, 1).toUpperCase()}
		</span>
	);
}

/** Each built-in kind's entry of `BUILT_IN_PROVIDERS`, by the kind's name. */
const BUILT_IN_OF_KIND: ReadonlyMap<KindName, (typeof BUILT_IN_PROVIDERS)[number]> = new Map(
	builtInModelProviders().map((Kind, at) => [Kind.name, BUILT_IN_PROVIDERS[at]!]),
);

/**
 * Built-in provider type `providerType`'s kind icon: its mark at the icon size (where the place sizes its icons, at
 * theirs), the brain icon for a type with no logo (`radius`: while the Radius plugin is off). Made once per kind, as the facet registers its page.
 */
export function providerIcon(providerType: string): ComponentType {
	const kind = builtInKindOf(providerType)?.name;
	if (kind === undefined) return NeurologyIcon;
	if (providerType === RADIUS) return RadiusIcon;
	if (providerType !== "openrouter" && LOGOS[providerType] === undefined) return NeurologyIcon;
	const Icon = () => <ProviderMarkView icon kind={kind} />;
	Icon.displayName = `ProviderIcon(${providerType})`;
	return Icon;
}

/** pi-ai's built-in Radius provider type, whose mark is the Radius plugin's `RadiusMark`. */
const RADIUS = "radius";

/** The built-in `radius` type's kind. */
const RADIUS_KIND = builtInKindOf(RADIUS)?.name;

/** The built-in `radius` type's kind icon: its mark (Radius's symbol), the brain icon while the Radius plugin is off. */
function RadiusIcon() {
	const Radius = useComponent(RadiusMark);
	return Radius === undefined || RADIUS_KIND === undefined ? (
		<NeurologyIcon />
	) : (
		<ProviderMarkView icon kind={RADIUS_KIND} />
	);
}
