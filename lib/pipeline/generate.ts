/**
 * generate-card (spec 3A.1 to 3A.3): choose the game, player and stat, build
 * lines, validate and publish. Every decision is recorded in the card's
 * selectionTrace and the audit log with actor "system".
 */
import { gameConfig, type StatType } from "@/config/game";
import { pipelineConfig as P } from "@/config/pipeline";
import { prisma } from "@/lib/db";
import { createCard, getLiveCard, type CardWithStops } from "@/lib/cards";
import { raiseAlert } from "@/lib/alerts";
import { writeAudit, SYSTEM_ACTOR } from "@/lib/audit";
import { etHourOf, etTimeOnGameDay, gameDayFor } from "@/lib/gameday";
import { buildStops, type BuildStopsResult, type PropLine } from "@/lib/lines";
import type { Game, GameOdds, Providers, PropPlayer, Sport } from "@/lib/providers/types";

// ---------------------------------------------------------------------------
// Types

export interface ScoreBreakdown {
  nationalBroadcast: number;
  standalone: number;
  teamQuality: number;
  closeness: number;
  sportRotation: number;
  teamRotation: number;
  playoff: number;
  total: number;
}

export interface CandidateTrace {
  gameId: string;
  sport: Sport;
  league: string;
  matchup: string;
  startsAt: string;
  score: ScoreBreakdown;
  attempts: AttemptTrace[];
  rejected?: string;
}

export interface AttemptTrace {
  playerId: string;
  playerName: string;
  stat?: StatType;
  stops?: number;
  failedChecks: string[];
}

export interface SelectionTrace {
  gameDay: string;
  ranAt: string;
  tier: "primetime" | "any_time" | "soccer" | "pinned" | "none";
  candidates: CandidateTrace[];
  chosen?: { gameId: string; playerId: string; stat: StatType };
  exclusions?: GenerateExclusions;
}

export interface GenerateExclusions {
  gameIds?: string[];
  playerIds?: string[];
}

export interface GenerateOptions {
  now: Date;
  providers: Providers;
  gameDay?: string;
  /** Ignore the 06:00 start (replacement or admin trigger). */
  force?: boolean;
  exclude?: GenerateExclusions;
  replacesCardId?: string | null;
}

export interface GenerateResult {
  status: "published" | "exists" | "too_early" | "no_candidates" | "not_found_yet" | "no_card" | "pin_failed";
  card?: CardWithStops;
  trace: SelectionTrace;
  cutoff?: string | null;
}

// ---------------------------------------------------------------------------
// History used for rotation rules

interface History {
  /** Non-void published cards before this game day, newest first. */
  recent: { sport: string; homeTeam: string; awayTeam: string; externalPlayerId: string | null; statType: string; gameDay: string }[];
}

async function loadHistory(gameDay: string): Promise<History> {
  const recent = await prisma.card.findMany({
    where: { gameDay: { lt: gameDay }, status: { in: ["open", "locked", "settled"] } },
    orderBy: { gameDay: "desc" },
    take: Math.max(P.PLAYER_REPEAT_LOOKBACK, P.TEAM_ROTATION_LOOKBACK, P.SPORT_ROTATION_LOOKBACK, 60),
    select: { sport: true, homeTeam: true, awayTeam: true, externalPlayerId: true, statType: true, gameDay: true },
  });
  return { recent };
}

// ---------------------------------------------------------------------------
// 3A.1 Choosing the game

async function scheduleFor(providers: Providers, sports: readonly Sport[], gameDay: string): Promise<Game[]> {
  const out: Game[] = [];
  for (const s of sports) {
    const games = await providers.stats.getSchedule(s, gameDay);
    out.push(...games.filter((g) => g.status === "scheduled"));
  }
  return out;
}

