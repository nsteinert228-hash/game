import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";

const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
const RESERVED = ["admin", "administrator", "system", "moderator", "dailypick", "balluptop", "ball_up_top", "support", "deleted"];

export function displayNameProblem(name: string): string | null {
  if (name.length < 3 || name.length > 20) return "Display name must be 3 to 20 characters";
  if (!/^[A-Za-z0-9_.-]+$/.test(name)) return "Use letters, numbers, dot, dash or underscore";
  if (matcher.hasMatch(name)) return "Please choose a different display name";
  if (RESERVED.some((r) => name.toLowerCase().includes(r))) return "That display name is reserved";
  return null;
}
