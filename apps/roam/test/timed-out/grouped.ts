// What the two files of a grouped run share (`grouped-first.tsx`, `grouped-next.tsx`): one module, as their process is.

export const grouped: {
	/** The first file's cases that went on past their wait. */
	readonly went: string[];
	/** Lets B go on (set while B waits). */
	letB?: () => void;
	/** How C's wait it didn't await ended. */
	left?: Promise<string>;
} = { went: [] };