export async function findCandidates(
  providers: Providers,
  gameDay: string,
): Promise<{ tier: SelectionTrace["tier"]; games: Game[]; all: Game[] }> {
  const us = await scheduleFor(providers, P.US_SPORTS, gameDay);
  const start = etTimeOnGameDay(gameDay, P.PRIMETIME_START_HOUR_ET).getTime();
  const end = etTimeOnGameDay(gameDay, P.PRIMETIME_END_HOUR_ET).getTime();
  const inWindow = us.filter((g) => {
    const t = Date.parse(g.startsAt);
    return t >= start && t <= end;
  });
  if (inWindow.length) return { tier: "primetime", games: inWindow, all: us };
  if (us.length) return { tier: "any_time", games: us, all: us };
  if (!P.SOCCER_LEAGUES.length) return { tier: "none", games: [], all: [] };
  const soccer = (await scheduleFor(providers, ["soccer"], gameDay)).filter((g) => P.SOCCER_LEAGUES.includes(g.league.toUpperCase()));
  if (soccer.length) return { tier: "soccer", games: soccer, all: soccer };
  return { tier: "none", games: [], all: [] };
}

function spreadOf(odds: GameOdds | null): number | null {
  if (!odds) return null;
  if (odds.spread != null) return Math.abs(odds.spread);
  if (odds.homeMoneyline != null && odds.awayMoneyline != null) {
    // Convert the moneyline gap to a rough probability gap scaled to a spread-like number.
    const imp = (o: number) => (o > 0 ? 100 / (o + 100) : -o / (-o + 100));
    return Math.abs(imp(odds.homeMoneyline) - imp(odds.awayMoneyline)) * 10;
  }
  return null;
}

export async function scoreGames(
  providers: Providers,
  games: Game[],
  sameDayGames: Game[],
  history: History,
): Promise<Map<string, ScoreBreakdown>> {
  const W = P.WEIGHTS;
  const scores = new Map<string, ScoreBreakdown>();
  const recentSports = history.recent.slice(0, P.SPORT_ROTATION_LOOKBACK).map((c) => c.sport);
  const recentTeams = history.recent.slice(0, P.TEAM_ROTATION_LOOKBACK).flatMap((c) => [c.homeTeam, c.awayTeam]);

  for (const g of games) {
    const odds = await providers.odds.getGameOdds(g.id).catch(() => null);
    const [home, away] = await Promise.all([
      providers.stats.getTeamRecord(g.homeTeam.id).catch(() => null),
      providers.stats.getTeamRecord(g.awayTeam.id).catch(() => null),
    ]);
    const typical = P.TYPICAL_GAME_MINUTES[g.sport] * 60000;
    const t = Date.parse(g.startsAt);
    const overlapping = sameDayGames.filter(
      (o) => o.id !== g.id && o.sport === g.sport && Math.abs(Date.parse(o.startsAt) - t) < typical,
    ).length;
    const spread = spreadOf(odds);

    const nationalBroadcast = g.nationalBroadcast ? 1 : 0;
    const standalone = 1 / (1 + overlapping);
    const teamQuality = home && away ? (home.winPct + away.winPct) / 2 : 0.5;
    const closeness = spread == null ? 0.5 : Math.max(0, 1 - spread / P.CLOSENESS_MAX_SPREAD[g.sport]);
    const sportRotation = recentSports.filter((s) => s === g.sport).length;
    const teamRotation =
      (recentTeams.includes(g.homeTeam.name) ? 1 : 0) + (recentTeams.includes(g.awayTeam.name) ? 1 : 0);
    const playoff = g.isPlayoff ? 1 : 0;
    const total =
      W.nationalBroadcast * nationalBroadcast +
      W.standalone * standalone +
      W.teamQuality * teamQuality +
      W.closeness * closeness -
      W.sportRotationPenalty * sportRotation -
      W.teamRotationPenalty * teamRotation +
      W.playoffBonus * playoff;
    scores.set(g.id, { nationalBroadcast, standalone, teamQuality, closeness, sportRotation, teamRotation, playoff, total });
  }
  return scores;
}

// ---------------------------------------------------------------------------
// 3A.2 Choosing the player and stat

