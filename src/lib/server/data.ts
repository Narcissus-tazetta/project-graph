import { parse } from "yaml";
import { readFileSync, existsSync } from "node:fs";
import { totalOf, type ProjectConfig, type Snapshot, type Source } from "../types";

export const PERIODS = [
  { key: "24h", label: "24h", ms: 24 * 3600_000 },
  { key: "7d", label: "7d", ms: 7 * 24 * 3600_000 },
  { key: "30d", label: "30d", ms: 30 * 24 * 3600_000 },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

export interface DailyPoint {
  /** YYYY-MM-DD (UTC) */
  day: string;
  total: number;
  /** 最新の記録までの途中の値(その日がまだ終わっていない) */
  partial?: boolean;
}

export interface ProjectData {
  id: string;
  name: string;
  links: Partial<Record<Source, string>>;
  total: number;
  sources: Partial<Record<Source, number>>;
  /** 期間に満たない履歴しかないときは null */
  deltas: Record<PeriodKey, number | null>;
  /** 日ごとの終わり(翌日 00:00 UTC)時点の累計 */
  daily: DailyPoint[];
  firstRecordedAt: string | null;
  updatedAt: string | null;
  /** 累計が最後に増えた時刻。まだ増えていなければ記録開始時刻 */
  changedAt: string | null;
}

function readHistory(id: string): Snapshot[] {
  const path = `data/history/${id}.json`;
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Snapshot[]) : [];
}

function linksOf(p: ProjectConfig): ProjectData["links"] {
  return {
    ...(p.github && { github: `https://github.com/${p.github}/releases` }),
    ...(p.modrinth && { modrinth: `https://modrinth.com/project/${p.modrinth}` }),
    ...(p.curseforge && {
      curseforge: `https://www.curseforge.com/projects/${p.curseforge}`,
    }),
  };
}

function delta(history: Snapshot[], periodMs: number): number | null {
  const latest = history.at(-1);
  if (!latest) return null;
  const cutoff = Date.parse(latest.t) - periodMs;
  const base = history.findLast((s) => Date.parse(s.t) <= cutoff);
  return base ? totalOf(latest) - totalOf(base) : null;
}

const DAY_MS = 24 * 3600_000;

/**
 * 各日の終わり(翌日 00:00 UTC)の累計を、前後の記録から線形補間で求める。
 * 取得の実行時刻は数時間〜十数時間ずれるため、「その日の最後の記録」どうしの差では
 * 1日分の幅が日によって変わってしまう。最後の日は最新の記録の値で、partial になる。
 */
function toDaily(history: Snapshot[]): DailyPoint[] {
  if (history.length === 0) return [];
  const pts = history.map((s) => ({ ms: Date.parse(s.t), total: totalOf(s) }));
  const first = pts[0];
  const last = pts.at(-1)!;
  const daily: DailyPoint[] = [];
  let j = 0;
  for (
    let boundary = Math.floor(first.ms / DAY_MS) * DAY_MS + DAY_MS;
    boundary <= last.ms;
    boundary += DAY_MS
  ) {
    while (pts[j + 1].ms < boundary) j++;
    const a = pts[j];
    const b = pts[j + 1];
    const total = Math.round(a.total + ((b.total - a.total) * (boundary - a.ms)) / (b.ms - a.ms));
    daily.push({ day: new Date(boundary - DAY_MS).toISOString().slice(0, 10), total });
  }
  if (last.ms % DAY_MS !== 0) {
    daily.push({
      day: new Date(last.ms).toISOString().slice(0, 10),
      total: last.total,
      partial: true,
    });
  }
  return daily;
}

function lastChangedAt(history: Snapshot[]): string | null {
  for (let i = history.length - 1; i > 0; i--) {
    if (totalOf(history[i]) !== totalOf(history[i - 1])) return history[i].t;
  }
  return history[0]?.t ?? null;
}

export function loadProjects(): ProjectData[] {
  const config = parse(readFileSync("projects.yml", "utf8")) as { projects: ProjectConfig[] };
  return config.projects.map((p) => {
    const history = readHistory(p.id);
    const latest = history.at(-1);
    return {
      id: p.id,
      name: p.name,
      links: linksOf(p),
      total: latest ? totalOf(latest) : 0,
      sources: latest?.sources ?? {},
      deltas: Object.fromEntries(
        PERIODS.map((x) => [x.key, delta(history, x.ms)]),
      ) as ProjectData["deltas"],
      daily: toDaily(history),
      firstRecordedAt: history[0]?.t ?? null,
      updatedAt: latest?.t ?? null,
      changedAt: lastChangedAt(history),
    };
  });
}
