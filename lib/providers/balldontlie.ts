/**
 * balldontlie adapters (spec 6.1) for NBA, NFL, NHL, MLB and EPL.
 *
 * Written against the vendor docs (docs.balldontlie.io and the per-league
 * subdomains) as read in Dec 2026. Items marked UNVERIFIED could not be
 * confirmed from the docs and must be checked against the live API before
 * relying on them (see docs/balldontlie-checks.md).
 *
 * IDs are namespaced by sport ("nba:123") so that game- and player-level
 * calls can be routed to the right league API without extra arguments.
 */
import type { StatType } from "@/config/game";
import { gameDayFor } from "@/lib/gameday";
import { normaliseFeed, type PropLine } from "@/lib/lines";
import type {
  Game,
  GameOdds,
  PastGame,
  GameStatus,
  GameStatusKind,
  InjuryEntry,
  InjuryStatus,
  OddsProvider,
  Player,
  PlayerStatResult,
  PropPlayer,
  Sport,
  StatsProvider,
  Team,
  TeamRecord,
} from "./types";
import { ProviderError } from "./types";

const BASE = "https://api.balldontlie.io";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface LeagueApi {
  label: string;
  games: string; // list endpoint
  gameById: (id: string) => { path: string; params?: Record<string, string | string[]> };
  gameIdParam: string; // "game_ids[]" or "match_ids[]"
  players: string;
  injuries: string;
  standings: string;
  odds: string;
  props: string;
  propsGameParam: string;
  propTypes: Partial<Record<StatType, string[]>>;
}

const LEAGUES: Record<Sport, LeagueApi> = {
  nba: {
    label: "NBA",
    games: "/v1/games",
    gameById: (id) => ({ path: `/v1/games/${id}` }),
    gameIdParam: "game_ids[]",
    players: "/v1/players/active",
    injuries: "/v1/player_injuries",
    standings: "/v1/standings",
    odds: "/v2/odds",
    props: "/v2/odds/player_props",
    propsGameParam: "game_id",
    propTypes: {
      points: ["points"],
      rebounds: ["rebounds"],
      assists: ["assists"],
      threes_made: ["threes"],
      pra: ["points_rebounds_assists"],
    },
  },
  nfl: {
    label: "NFL",
    games: "/nfl/v1/games",
    gameById: (id) => ({ path: `/nfl/v1/games/${id}` }),
    gameIdParam: "game_ids[]",
    players: "/nfl/v1/players/active",
    injuries: "/nfl/v1/player_injuries",
    standings: "/nfl/v1/standings",
    odds: "/nfl/v1/odds",
    props: "/nfl/v1/odds/player_props",
    propsGameParam: "game_id",
    propTypes: {
      passing_yards: ["passing_yards"],
      rushing_yards: ["rushing_yards"],
      receiving_yards: ["receiving_yards"],
      receptions: ["receptions"],
    },
  },
  nhl: {
    label: "NHL",
    games: "/nhl/v1/games",
    gameById: (id) => ({ path: "/nhl/v1/games", params: { "game_ids[]": [id] } }),
    gameIdParam: "game_ids[]",
    players: "/nhl/v1/players",
    injuries: "/nhl/v1/player_injuries",
    standings: "/nhl/v1/standings",
    odds: "/nhl/v1/odds",
    props: "/nhl/v1/odds/player_props",
    propsGameParam: "game_id",
    propTypes: { shots_on_goal: ["shots_on_goal"], goalie_saves: ["saves"] },
  },
  mlb: {
    label: "MLB",
    games: "/mlb/v1/games",
    gameById: (id) => ({ path: `/mlb/v1/games/${id}` }),
    gameIdParam: "game_ids[]",
    players: "/mlb/v1/players/active",
    injuries: "/mlb/v1/player_injuries",
    standings: "/mlb/v1/standings",
    // UNVERIFIED: MLB odds/props paths and prop_type names are not in the docs we could read.
    odds: "/mlb/v1/odds",
    props: "/mlb/v1/odds/player_props",
    propsGameParam: "game_id",
    propTypes: { pitcher_strikeouts: ["pitcher_strikeouts", "strikeouts"], total_bases: ["total_bases"] },
  },
  soccer: {
    label: "EPL",
    games: "/epl/v2/matches",
    gameById: (id) => ({ path: `/epl/v2/matches/${id}` }), // UNVERIFIED: single-match path
    gameIdParam: "match_ids[]",
    players: "/epl/v2/rosters",
    injuries: "/epl/v2/player_injuries",
    standings: "/epl/v2/standings",
    odds: "/epl/v2/odds",
    props: "/epl/v2/odds/player_props",
    propsGameParam: "match_id",
    propTypes: { shots: ["shots"], shots_on_target: ["shots_on_target"] },
  },
};