export function rankPlayers(sport: Sport, players: PropPlayer[]): PropPlayer[] {
  const headline = P.HEADLINE_STAT[sport];
  const lineFor = (p: PropPlayer, stat: StatType) => p.props.find((x) => x.stat === stat)?.mainLine;
  const key = (p: PropPlayer) => lineFor(p, headline) ?? -Infinity;
  const withHeadline = players.filter((p) => lineFor(p, headline) != null).sort((a, b) => key(b) - key(a));
  let rest = players.filter((p) => lineFor(p, headline) == null);
  if (sport === "nfl") {
    // Top non-quarterback yardage line when no quarterback is eligible.
    const yards = (p: PropPlayer) => Math.max(...P.NFL_FALLBACK_HEADLINE_STATS.map((s) => lineFor(p, s) ?? -Infinity));
    rest = rest.sort((a, b) => yards(b) - yards(a));
  }
  return [...withHeadline, ...rest];
}

export async function eligiblePlayers(
  providers: Providers,
  game: Game,
  history: History,
  exclude: GenerateExclusions,
): Promise<{ players: PropPlayer[]; excluded: { playerId: string; name: string; reason: string }[] }> {
  const allowed = new Set(P.ALLOWED_STATS[game.sport]);
  const [withProps, injuries] = await Promise.all([
    providers.odds.listPlayersWithProps(game.id),
    providers.stats.getInjuryReport(game.id).catch(() => []),
  ]);
  const injured = new Map(injuries.map((i) => [i.playerId, i.status]));
  const recentPlayers = new Set(history.recent.slice(0, P.PLAYER_REPEAT_LOOKBACK).map((c) => c.externalPlayerId));
  const excluded: { playerId: string; name: string; reason: string }[] = [];
  const players: PropPlayer[] = [];
  for (const p of withProps) {
    const props = p.props.filter((x) => allowed.has(x.stat));
    const status = injured.get(p.playerId);
    if (props.length === 0) excluded.push({ playerId: p.playerId, name: p.name, reason: "no allowed stat" });
    else if (status && P.EXCLUDED_INJURY_STATUSES.includes(status)) excluded.push({ playerId: p.playerId, name: p.name, reason: `injury: ${status}` });
    else if (recentPlayers.has(p.playerId)) excluded.push({ playerId: p.playerId, name: p.name, reason: "featured recently" });
    else if (exclude.playerIds?.includes(p.playerId)) excluded.push({ playerId: p.playerId, name: p.name, reason: "excluded" });
    else players.push({ ...p, props });
  }
  return { players: rankPlayers(game.sport, players), excluded };
}

function statRecency(history: History, sport: Sport): Map<string, string> {
  // stat -> most recent game day it was used for this sport
  const m = new Map<string, string>();
  for (const c of history.recent) if (c.sport === sport && !m.has(c.statType)) m.set(c.statType, c.gameDay);
  return m;
}

// ---------------------------------------------------------------------------
// 3A.3 Validation

export interface ValidationInput {
  build: BuildStopsResult;
  oddsUpdatedAt: Date;
  startsAt: Date;
  now: Date;
  idsResolve: { gameInStats: boolean; gameInOdds: boolean; playerInStats: boolean; playerInOdds: boolean };
}

export function validationFailures(v: ValidationInput): string[] {
  const f: string[] = [];
  const stops = v.build.stops;
  const main = stops.find((s) => s.multiplier === gameConfig.MAIN_MULTIPLIER);
  if (stops.length < P.MIN_STOPS || !main) f.push(`fewer than ${P.MIN_STOPS} distinct stops including ${gameConfig.MAIN_MULTIPLIER}x`);
  for (let i = 1; i < stops.length; i++) {
    if (!(stops[i].line > stops[i - 1].line)) f.push("lines not strictly increasing");
    if (!(stops[i].fairProbability < stops[i - 1].fairProbability)) f.push("probabilities not strictly decreasing");
  }
  if (main && (main.fairProbability < P.MAIN_PROBABILITY_MIN || main.fairProbability > P.MAIN_PROBABILITY_MAX))
    f.push(`${gameConfig.MAIN_MULTIPLIER}x fair probability ${(main.fairProbability * 100).toFixed(1)}% outside ${Math.round(P.MAIN_PROBABILITY_MIN * 100)}-${Math.round(P.MAIN_PROBABILITY_MAX * 100)}%`);
  if (v.now.getTime() - v.oddsUpdatedAt.getTime() >= P.MAX_ODDS_AGE_MINUTES * 60000) f.push(`odds snapshot older than ${P.MAX_ODDS_AGE_MINUTES} minutes`);
  if (v.startsAt.getTime() - v.now.getTime() < P.MIN_HOURS_BEFORE_START * 3600000) f.push(`game starts in under ${P.MIN_HOURS_BEFORE_START} hours`);
  const ids = v.idsResolve;
  if (!ids.gameInStats) f.push("game id not found in stats data");
  if (!ids.gameInOdds) f.push("game id not found in odds data");
  if (!ids.playerInStats) f.push("player id not found in stats data");
  if (!ids.playerInOdds) f.push("player id not found in odds data");
  return [...new Set(f)];
}

