// Draws a GitHub-style contribution card (dark + light) for a public profile.
// Usage: GH_USER=name node scripts/render-contributions.mjs [outDir]
import { mkdir, writeFile } from "node:fs/promises";

const user = process.env.GH_USER ?? process.argv[2];
const outDir = process.env.OUT_DIR ?? process.argv[3] ?? "assets";
if (!user) {
  console.error("Set GH_USER to the profile whose contributions to draw.");
  process.exit(1);
}

const res = await fetch(`https://github.com/users/${user}/contributions`, {
  headers: { "user-agent": "profile-contribution-card" },
});
if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
const html = await res.text();

// Counts live in the tooltips, levels (0-4) and dates on the cells.
const counts = new Map();
for (const m of html.matchAll(/<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
  const n = /^(\d+)\s+contribution/.exec(m[2].trim());
  counts.set(m[1], n ? Number(n[1]) : 0);
}
const attr = (tag, name) => new RegExp(`(?<![\\w-])${name}="([^"]*)"`).exec(tag)?.[1];
const days = [];
for (const m of html.matchAll(/<td\b[^>]*ContributionCalendar-day[^>]*>/g)) {
  const date = attr(m[0], "data-date");
  const level = Number(attr(m[0], "data-level"));
  if (!date || !(level >= 0 && level <= 4)) continue;
  days.push({ date: new Date(`${date}T00:00:00Z`), level, count: counts.get(attr(m[0], "id")) ?? 0 });
}
// A markup change should fail the run, not publish an empty card.
if (days.length < 300) throw new Error(`Only ${days.length} days parsed; GitHub's markup may have changed`);
days.sort((a, b) => a.date - b.date);

const DAY = 86_400_000;
const first = days[0].date.getTime() - days[0].date.getUTCDay() * DAY; // the Sunday that starts week 0
const cols = Math.floor((days.at(-1).date.getTime() - first) / (7 * DAY)) + 1;
const total = days.reduce((sum, d) => sum + d.count, 0);

const CELL = 11, PITCH = 14, PAD = 24, LABEL_W = 34, GRID_TOP = 80;
const gridW = cols * PITCH - (PITCH - CELL);
const W = PAD + LABEL_W + gridW + PAD;
const H = GRID_TOP + 7 * PITCH + 56;
const gridX = PAD + LABEL_W;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabels = [];
let prev = -1;
for (let c = 0; c < cols; c++) {
  const month = new Date(first + c * 7 * DAY).getUTCMonth();
  if (month !== prev) monthLabels.push({ c, text: MONTHS[month] });
  prev = month;
}
if (monthLabels.length > 1 && monthLabels[1].c - monthLabels[0].c < 3) monthLabels.shift();

const themes = {
  dark: {
    bg: "#0d1117", border: "#30363d", text: "#e6edf3", muted: "#8b949e", cellEdge: "none",
    levels: ["#151b23", "#033a16", "#196c2e", "#2ea043", "#56d364"],
  },
  light: {
    bg: "#ffffff", border: "#d1d9e0", text: "#1f2328", muted: "#59636e", cellEdge: "rgba(31,35,40,0.06)",
    levels: ["#ebedf0", "#9be9a8", "#40c463", "#30a14e", "#216e39"],
  },
};

function render(t) {
  const font = `font-family="-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"`;
  const cells = days
    .map((d) => {
      const c = Math.floor((d.date.getTime() - first) / (7 * DAY));
      const x = gridX + c * PITCH, y = GRID_TOP + d.date.getUTCDay() * PITCH;
      const edge = t.cellEdge === "none" ? "" : ` stroke="${t.cellEdge}" stroke-width="1"`;
      return `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2" fill="${t.levels[d.level]}"${edge}/>`;
    })
    .join("\n    ");
  const months = monthLabels
    .map((m) => `<text x="${gridX + m.c * PITCH}" y="${GRID_TOP - 10}" fill="${t.muted}" font-size="12" ${font}>${m.text}</text>`)
    .join("\n    ");
  const weekdays = [[1, "Mon"], [3, "Wed"], [5, "Fri"]]
    .map(([row, label]) => `<text x="${PAD}" y="${GRID_TOP + row * PITCH + 9.5}" fill="${t.muted}" font-size="12" ${font}>${label}</text>`)
    .join("\n    ");
  const legendY = GRID_TOP + 7 * PITCH + 30;
  const swatchX = gridX + gridW - 4 * PITCH - CELL - 36;
  const swatches = t.levels
    .map((fill, i) => `<rect x="${swatchX + i * PITCH}" y="${legendY - 10}" width="${CELL}" height="${CELL}" rx="2" fill="${fill}"/>`)
    .join("\n    ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">
  <title>${total} contributions in the last year</title>
  <desc>Contribution calendar of the work account ${user}, one square per day.</desc>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="6" fill="${t.bg}" stroke="${t.border}"/>
  <text x="${PAD}" y="38" fill="${t.text}" font-size="16" font-weight="600" ${font}>${total} contributions in the last year</text>
  <g>
    ${months}
    ${weekdays}
    ${cells}
  </g>
  <g>
    <text x="${swatchX - 8}" y="${legendY}" text-anchor="end" fill="${t.muted}" font-size="12" ${font}>Less</text>
    ${swatches}
    <text x="${swatchX + 5 * PITCH + 4}" y="${legendY}" fill="${t.muted}" font-size="12" ${font}>More</text>
  </g>
</svg>
`;
}

await mkdir(outDir, { recursive: true });
for (const [name, theme] of Object.entries(themes)) {
  await writeFile(`${outDir}/contributions-${name}.svg`, render(theme));
}
console.log(`${user}: ${total} contributions, ${cols} weeks -> ${outDir}/contributions-{dark,light}.svg`);
