import { expect, it } from "vitest";
import { matchPortrait } from "@/lib/portrait";
import { teamFor } from "@/lib/teams";

it("matches accented names and suffixes but never guesses an ambiguous player", () => {
  const athlete = { fullName: "Nikola Jokić", id: "3112335", jersey:"15" };
  expect(matchPortrait("Nikola Jokic", [athlete])).toMatchObject({ id: athlete.id, jersey:"15" });
  expect(matchPortrait("Nikola Jokic Jr.", [athlete, athlete])).toBeNull();
  expect(matchPortrait("Nikola Jovic", [athlete])).toBeNull();
});

it("maps NBA team names and leaves manual cards alone", () => {
  expect(teamFor("Los Angeles Clippers")).toEqual(teamFor("LA Clippers"));
  expect(teamFor("San Antonio Spurs")?.code).toBe("SAS");
  expect(teamFor("Harbor City Gulls")).toBeNull();
});
