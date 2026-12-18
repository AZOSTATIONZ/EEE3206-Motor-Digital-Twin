/** Alarm level ordering and helpers (LabVIEW-Design.md section 21: Normal < Info < Warning < Alarm < Critical). */
import { LEVELS, type Level } from "./schema.js";

export function levelRank(level: Level): number {
  return LEVELS.indexOf(level);
}

export function worstLevel(levels: Iterable<Level>): Level {
  let worst: Level = "Normal";
  for (const l of levels) if (levelRank(l) > levelRank(worst)) worst = l;
  return worst;
}

export function isAtLeast(level: Level, threshold: Level): boolean {
  return levelRank(level) >= levelRank(threshold);
}
