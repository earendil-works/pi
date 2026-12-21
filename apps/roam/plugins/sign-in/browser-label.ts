// A sign-in's label for a browser, read once from the sign-in request's `User-Agent` ("Chrome · Android").
// Product names only, so it needs no translation. A display name: nothing decides by it.

/** The browsers a `User-Agent` names, the first that matches (Edge and Opera also say Chrome; Chrome says Safari). */
const BROWSERS: readonly (readonly [RegExp, string])[] = [
	[/\bEdg(e|A|iOS)?\//, "Edge"],
	[/\bOPR\/|\bOpera\b/, "Opera"],
	[/\bSamsungBrowser\//, "Samsung Internet"],
	[/\bFirefox\/|\bFxiOS\//, "Firefox"],
	[/\bCriOS\/|\bChrome\//, "Chrome"],
	[/\bSafari\//, "Safari"],
];

/** The systems a `User-Agent` names, the first that matches (Android says Linux; an iPhone says Mac OS X). */
const SYSTEMS: readonly (readonly [RegExp, string])[] = [
	[/\bAndroid\b/, "Android"],
	[/\biPhone\b/, "iPhone"],
	[/\biPad\b/, "iPad"],
	[/\bCrOS\b/, "ChromeOS"],
	[/\bMac OS X\b|\bMacintosh\b/, "Mac"],
	[/\bWindows\b/, "Windows"],
	[/\bLinux\b/, "Linux"],
];

/** The label of a sign-in made by a browser sending `userAgent` (none: the header was missing); `""` naming neither. */
export function browserLabel(userAgent: string | null): string {
	const named = [BROWSERS, SYSTEMS]
		.map((names) => (userAgent === null ? undefined : names.find(([pattern]) => pattern.test(userAgent))?.[1]))
		.filter((name) => name !== undefined);
	return named.join(" · ");
}
