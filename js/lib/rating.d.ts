// Types for js/lib/rating.js (the rating rules, plain JS - the app loads it as it is), for the
// accounts server's TypeScript (accounts/src/rating.ts). The shapes are the ones described at the
// top of rating.js.

declare namespace rating {
  /** One point of a player's rating history. */
  interface RatingPoint {
    /** The game's time (ISO 8601) - the same on every player's point for that game. */
    ts: string;
    /** The rating after it. */
    rating: number;
    delta: number;
    /** A game's move (counts as a game played); absent on a rating set by hand. */
    fromGame?: boolean;
    /** A reset (games played start over). */
    reset?: boolean;
  }

  interface RatingEntry {
    name: string;
    rating: number;
    /** Its own count: a history keeps only its last HISTORY_CAP points. */
    gamesPlayed: number;
    history: RatingPoint[];
  }

  /** The ratings, by player name (the app - any case) or id (the server - options.exact). */
  type RatingBook = Record<string, RatingEntry>;

  interface RatingGame {
    ts: string;
    /** The winning side. */
    winners: readonly string[];
    /** Everyone it beat (a free-for-all: several). */
    losers: readonly string[];
    /** A team game: the team wins and loses together. */
    team?: boolean;
    /** 🔁 Rotating Teams (with team): each player at their own speed. */
    rotating?: boolean;
    /** How much it counts (gameWeight, leagueMatchWeight); 1 = a rack. */
    weight?: number;
    manual?: false;
  }

  /** A rating set by hand, kept at its own moment in a replay. */
  interface ManualRating {
    ts: string;
    manual: true;
    name: string;
    rating: number;
    reset?: boolean;
  }

  type RatingEvent = RatingGame | ManualRating;

  /** One player's move in a game. */
  interface RatingChange {
    name: string;
    delta: number;
  }

  /** A move made into a book. */
  interface AppliedChange extends RatingChange {
    /** The book's key it landed on. */
    key: string;
    /** The rating after it. */
    rating: number;
  }

  interface RatingOptions {
    /** Keys are ids, matched exactly (not as names in any case). */
    exact?: boolean;
    /** The points a history keeps (default HISTORY_CAP). */
    historyCap?: number;
  }

  interface ReplayOptions extends RatingOptions {
    /** A book to start from instead of nothing (not changed). */
    ratings?: RatingBook;
  }

  interface ReplayResult {
    ratings: RatingBook;
    /** Every game rated, by its ts. */
    rated: Record<string, true>;
    /** Each rated game's moves, in time order. */
    games: Array<{ ts: string; changes: AppliedChange[] }>;
  }

  interface LeagueLike {
    format?: string;
  }

  interface LeagueMatchLike {
    scoreA?: number;
    scoreB?: number;
  }
}

declare const rating: {
  readonly DEFAULT_RATING: number;
  readonly PROVISIONAL_GAMES: number;
  readonly K_PROVISIONAL: number;
  readonly K_ESTABLISHED: number;
  readonly HISTORY_CAP: number;
  nameKey(name: unknown): string;
  capitalizeName(name: unknown): string;
  expectedScore(ratingA: number, ratingB: number): number;
  kFactor(gamesPlayed: number): number;
  /** 🛡 The share of a game's move a player gets: 1, or for a regular facing a newcomer rules.newcomerFloor (0.2)
   * rising to 1 as the opponent reaches PROVISIONAL_GAMES games (2026-12-08). */
  moveShare(gamesPlayed: number, opponentGames: number): number;
  /** The rules' one knob, read at every game - the tests of the app as it was set newcomerFloor to 1. */
  rules: { newcomerFloor: number };
  gameWeight(gameType: string, target?: number | null, unit?: string | null, typeUnit?: string | null): number;
  leagueMatchWeight(league: rating.LeagueLike | null | undefined, match: rating.LeagueMatchLike): number;
  findKey(book: rating.RatingBook, name: string, options?: rating.RatingOptions): string | null;
  entryFor(book: rating.RatingBook, name: string, options?: rating.RatingOptions): rating.RatingEntry;
  bump(book: rating.RatingBook, name: string, delta: number, ts: string, options?: rating.RatingOptions): rating.RatingEntry;
  applyChanges(book: rating.RatingBook, changes: readonly rating.RatingChange[], ts: string, options?: rating.RatingOptions): rating.AppliedChange[];
  pairK(book: rating.RatingBook, nameA: string, nameB: string, options?: rating.RatingOptions): number;
  pairwise(book: rating.RatingBook, winner: string, loser: string, weight?: number, options?: rating.RatingOptions): rating.RatingChange[];
  multiWay(book: rating.RatingBook, winners: readonly string[], losers: readonly string[], weight?: number, options?: rating.RatingOptions): rating.RatingChange[];
  team(book: rating.RatingBook, winners: readonly string[], losers: readonly string[], weight?: number, options?: rating.RatingOptions): rating.RatingChange[];
  rotatingTeams(book: rating.RatingBook, winners: readonly string[], losers: readonly string[], weight?: number, options?: rating.RatingOptions): rating.RatingChange[];
  gameChanges(book: rating.RatingBook, game: rating.RatingGame, options?: rating.RatingOptions): rating.RatingChange[];
  rateGame(book: rating.RatingBook, game: rating.RatingGame, options?: rating.RatingOptions): rating.AppliedChange[];
  setRating(book: rating.RatingBook, name: string, value: number, ts: string, options?: rating.RatingOptions): rating.RatingEntry;
  revertGame(book: rating.RatingBook, names: readonly string[], ts: string, options?: rating.RatingOptions): boolean;
  revertSince(book: rating.RatingBook, startMs: number): Record<string, rating.RatingPoint[]>;
  retract(book: rating.RatingBook, ts: string): Record<string, rating.RatingPoint[]>;
  consolidateCaseVariants(book: rating.RatingBook): { ratings: rating.RatingBook; changed: boolean };
  replay(events: readonly rating.RatingEvent[], options?: rating.ReplayOptions): rating.ReplayResult;
};

export = rating;
