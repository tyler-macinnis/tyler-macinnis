// Renders running-total contribution graphs into profile/contrib-*.svg.
// Usage: GITHUB_TOKEN=... node .github/scripts/contrib-graph.mjs
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const USER = 'tyler-macinnis';
const PERIODS = [
  { file: 'all', label: 'All time', days: Infinity },
  { file: '1y', label: 'Last year', days: 365 },
  { file: '90d', label: 'Last 90 days', days: 90 },
  { file: '30d', label: 'Last 30 days', days: 30 },
];

const cumulative = (counts) => { let t = 0; return counts.map((c) => (t += c)); };
assert.deepEqual(cumulative([1, 0, 2, 3]), [1, 1, 3, 6]);

async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GraphQL failed: ${res.status} ${JSON.stringify(json.errors ?? json)}`);
  return json.data;
}

// contributionsCollection spans at most one year, so fetch each calendar year.
async function fetchDays() {
  const { user } = await gql(`query($u:String!){user(login:$u){contributionsCollection{contributionYears}}}`, { u: USER });
  const years = [...user.contributionsCollection.contributionYears].sort();
  const days = [];
  for (const y of years) {
    const data = await gql(
      `query($u:String!,$f:DateTime!,$t:DateTime!){user(login:$u){contributionsCollection(from:$f,to:$t){
        contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`,
      { u: USER, f: `${y}-01-01T00:00:00Z`, t: `${y}-12-31T23:59:59Z` },
    );
    for (const w of data.user.contributionsCollection.contributionCalendar.weeks)
      for (const d of w.contributionDays) days.push(d);
  }
  const today = new Date().toISOString().slice(0, 10);
  const all = days.filter((d) => d.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  // Start "All time" at the first contribution, not at Jan 1 of the join year.
  const first = all.findIndex((d) => d.contributionCount > 0);
  return first > 0 ? all.slice(first) : all;
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v / 4));
  return [1, 2, 2.5, 5, 10].map((m) => m * p * 4).find((n) => n >= v);
}

const fmtDate = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fmtNum = (n) => n.toLocaleString('en-US');

function render(days, label) {
  const W = 800, H = 240, L = 56, R = 24, T = 64, B = 34;
  const pw = W - L - R, ph = H - T - B;
  const totals = cumulative(days.map((d) => d.contributionCount));
  const total = totals.at(-1) ?? 0;
  const max = niceMax(total);
  const x = (i) => L + (days.length > 1 ? (i / (days.length - 1)) * pw : pw);
  const y = (v) => T + ph - (v / max) * ph;
  const pts = totals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const line = `M${L},${y(0)} L${pts.join(' L')}`;
  const area = `${line} L${x(days.length - 1).toFixed(1)},${y(0)} Z`;

  const grid = [0, 1, 2, 3, 4].map((k) => {
    const v = (max / 4) * k;
    return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/>` +
      `<text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" class="axis">${fmtNum(v)}</text>`;
  }).join('');
  const mid = Math.floor((days.length - 1) / 2);
  const xLabels = [[0, 'start'], [mid, 'middle'], [days.length - 1, 'end']]
    .map(([i, a]) => `<text x="${x(i)}" y="${H - 12}" text-anchor="${a}" class="axis">${fmtDate(days[i].date)}</text>`).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
<title id="t">${USER} contributions, ${label}</title>
<desc id="d">${fmtNum(total)} contributions from ${fmtDate(days[0].date)} to ${fmtDate(days.at(-1).date)}</desc>
<style>
.title{font:600 18px 'Segoe UI',Ubuntu,Sans-Serif;fill:#58A6FF}
.sub{font:400 13px 'Segoe UI',Ubuntu,Sans-Serif;fill:#8B949E}
.big{font:700 26px 'Segoe UI',Ubuntu,Sans-Serif;fill:#C3D1D9}
.axis{font:400 11px 'Segoe UI',Ubuntu,Sans-Serif;fill:#8B949E}
.grid{stroke:#21262D;stroke-width:1}
.line{fill:none;stroke:#58A6FF;stroke-width:2;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;animation:draw 1.6s ease-out forwards}
.area{opacity:0;animation:fade .8s ease-in .9s forwards}
@keyframes draw{to{stroke-dashoffset:0}}
@keyframes fade{to{opacity:1}}
</style>
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#58A6FF" stop-opacity=".35"/><stop offset="1" stop-color="#58A6FF" stop-opacity="0"/></linearGradient></defs>
<rect width="${W}" height="${H}" rx="4.5" fill="#0D1117"/>
<text x="24" y="34" class="title">Contributions · ${label}</text>
<text x="24" y="52" class="sub">running total</text>
<text x="${W - R}" y="40" text-anchor="end" class="big">${fmtNum(total)}</text>
${grid}
<path d="${area}" fill="url(#g)" class="area"/>
<path d="${line}" class="line" pathLength="1"/>
${xLabels}
</svg>
`;
}

const all = await fetchDays();
// Compact daily feed for the interactive graph on tyler-macinnis.github.io. Days are consecutive, so only the start date is stored.
all.forEach((d, i) => i && assert.equal(Date.parse(d.date) - Date.parse(all[i - 1].date), 864e5, `gap before ${d.date}`));
writeFileSync('profile/contributions.json', JSON.stringify({ start: all[0].date, counts: all.map((d) => d.contributionCount) }) + '\n');
for (const p of PERIODS) {
  const days = Number.isFinite(p.days) ? all.slice(-p.days) : all;
  writeFileSync(`profile/contrib-${p.file}.svg`, render(days, p.label));
  console.log(`profile/contrib-${p.file}.svg: ${days.length} days, ${fmtNum(cumulative(days.map((d) => d.contributionCount)).at(-1))} contributions`);
}
