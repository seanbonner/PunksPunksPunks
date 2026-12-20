#!/usr/bin/env node
// Refresh the paired-punk snapshot using the same resolved ownership source as
// PunkFinder. Wrapping status never affects whether two tokens form a pair.
import { writeFileSync } from "node:fs";

const INDEXER = "https://indexer.punksmarket.app";
const QUERY = `query Pairs($v1After: String, $v2After: String) {
  v1Punks(limit: 1000, orderBy: "punk_id", after: $v1After) {
    items { punk_id owner }
    pageInfo { hasNextPage endCursor }
    totalCount
  }
  punks(limit: 1000, orderBy: "punk_id", after: $v2After) {
    items { punk_id owner }
    pageInfo { hasNextPage endCursor }
    totalCount
  }
}`;
const owners = { v1Punks: new Map(), punks: new Map() };
let v1After = null, v2After = null;
let complete = false;
for (let page = 0; page < 20; page++) {
  const response = await fetch(INDEXER, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { v1After, v2After } }),
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error(`Indexer returned ${response.status}`);
  const { data, errors } = await response.json();
  if (errors?.length) throw new Error(errors.map((e) => e.message).join("; "));
  for (const key of Object.keys(owners)) {
    const result = data[key];
    if (result.totalCount !== 10000) throw new Error(`Unexpected ${key} total`);
    for (const row of result.items) {
      // Keep ids as strings: V1 has three out-of-range claims, including uint256 max.
      const id = row.punk_id;
      if (owners[key].has(id) || !/^0x[0-9a-f]{40}$/i.test(row.owner || "")) {
        throw new Error(`Invalid or repeated ${key} record ${id}`);
      }
      owners[key].set(id, row.owner.toLowerCase());
    }
    if (result.pageInfo.hasNextPage && !result.items.length) throw new Error("Empty indexer page");
  }
  const v1 = data.v1Punks.pageInfo, v2 = data.punks.pageInfo;
  if (!v1.hasNextPage && !v2.hasNextPage) { complete = true; break; }
  // Both collections contain 10,000 records and are paginated in equal batches.
  if (v1.hasNextPage !== v2.hasNextPage || !v1.endCursor || !v2.endCursor ||
      v1.endCursor === v1After || v2.endCursor === v2After) throw new Error("Inconsistent indexer pagination");
  v1After = v1.endCursor;
  v2After = v2.endCursor;
}
if (!complete || Object.values(owners).some((map) => map.size !== 10000)) {
  throw new Error("Incomplete ownership snapshot; existing snapshot left unchanged");
}
// V1 ids 1416, 1838 and 1841 were never claimed. Their absence is expected;
// the three out-of-range V1 claims have no V2 counterpart and cannot be pairs.
const unclaimed = new Set([1416, 1838, 1841]);
const pairs = [];
for (let id = 0; id < 10000; id++) {
  const v1 = owners.v1Punks.get(String(id)), v2 = owners.punks.get(String(id));
  if (!v2 || (!v1 && !unclaimed.has(id))) throw new Error(`Missing ownership for punk ${id}`);
  if (v1 === v2 && v1 !== "0x0000000000000000000000000000000000000000") pairs.push({ id, wallet: v1 });
}
const snapshot = { syncedAt: Math.floor(Date.now() / 1000), source: INDEXER, pairs };
writeFileSync(new URL("../_data/cached/pairs.json", import.meta.url), JSON.stringify(snapshot) + "\n");
console.log(`${pairs.length} pairs in ${new Set(pairs.map((p) => p.wallet)).size} wallets`);
