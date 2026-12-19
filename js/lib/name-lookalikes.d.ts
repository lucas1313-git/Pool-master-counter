// Types for js/lib/name-lookalikes.js (look-alike and near player names, plain JS - the pages load it as it is), for the
// accounts server's TypeScript (accounts/src/name-lookalikes.ts). What each one does is said at the top of the file.

declare namespace nameLookalikes {
  interface Api {
    /** What a name looks like: NFKC, look-alike letters folded into Latin, lower case, invisible marks gone. */
    skeleton(name: string): string;
    /** The first word mixing Latin letters with Cyrillic or Greek ones, or null. */
    mixedScriptWord(name: string): string | null;
    /** The same skeleton, not the same name (nameKey). */
    looksAlike(a: string, b: string): boolean;
    /** The skeleton without accents, spaces, hyphens, apostrophes and dots. */
    nearKey(name: string): string;
    /** The same nearKey, not the same name. */
    isNear(a: string, b: string): boolean;
    /** The first of `names` near this one, or null. */
    nearest(name: string, names: readonly string[]): string | null;
    /** The first of `names` that looks like this one, or null. */
    lookalikeOf(name: string, names: readonly string[]): string | null;
    /** A name folded the way js/lib/rating.js nameKey folds it. */
    nameKey(name: string): string;
  }
}

declare const nameLookalikes: nameLookalikes.Api;
export = nameLookalikes;
