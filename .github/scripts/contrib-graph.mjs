// Writes daily contribution counts to profile/contributions.json for the interactive graph on tyler-macinnis.github.io.
// Usage: GITHUB_TOKEN=... node .github/scripts/contrib-graph.mjs
import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const USER = 'tyler-macinnis';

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

const all = await fetchDays();
// Days are consecutive, so only the start date is stored.
all.forEach((d, i) => i && assert.equal(Date.parse(d.date) - Date.parse(all[i - 1].date), 864e5, `gap before ${d.date}`));
writeFileSync('profile/contributions.json', JSON.stringify({ start: all[0].date, counts: all.map((d) => d.contributionCount) }) + '\n');
console.log(`profile/contributions.json: ${all.length} days`);
