import { teamFor, type Portrait } from "./teams";

const normalize = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g,"")
  .toLowerCase().replace(/[^a-z0-9]/g,"").replace(/(jr|sr|iii|ii|iv)$/, "");

interface Athlete { id: string; fullName: string; jersey?: string; position?: { displayName?: string } }

export function matchPortrait(name: string, roster: Athlete[]): Portrait | null {
  const matches = roster.filter(a => a.fullName && normalize(a.fullName) === normalize(name));
  if (matches.length !== 1 || !/^\d+$/.test(matches[0].id)) return null;
  const { id, jersey, position } = matches[0];
  return { id, jersey, position: position?.displayName };
}

// Roster IDs differ from the odds feed. Never guess an ID from a surname.
export async function getPortrait(team: string, name: string): Promise<Portrait | null> {
  const info = teamFor(team);
  if (!info) return null;
  const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${info.id}/roster`, {
    next: { revalidate: 21600 }, signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) return null;
  const { athletes } = await response.json();
  return Array.isArray(athletes) ? matchPortrait(name, athletes) : null;
}
