/**
 * Where the season's player list is requested from. The default is the
 * normal public list, /{season}/api/afl/classic/v1/players.
 * NEW_SEASON_PLAYERS_PATH (an environment variable; see .env.example)
 * overrides it, for example with a soft-launch path such as
 * /2026/api/afl/classic/v1/teampicker/players.
 *
 * The setting may be a path or a full URL. It is normalised and then has
 * to pass every rule below, or the command stops with the rule's name.
 * Nothing here makes a request.
 */
import { assertPublicUrl } from "./http";

export const PLAYERS_PATH_ENV = "NEW_SEASON_PLAYERS_PATH";
export const DEFAULT_PLAYERS_PATH = "/{season}/api/afl/classic/v1/players";
export const PLAYERS_HOST = "www.supercoach.com.au";

/** Refused anywhere in the path (lower case, substring): a false refusal is harmless. */
export const CREDENTIAL_WORDS = [
  "subid",
  "subkey",
  "token",
  "key",
  "auth",
  "session",
  "cookie",
  "login",
  "password",
  "secret",
] as const;

export class PlayersPathError extends Error {
  rule: string;

  constructor(rule: string, detail: string) {
    super(`${PLAYERS_PATH_ENV} refused (rule: ${rule}): ${detail}`);
    this.name = "PlayersPathError";
    this.rule = rule;
  }
}

export interface PlayersSource {
  /** The full URL to request, {season} filled in. */
  url: string;
  /** The path as configured (lower case, {season} kept). */
  pathTemplate: string;
  /** True when NEW_SEASON_PLAYERS_PATH was set (a non-default source). */
  overridden: boolean;
}

/**
 * Normalises and validates a configured path or URL. Returns the path
 * template (lower case, with {season} if present). Throws PlayersPathError
 * naming the first rule broken.
 */
export function validatePlayersPath(setting: string): string {
  const raw = setting.trim();
  if (raw === "") throw new PlayersPathError("not empty", "the setting is empty.");

  // Checked on the raw text, before any URL parsing could normalise them away.
  if (raw.includes("\\")) throw new PlayersPathError("no backslashes", "the setting contains a backslash.");
  if (raw.includes("%")) {
    throw new PlayersPathError("no percent-encoded characters", "the setting contains a percent-encoded character (%).");
  }

  let rest: string;
  if (raw.startsWith("/")) {
    rest = raw;
  } else {
    const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(raw);
    if (!scheme) throw new PlayersPathError("a path or an https URL", `"${raw}" is neither a path starting with / nor a URL.`);
    if (scheme[1].toLowerCase() !== "https") throw new PlayersPathError("https only", `the scheme is ${scheme[1]}.`);

    const afterScheme = raw.slice(scheme[0].length);
    const slash = afterScheme.search(/[/?#]/);
    const authority = slash === -1 ? afterScheme : afterScheme.slice(0, slash);
    rest = slash === -1 ? "/" : afterScheme.slice(slash);

    if (authority.includes("@")) throw new PlayersPathError("no userinfo", "the URL has a user name or password (user:pass@).");
    if (/:\d*$/.test(authority)) throw new PlayersPathError("no port", "the URL names a port.");
    if (authority.toLowerCase() !== PLAYERS_HOST) {
      throw new PlayersPathError(`host exactly ${PLAYERS_HOST}`, `the host is "${authority}".`);
    }
  }

  if (rest.includes("?")) throw new PlayersPathError("no query string", "the setting has a query string (?).");
  if (rest.includes("#")) throw new PlayersPathError("no fragment", "the setting has a fragment (#).");

  const pathTemplate = rest.toLowerCase();

  const segments = pathTemplate.split("/").slice(1);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new PlayersPathError('no "." or ".." segments', "the path has a . or .. segment.");
  }
  if (pathTemplate.includes("..")) throw new PlayersPathError('no ".."', "the path contains ...");

  // Letters, digits, / _ - and the {season} placeholder only.
  const withoutPlaceholder = pathTemplate.replaceAll("{season}", "");
  const bad = withoutPlaceholder.match(/[^a-z0-9/_-]/);
  if (bad) {
    throw new PlayersPathError(
      "letters, digits, / _ - and {season} only",
      `the path contains "${bad[0]}".`,
    );
  }

  const word = CREDENTIAL_WORDS.find((candidate) => withoutPlaceholder.includes(candidate));
  if (word) throw new PlayersPathError("no credential-like words", `the path contains "${word}".`);

  return pathTemplate;
}

/** The player-list source for a season: the default path, or the validated override. */
export function resolvePlayersSource(season: number, setting: string | undefined): PlayersSource {
  const configured = setting !== undefined && setting.trim() !== "";
  const pathTemplate = configured ? validatePlayersPath(setting) : DEFAULT_PLAYERS_PATH;
  const url = `https://${PLAYERS_HOST}${pathTemplate.replaceAll("{season}", String(season))}`;

  // The HTTP client's own allow-list (http.ts), checked now rather than at request time.
  try {
    assertPublicUrl(url);
  } catch (error) {
    throw new PlayersPathError(
      "a public AFL SuperCoach API path (/YYYY/api/afl/classic/v1/...)",
      error instanceof Error ? error.message : String(error),
    );
  }

  return { url, pathTemplate, overridden: configured && pathTemplate !== DEFAULT_PLAYERS_PATH };
}

/** Four-digit years (2000-2099) in a path or file name, other than {season}. */
export function yearsIn(text: string): number[] {
  return [...new Set((text.match(/(?<!\d)20\d{2}(?!\d)/g) ?? []).map(Number))];
}