function oddsTimestamp(lines: PropLine[], fetchedAt: Date): Date {
  const stamps = lines.map((l) => l.updatedAt).filter((x): x is string => !!x);
  if (!stamps.length) return fetchedAt;
  return new Date(Math.max(...stamps.map((s) => Date.parse(s))));
}

// ---------------------------------------------------------------------------
// Context line (templates only; no free text)

export async function buildContextLine(providers: Providers, playerId: string, stat: StatType): Promise<string | null> {
  const n = P.RECENT_GAMES_FOR_CONTEXT;
  const avg = await providers.stats.getPlayerRecentAverages(playerId, stat, n).catch(() => null);
  if (avg == null || !Number.isFinite(avg)) return null;
  const template = P.CONTEXT_TEMPLATES[0];
  return template
    .replace("{avg}", avg.toFixed(1))
    .replace("{stat}", gameConfig.STAT_LABELS[stat].plural)
    .replace("{n}", String(n));
}

// ---------------------------------------------------------------------------
// Try one game + player + stat

interface Built {
  game: Game;
  player: PropPlayer;
  stat: StatType;
  lines: PropLine[];
  build: BuildStopsResult;
  failures: string[];
}

async function tryPlayer(
  providers: Providers,
  game: Game,
  player: PropPlayer,
  stats: StatType[],
  history: History,
  now: Date,
  roster: Set<string> | null,
): Promise<{ ok?: Built; attempts: AttemptTrace[] }> {
  const attempts: AttemptTrace[] = [];
  const recency = statRecency(history, game.sport);
  const built: Built[] = [];
  for (const stat of stats) {
    const lines = await providers.odds.getPlayerPropLines(game.id, player.playerId, stat);
    let build: BuildStopsResult;
    try {
      build = buildStops(lines, stat);
    } catch (e) {
      attempts.push({ playerId: player.playerId, playerName: player.name, stat, failedChecks: [`lines: ${(e as Error).message}`] });
      continue;
    }
    const failures = validationFailures({
      build,
      oddsUpdatedAt: oddsTimestamp(lines, now),
      startsAt: new Date(game.startsAt),
      now,
      idsResolve: {
        gameInStats: true,
        gameInOdds: true,
        playerInStats: roster ? roster.has(player.playerId) : false,
        playerInOdds: true,
      },
    });
    built.push({ game, player, stat, lines, build, failures });
  }
  // Prefer the stat with the most distinct stops; tie -> least recently used for the sport.
  built.sort(
    (a, b) =>
      b.build.stops.length - a.build.stops.length ||
      (recency.get(a.stat) ?? "0000").localeCompare(recency.get(b.stat) ?? "0000") ||
      stats.indexOf(a.stat) - stats.indexOf(b.stat),
  );
  for (const b of built) {
    attempts.push({ playerId: player.playerId, playerName: player.name, stat: b.stat, stops: b.build.stops.length, failedChecks: b.failures });
    if (b.failures.length === 0) return { ok: b, attempts };
  }
  return { attempts };
}

