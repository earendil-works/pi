// Spacing of a value that may be Latin or Chinese (a name, a title, a place) beside Chinese text, for every catalog.

/** A Latin letter or digit: the glossary sets it apart from Chinese by a half-width space ("Spacing"). */
const LATIN = /[\p{Script=Latin}\p{Nd}]/u;

/** `value` after Chinese words: a half-width space before it where it starts Latin. */
export const afterHan = (value: string) => (LATIN.test(value.at(0) ?? "") ? ` ${value}` : value);

/** `value` before Chinese words: a half-width space after it where it ends Latin. */
export const beforeHan = (value: string) => (LATIN.test(value.at(-1) ?? "") ? `${value} ` : value);

/** `value` between Chinese words: a half-width space on each side where it meets them Latin. */
export const spaced = (value: string) => beforeHan(afterHan(value));