// ---------------------------------------------------------------------------
// IDs and helpers

export const ns = (sport: Sport, id: string | number) => `${sport}:${id}`;
export function splitId(id: string): { sport: Sport; raw: string } {
  const i = id.indexOf(":");
  if (i < 0) throw new ProviderError("balldontlie", `id without sport namespace: ${id}`);
  return { sport: id.slice(0, i) as Sport, raw: id.slice(i + 1) };
}

export function mapStatus(state: string | undefined | null): GameStatusKind {
  switch ((state ?? "").toLowerCase()) {
    case "in_progress":
      return "in_progress";
    case "final":
      return "final";
    case "postponed":
      return "postponed";
    case "suspended":
      return "suspended";
    case "canceled":
    case "cancelled":
    case "abandoned":
      return "cancelled";
    default:
      return "scheduled"; // scheduled, delayed, unknown
  }
}

export function mapInjury(status: string | undefined | null): InjuryStatus {
  const s = (status ?? "").toLowerCase();
  if (s.includes("out") || s.includes("injured reserve") || s === "ir" || s.includes("suspend")) return "out";
  if (s.includes("doubt")) return "doubtful";
  if (s.includes("question") || s === "gtd" || s.includes("game time")) return "questionable";
  if (s.includes("probable")) return "probable";
  if (s.includes("day")) return "day_to_day";
  return "unknown";
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Season label for standings/stats queries. */
export function seasonFor(sport: Sport, date: Date): number {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1;
  if (sport === "mlb") return y;
  return m >= 8 ? y : y - 1; // NBA/NFL/NHL/EPL seasons start in late summer/autumn
}

function mmssToMinutes(v: unknown): number {
  if (v == null) return 0;
  const s = String(v);
  if (s.includes(":")) {
    const [m, sec] = s.split(":").map(Number);
    return (m || 0) + (sec || 0) / 60;
  }
  return Number(s) || 0;
}

// ---------------------------------------------------------------------------
// HTTP

export interface BalldontlieOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

/**
 * Space requests to stay under the plan's per-minute limit (GOAT: 600/min;
 * lower tiers are far stricter). Override with BALLDONTLIE_REQUESTS_PER_MINUTE.
 * Shared by every client in the process.
 */
let nextSlot = 0;
async function throttle(): Promise<void> {
  const rpm = Number(process.env.BALLDONTLIE_REQUESTS_PER_MINUTE) || 600;
  const gap = 60000 / rpm;
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + gap;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

class Client {
  private cache = new Map<string, { at: number; value: unknown }>();
  constructor(
    private apiKey: string,
    private fetchImpl: typeof fetch,
  ) {}

  async get(path: string, params: Record<string, string | number | boolean | (string | number)[] | undefined> = {}, ttlMs = 0): Promise<Json> {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) for (const x of v) url.searchParams.append(k, String(x));
      else url.searchParams.set(k, String(v));
    }
    const key = url.toString();
    const hit = this.cache.get(key);
    if (ttlMs && hit && Date.now() - hit.at < ttlMs) return hit.value as Json;
    for (let attempt = 0; ; attempt++) {
      await throttle();
      const res = await this.fetchImpl(key, { headers: { Authorization: this.apiKey } });
      if (res.status === 429 && attempt < 4) {
        // Honour Retry-After when sent; otherwise back off 2s, 4s, 8s, 16s.
        const after = Number(res.headers.get("retry-after"));
        const waitMs = Number.isFinite(after) && after > 0 ? Math.min(after, 60) * 1000 : 2000 * 2 ** attempt;
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      if (!res.ok) throw new ProviderError("balldontlie", `${res.status} ${path}`, res.status);
      const json = (await res.json()) as Json;
      if (ttlMs) this.cache.set(key, { at: Date.now(), value: json });
      return json;
    }
  }

  /** Follow cursor pagination (meta.next_cursor may be missing or null on the last page). */
  async all(path: string, params: Record<string, string | number | boolean | (string | number)[] | undefined> = {}, ttlMs = 0, maxPages = 20): Promise<Json[]> {
    const out: Json[] = [];
    let cursor: string | number | undefined;
    for (let i = 0; i < maxPages; i++) {
      const page = await this.get(path, { ...params, per_page: 100, cursor }, ttlMs);
      out.push(...((page.data as Json[]) ?? []));
      cursor = page.meta?.next_cursor ?? undefined;
      if (cursor == null) break;
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Shared state between the two adapters (one vendor, shared IDs)

class Balldontlie {
  readonly client: Client;
  readonly now: () => Date;
  private teamCache = new Map<string, Team>();

  constructor(opts: BalldontlieOptions) {
    const key = opts.apiKey ?? process.env.BALLDONTLIE_API_KEY;
    if (!key) throw new ProviderError("balldontlie", "BALLDONTLIE_API_KEY is not set");
    this.client = new Client(key, opts.fetchImpl ?? fetch);
    this.now = opts.now ?? (() => new Date());
  }

  team(sport: Sport, t: Json | null | undefined): Team {
    if (!t) return { id: ns(sport, "unknown"), name: "TBD", abbreviation: "TBD" };
    const name = t.full_name ?? t.display_name ?? t.name ?? "";
    return { id: ns(sport, t.id), name, abbreviation: t.abbreviation ?? t.tricode ?? name.slice(0, 3).toUpperCase() };
  }

  async eplTeam(id: number | string): Promise<Team> {
    const key = ns("soccer", id);
    if (!this.teamCache.size) {
      const teams = await this.client.all("/epl/v2/teams", {}, 24 * 3600000);
      for (const t of teams) this.teamCache.set(ns("soccer", t.id), { id: ns("soccer", t.id), name: t.name, abbreviation: t.abbreviation ?? t.short_name });
    }
    return this.teamCache.get(key) ?? { id: key, name: `Team ${id}`, abbreviation: String(id) };
  }

  async toGame(sport: Sport, g: Json): Promise<Game> {
    const startsAt =
      sport === "nba" ? g.datetime ?? g.date : sport === "nhl" ? g.start_time_utc ?? g.game_date : g.date;
    let homeTeam: Team;
    let awayTeam: Team;
    if (sport === "soccer") {
      homeTeam = await this.eplTeam(g.home_team_id);
      awayTeam = await this.eplTeam(g.away_team_id);
    } else {
      homeTeam = this.team(sport, g.home_team);
      awayTeam = this.team(sport, g.visitor_team ?? g.away_team);
    }
    let status = mapStatus(g.status_state);
    if (g.postponed === true) status = "postponed";
    return {
      id: ns(sport, g.id),
      sport,
      league: LEAGUES[sport].label,
      homeTeam,
      awayTeam,
      startsAt: new Date(startsAt).toISOString(),
      status,
      nationalBroadcast: null, // not provided by balldontlie
      isPlayoff: Boolean(g.postseason) || g.season_type === "postseason" || g.season_type === "playoffs",
    };
  }

  async game(gameId: string): Promise<{ sport: Sport; raw: Json; game: Game }> {
    const { sport, raw } = splitId(gameId);
    const { path, params } = LEAGUES[sport].gameById(raw);
    const res = await this.client.get(path, params ?? {}, 30000);
    const g = Array.isArray(res.data) ? res.data[0] : res.data;
    if (!g) throw new ProviderError("balldontlie", `game ${gameId} not found`, 404);
    return { sport, raw: g, game: await this.toGame(sport, g) };
  }

  /** All prop offers for a game, cached briefly so one run makes one call. */
  async propsForGame(gameId: string): Promise<Json[]> {
    const { sport, raw } = splitId(gameId);
    const L = LEAGUES[sport];
    const res = await this.client.get(L.props, { [L.propsGameParam]: raw }, 60000);
    return (res.data as Json[]) ?? [];
  }
}

function offersToLines(offers: Json[]): PropLine[] {
  const lines: PropLine[] = [];
  for (const o of offers) {
    const line = Number(o.line_value);
    const m = o.market ?? {};
    if (!Number.isFinite(line)) continue;
    if (m.type === "over_under") {
      lines.push({
        line,
        overPrice: m.over_odds != null ? Number(m.over_odds) : null,
        underPrice: m.under_odds != null ? Number(m.under_odds) : null,
        book: o.vendor,
        updatedAt: o.updated_at,
      });
    } else if (m.type === "milestone" && m.odds != null) {
      // "N+" milestone == over (N - 0.5).
      lines.push({ line: line - 0.5, overPrice: Number(m.odds), underPrice: null, book: o.vendor, updatedAt: o.updated_at });
    }
  }
  return lines.filter((l) => Math.abs(l.line - Math.floor(l.line) - 0.5) < 1e-9);
}

function statForPropType(sport: Sport, propType: string): StatType | null {
  for (const [stat, types] of Object.entries(LEAGUES[sport].propTypes)) if (types?.includes(propType)) return stat as StatType;
  return null;
}

// ---------------------------------------------------------------------------
// OddsProvider

export class BalldontlieOddsProvider implements OddsProvider {
  readonly name = "balldontlie-odds";
  constructor(private bdl: Balldontlie) {}

  async getPlayerPropLines(gameId: string, playerId: string, stat: StatType): Promise<PropLine[]> {
    const { sport } = splitId(gameId);
    const { raw: rawPlayer } = splitId(playerId);
    const types = LEAGUES[sport].propTypes[stat] ?? [];
    const offers = (await this.bdl.propsForGame(gameId)).filter(
      (o) => String(o.player_id) === rawPlayer && types.includes(o.prop_type),
    );
    return offersToLines(offers);
  }

  async getGameOdds(gameId: string): Promise<GameOdds> {
    const { sport, raw } = splitId(gameId);
    const L = LEAGUES[sport];
    const res = await this.bdl.client.get(L.odds, { [L.gameIdParam]: [raw] }, 60000);
    const rows = (res.data as Json[]) ?? [];
    const nums = (k: string) => rows.map((r) => Number(r[k])).filter((x) => Number.isFinite(x));
    return {
      gameId,
      spread: median(nums("spread_home_value")),
      homeMoneyline: median(nums("moneyline_home_odds")),
      awayMoneyline: median(nums("moneyline_away_odds")),
    };
  }

  async listPlayersWithProps(gameId: string): Promise<PropPlayer[]> {
    const { sport } = splitId(gameId);
    const offers = await this.bdl.propsForGame(gameId);
    const roster = new Map((await new BalldontlieStatsProvider(this.bdl).getRoster(gameId)).map((p) => [p.id, p]));
    const byPlayer = new Map<string, Map<StatType, Json[]>>();
    for (const o of offers) {
      const stat = statForPropType(sport, o.prop_type);
      if (!stat) continue;
      const pid = ns(sport, o.player_id);
      if (!byPlayer.has(pid)) byPlayer.set(pid, new Map());
      const m = byPlayer.get(pid)!;
      if (!m.has(stat)) m.set(stat, []);
      m.get(stat)!.push(o);
    }
    const out: PropPlayer[] = [];
    for (const [playerId, stats] of byPlayer) {
      const props: PropPlayer["props"] = [];
      for (const [stat, list] of stats) {
        try {
          props.push({ stat, mainLine: normaliseFeed(offersToLines(list)).mainLine });
        } catch {
          /* no two-sided line: cannot de-vig */
        }
      }
      const player = roster.get(playerId);
      if (!props.length || !player) continue; // must resolve in stats data too
      out.push({ playerId, name: player.name, teamId: player.teamId, position: player.position, props });
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// StatsProvider

function nbaValue(r: Json, stat: StatType): number | null {
  const fields = { points: ["pts"], rebounds: ["reb"], assists: ["ast"], threes_made: ["fg3m"], pra: ["pts", "reb", "ast"] };
  const keys = fields[stat as keyof typeof fields];
  if (!keys || !keys.every(k => Number.isInteger(r[k]) && r[k] >= 0)) return null;
  return keys.reduce((sum, k) => sum + r[k], 0);
}

export class BalldontlieStatsProvider implements StatsProvider {
  readonly name = "balldontlie-stats";
  constructor(private bdl: Balldontlie) {}

  async getSchedule(sport: Sport, gameDay: string): Promise<Game[]> {
    const L = LEAGUES[sport];
    const rows = await this.bdl.client.all(L.games, { "dates[]": [gameDay] }, 5 * 60000);
    const games = await Promise.all(rows.map((g) => this.bdl.toGame(sport, g)));
    return games.filter((g) => gameDayFor(new Date(g.startsAt)) === gameDay);
  }

  async getRoster(gameId: string): Promise<Player[]> {
    const { game } = await this.bdl.game(gameId);
    const { sport } = splitId(gameId);
    const teamRaw = [game.homeTeam.id, game.awayTeam.id].map((t) => splitId(t).raw);
    const players: Player[] = [];
    if (sport === "soccer") {
      for (const t of teamRaw) {
        const rows = await this.bdl.client.all(LEAGUES.soccer.players, { team_id: t }, 3600000);
        for (const r of rows)
          if (r.is_active !== false)
            players.push({
              id: ns(sport, r.player.id),
              name: r.player.display_name ?? `${r.player.first_name} ${r.player.last_name}`,
              teamId: ns(sport, t),
              position: r.position_abbreviation ?? r.position,
            });
      }
      return players;
    }
    const params: Record<string, (string | number)[] | number> = { "team_ids[]": teamRaw };
    if (sport === "nhl") params["seasons[]"] = [seasonFor("nhl", new Date(game.startsAt))];
    const rows = await this.bdl.client.all(LEAGUES[sport].players, params, 3600000);
    for (const r of rows) {
      const teamId =
        r.team?.id ?? r.team_id ?? (Array.isArray(r.teams) ? r.teams[r.teams.length - 1]?.id : undefined);
      players.push({
        id: ns(sport, r.id),
        name: r.full_name ?? `${r.first_name} ${r.last_name}`,
        teamId: ns(sport, teamId),
        position: r.position_abbreviation ?? r.position_code ?? r.position ?? null,
      });
    }
    return players;
  }

  async getGameStatus(gameId: string): Promise<GameStatus> {
    const { game, raw } = await this.bdl.game(gameId);
    return { gameId, status: game.status, startsAt: game.startsAt,
      period: Number.isInteger(raw.period) ? raw.period : undefined,
      clock: typeof raw.time === "string" ? raw.time.trim() : undefined };
  }

  async getGameLog(playerId: string, stat: StatType, before: string): Promise<PastGame[]> {
    const { sport, raw } = splitId(playerId);
    if (sport !== "nba") return [];
    const day = Date.parse(before);
    const rows = await this.bdl.client.all("/v1/stats", {
      "player_ids[]": [raw],
      start_date: new Date(day - 120 * 86400000).toISOString().slice(0, 10),
      end_date: new Date(day - 86400000).toISOString().slice(0, 10),
    }, 3600000);
    const log = new Map<string, PastGame>();
    for (const r of rows) {
      const date = r.game?.date?.slice(0, 10);
      const minutes = mmssToMinutes(r.min);
      const value = nbaValue(r, stat);
      if (!date || date >= before || !(minutes > 0) || value == null) continue;
      if (r.game.status_state ? r.game.status_state !== "final" : !/^final/i.test(r.game.status ?? "")) continue;
      const attempts = stat === "threes_made" ? r.fg3a : r.fga;
      log.set(date, { date, value, minutes, attempts: Number.isInteger(attempts) ? attempts : null,
        home: r.team?.id && r.game.home_team_id ? r.team.id === r.game.home_team_id : null });
    }
    return [...log.values()].sort((a,b) => a.date.localeCompare(b.date)).slice(-20);
  }

  async getPlayerStat(gameId: string, playerId: string, stat: StatType): Promise<PlayerStatResult> {
    const { sport, raw } = splitId(gameId);
    const pid = splitId(playerId).raw;
    const c = this.bdl.client;
    switch (sport) {
      case "nba": {
        const rows = (await c.get("/v1/stats", { "game_ids[]": [raw], "player_ids[]": [pid] })).data as Json[];
        const r = rows?.[0];
        // Missing records and zero minutes do not establish a DNP. Retry, then hold for review.
        if (!r || mmssToMinutes(r.min) <= 0) throw new ProviderError(this.name, "NBA participation unconfirmed");
        return { value: nbaValue(r, stat), participated: true };
      }
      case "nfl": {
        const rows = (await c.get("/nfl/v1/stats", { "game_ids[]": [raw], "player_ids[]": [pid] })).data as Json[];
        const r = rows?.[0];
        if (!r) return { value: null, participated: false };
        // UNVERIFIED: participation signal. A stats row is taken as participation; null fields mean unavailable.
        const v = r[stat];
        return { value: v == null ? 0 : Number(v), participated: true };
      }
      case "nhl": {
        if (stat === "goalie_saves") {
          const rows = await c.all("/nhl/v1/player_period_stats", { "game_ids[]": [raw], "player_ids[]": [pid] });
          if (!rows.length) return { value: null, participated: false };
          const saves = rows.reduce((a, r) => a + (Number(r.saves) || 0), 0);
          const faced = rows.reduce((a, r) => a + (Number(r.shots_against) || 0), 0);
          return { value: saves, participated: faced > 0 || saves > 0 };
        }
        const rows = (await c.get("/nhl/v1/box_scores", { "game_ids[]": [raw], "player_ids[]": [pid] })).data as Json[];
        const r = rows?.[0];
        if (!r || mmssToMinutes(r.time_on_ice) <= 0) return { value: null, participated: false };
        return { value: Number(r.shots_on_goal ?? 0), participated: true };
      }
      case "mlb": {
        const rows = (await c.get("/mlb/v1/stats", { "game_ids[]": [raw], "player_ids[]": [pid] })).data as Json[];
        const r = rows?.[0];
        if (!r) return { value: null, participated: false };
        if (stat === "pitcher_strikeouts") {
          const played = Number(r.batters_faced ?? 0) > 0 || Number(r.pitching_outs ?? 0) > 0 || Number(r.ip ?? 0) > 0;
          return { value: played ? Number(r.p_k ?? 0) : null, participated: played };
        }
        const played = Number(r.plate_appearances ?? r.at_bats ?? 0) > 0;
        const tb =
          r.total_bases != null
            ? Number(r.total_bases)
            : Number(r.hits ?? 0) + Number(r.doubles ?? 0) + 2 * Number(r.triples ?? 0) + 3 * Number(r.hr ?? 0);
        return { value: played ? tb : null, participated: played };
      }
      case "soccer": {
        const rows = (await c.get("/epl/v2/player_match_stats", { "match_ids[]": [raw], "player_ids[]": [pid] })).data as Json[];
        const r = rows?.[0];
        if (!r || Number(r.minutes_played ?? 0) <= 0) return { value: null, participated: false };
        const v = stat === "shots" ? r.shots_total : r.shots_on_target;
        return { value: Number(v ?? 0), participated: true };
      }
    }
  }

  async getInjuryReport(gameId: string): Promise<InjuryEntry[]> {
    const { sport } = splitId(gameId);
    const { game } = await this.bdl.game(gameId);
    const teams = [game.homeTeam.id, game.awayTeam.id].map((t) => splitId(t).raw);
    const params = sport === "nhl" ? {} : { "team_ids[]": teams };
    const rows = await this.bdl.client.all(LEAGUES[sport].injuries, params, 5 * 60000);
    return rows
      .filter((r) => {
        if (sport !== "nhl") return true;
        const tid = r.player?.team_id ?? r.player?.teams?.[r.player.teams.length - 1]?.id ?? r.team?.id;
        return teams.includes(String(tid));
      })
      .map((r) => ({
        playerId: ns(sport, r.player?.id),
        status: mapInjury(r.status ?? r.game_status),
        note: r.description ?? r.comment ?? r.short_comment ?? r.injury_type ?? null,
      }));
  }

  async getPlayerRecentAverages(playerId: string, stat: StatType, games: number): Promise<number | null> {
    const { sport, raw } = splitId(playerId);
    const now = this.bdl.now();
    const season = seasonFor(sport, now);
    const c = this.bdl.client;
    let values: { date: string; v: number }[] = [];
    if (sport === "nba") {
      const log = await this.getGameLog(playerId, stat, gameDayFor(now));
      values = log.map(g => ({ date: g.date, v: g.value }));
    } else if (sport === "mlb" || sport === "nfl") {
      const rows = await c.all(`/${sport}/v1/stats`, { "player_ids[]": [raw], "seasons[]": [season] }, 3600000);
      values = rows.map((r) => ({
        date: r.game?.date ?? String(r.game_id ?? ""),
        v:
          stat === "pitcher_strikeouts"
            ? Number(r.p_k)
            : stat === "total_bases"
              ? Number(r.total_bases ?? NaN)
              : Number(r[stat]),
      }));
    } else if (sport === "nhl") {
      if (stat !== "shots_on_goal") return null;
      const rows = await c.all("/nhl/v1/box_scores", { "player_ids[]": [raw], season }, 3600000);
      values = rows.filter((r) => mmssToMinutes(r.time_on_ice) > 0).map((r) => ({ date: r.game?.game_date ?? "", v: Number(r.shots_on_goal) }));
    } else {
      return null; // UNVERIFIED: EPL per-player history needs match ids per season
    }
    const recent = values
      .filter((x) => Number.isFinite(x.v))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, games);
    if (recent.length < Math.min(3, games)) return null;
    return recent.reduce((a, x) => a + x.v, 0) / recent.length;
  }

  async getTeamRecord(teamId: string): Promise<TeamRecord> {
    const { sport, raw } = splitId(teamId);
    const season = seasonFor(sport, this.bdl.now());
    const rows = await this.bdl.client.all(LEAGUES[sport].standings, { season }, 6 * 3600000);
    const r = rows.find((x) => String(x.team?.id) === raw);
    if (!r) return { teamId, wins: 0, losses: 0, winPct: 0.5 };
    const wins = Number(r.wins ?? 0);
    const losses = Number(r.losses ?? 0);
    const ties = Number(r.ties ?? r.ot_losses ?? r.draws ?? 0);
    const games = wins + losses + ties;
    const winPct = r.win_percent != null ? Number(r.win_percent) : games ? (wins + ties / 2) / games : 0.5;
    return { teamId, wins, losses, ties, winPct };
  }
}

export function createBalldontlieProviders(opts: BalldontlieOptions = {}) {
  const bdl = new Balldontlie(opts);
  return { odds: new BalldontlieOddsProvider(bdl), stats: new BalldontlieStatsProvider(bdl) };
}