async function publish(
  b: Built,
  gameDay: string,
  trace: SelectionTrace,
  providers: Providers,
  now: Date,
  replacesCardId: string | null | undefined,
): Promise<CardWithStops> {
  const contextLine = await buildContextLine(providers, b.player.playerId, b.stat);
  const team = b.player.teamId === b.game.homeTeam.id ? b.game.homeTeam : b.game.awayTeam;
  trace.chosen = { gameId: b.game.id, playerId: b.player.playerId, stat: b.stat };
  const card = await createCard(
    prisma,
    {
      gameDay,
      sport: b.game.sport,
      league: b.game.league,
      externalGameId: b.game.id,
      homeTeam: b.game.homeTeam.name,
      awayTeam: b.game.awayTeam.name,
      startsAt: new Date(b.game.startsAt),
      playerName: b.player.name,
      externalPlayerId: b.player.playerId,
      playerTeam: team.name,
      statType: b.stat,
      contextLine,
      stops: b.build.stops,
      oddsSnapshot: {
        provider: providers.odds.name,
        fetchedAt: now.toISOString(),
        lines: b.lines,
        mainLine: b.build.mainLine,
        overround: b.build.overround,
        fairLines: b.build.fairLines,
        model: b.build.model,
        dropped: b.build.dropped,
      },
      selectionTrace: trace,
      feedLineCount: b.build.feedLineCount,
      createdBy: SYSTEM_ACTOR,
      replacesCardId: replacesCardId ?? null,
    },
    "open",
    now,
  );
  return card;
}

// ---------------------------------------------------------------------------
// Entry point

export async function generateCard(opts: GenerateOptions): Promise<GenerateResult> {
  const { now, providers } = opts;
  const gameDay = opts.gameDay ?? gameDayFor(now);
  const trace: SelectionTrace = { gameDay, ranAt: now.toISOString(), tier: "none", candidates: [], exclusions: opts.exclude };

  const existing = await getLiveCard(prisma, gameDay);
  if (existing) return { status: "exists", card: existing, trace };
  const hourEt = etHourOf(now);
  if (!opts.force && gameDayFor(now) === gameDay && hourEt >= gameConfig.GAME_DAY_ROLLOVER_HOUR && hourEt < P.GENERATE_START_HOUR_ET) {
    return { status: "too_early", trace };
  }

  const history = await loadHistory(gameDay);
  const exclude = opts.exclude ?? {};

  // Pinned choice: only compute lines and validate.
  const pin = await prisma.cardPin.findUnique({ where: { gameDay } });
  if (pin) {
    trace.tier = "pinned";
    const games = await providers.stats.getSchedule(pin.sport, gameDay);
    const game = games.find((g) => g.id === pin.externalGameId);
    const players = game ? await providers.odds.listPlayersWithProps(game.id) : [];
    const player = players.find((p) => p.playerId === pin.externalPlayerId);
    if (!game || !player) {
      trace.candidates.push({
        gameId: pin.externalGameId,
        sport: pin.sport,
        league: "",
        matchup: "pinned",
        startsAt: "",
        score: zeroScore(),
        attempts: [],
        rejected: !game ? "pinned game not in schedule" : "pinned player has no props",
      });
      await raiseAlert("pin_invalid", `pin_invalid:${gameDay}:${pin.id}`, `Pinned card for ${gameDay} could not be built: ${trace.candidates[0].rejected}`);
      return { status: "pin_failed", trace };
    }
    const roster = new Set((await providers.stats.getRoster(game.id).catch(() => [])).map((p) => p.id));
    const r = await tryPlayer(providers, game, player, [pin.statType as StatType], history, now, roster);
    trace.candidates.push({ ...candidateBase(game), score: zeroScore(), attempts: r.attempts });
    if (!r.ok) {
      await raiseAlert(
        "pin_invalid",
        `pin_invalid:${gameDay}:${pin.id}:${r.attempts.flatMap((a) => a.failedChecks).join("|")}`,
        `Pinned card for ${gameDay} failed validation: ${r.attempts.flatMap((a) => a.failedChecks).join("; ")}`,
      );
      return { status: "pin_failed", trace };
    }
    const card = await publish(r.ok, gameDay, trace, providers, now, opts.replacesCardId);
    return { status: "published", card, trace };
  }

  const { tier, games, all } = await findCandidates(providers, gameDay);
  trace.tier = tier;
  const candidates = games.filter((g) => !exclude.gameIds?.includes(g.id));
  const lastStart = Math.max(...candidates.map((g) => Date.parse(g.startsAt)));
  const cutoff = candidates.length ? new Date(lastStart - P.CUTOFF_HOURS_BEFORE_LAST_GAME * 3600000) : null;

  if (!candidates.length) {
    await noCard(gameDay, now, "no candidate games", opts.replacesCardId != null);
    return { status: "no_candidates", trace, cutoff: null };
  }

  const scores = await scoreGames(providers, candidates, all, history);
  const ranked = [...candidates].sort((a, b) => scores.get(b.id)!.total - scores.get(a.id)!.total);

  // Record every candidate with its score, tried or not, so admins can see why a game was chosen.
  for (const game of ranked) trace.candidates.push({ ...candidateBase(game), score: scores.get(game.id)!, attempts: [], rejected: "not tried" });
  for (const [i, game] of ranked.entries()) {
    const ct = trace.candidates[i];
    delete ct.rejected;
    if (Date.parse(game.startsAt) - now.getTime() < P.MIN_HOURS_BEFORE_START * 3600000) {
      ct.rejected = `starts in under ${P.MIN_HOURS_BEFORE_START} hours`;
      continue;
    }
    const roster = new Set((await providers.stats.getRoster(game.id).catch(() => [])).map((p) => p.id));
    const { players, excluded } = await eligiblePlayers(providers, game, history, exclude);
    if (!players.length) {
      ct.rejected = `no eligible players (${excluded.length} excluded)`;
      continue;
    }
    for (const player of players.slice(0, P.MAX_PLAYERS_PER_GAME)) {
      const stats = player.props.map((x) => x.stat);
      const r = await tryPlayer(providers, game, player, stats, history, now, roster);
      ct.attempts.push(...r.attempts);
      if (r.ok) {
        const card = await publish(r.ok, gameDay, trace, providers, now, opts.replacesCardId);
        return { status: "published", card, trace, cutoff: cutoff?.toISOString() ?? null };
      }
    }
    ct.rejected = "no player passed validation";
  }

  if (cutoff && now >= cutoff) {
    await noCard(gameDay, now, "nothing passed validation before the cutoff", opts.replacesCardId != null);
    return { status: "no_card", trace, cutoff: cutoff.toISOString() };
  }
  return { status: "not_found_yet", trace, cutoff: cutoff?.toISOString() ?? null };
}

function candidateBase(g: Game) {
  return {
    gameId: g.id,
    sport: g.sport,
    league: g.league,
    matchup: `${g.awayTeam.name} @ ${g.homeTeam.name}`,
    startsAt: g.startsAt,
  };
}

function zeroScore(): ScoreBreakdown {
  return { nationalBroadcast: 0, standalone: 0, teamQuality: 0, closeness: 0, sportRotation: 0, teamRotation: 0, playoff: 0, total: 0 };
}

async function noCard(gameDay: string, now: Date, reason: string, isReplacement: boolean): Promise<void> {
  await writeAudit(prisma, { actorId: SYSTEM_ACTOR, action: isReplacement ? "card.replacement_failed" : "card.no_card", entityType: "gameDay", entityId: gameDay, after: { reason, at: now.toISOString() } });
  await raiseAlert("no_card", `no_card:${gameDay}`, `No card published for ${gameDay}: ${reason}.`);
}

/** The 11:00 ET check: alert if today still has no card. */
export async function checkNoCardAlert(now: Date): Promise<boolean> {
  const gameDay = gameDayFor(now);
  if (etHourOf(now) < P.NO_CARD_ALERT_HOUR_ET) return false;
  const live = await getLiveCard(prisma, gameDay);
  if (live) return false;
  return raiseAlert("no_card", `no_card_by_11:${gameDay}`, `No card has been published for ${gameDay} by ${P.NO_CARD_ALERT_HOUR_ET}:00 ET.`);
}
