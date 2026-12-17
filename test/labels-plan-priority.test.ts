import assert from "node:assert/strict";
import { test } from "node:test";
import { SCHEME_ID } from "../src/itemhash.ts";
import { applyLabels } from "../src/labels/github.ts";
import { countPlan, planLabels } from "../src/labels/plan.ts";
import { T0, world } from "./world-db.ts";

test("the label plan counts priority work that the apply dry run would do", async (t) => {
  const w = await (await world()).repo();
  const { db } = w;
  t.after(() => db.close());
  await w.pr(1, { label: "bugfix" });
  await w.pr(2, { label: "bugfix" });
  await w.pr(3, { label: "bugfix" });
  await w.pr(4, { label: "bugfix" });
  await w.issue(5, { label: "bugfix", impact: "P2" });
  await db.run(db.k.updateTable("items").set({ embed_hash: "current", class_hash: "class", class_scheme: SCHEME_ID }).where("repo", "=", "app"));
  for (const [number, labels] of [[1, ["bugfix"]], [2, ["performance"]], [3, ["bugfix"]], [4, ["bugfix", "High"]], [5, ["bugfix"]]] as const) {
    await db.run(db.k.updateTable("items").set({ labels: JSON.stringify(labels) }).where("repo", "=", "app").where("number", "=", number));
  }
  await db.run(db.k.insertInto("item_priority").values([1, 2, 3, 4].map((number) => ({
    repo: "app", number, text_hash: number === 3 ? "previous" : "current", impact: "P2", score: 0, model: "jev", at: T0,
  }))));

  const dryRun = await applyLabels(db, w.gh.querier, "app", { runId: "r1", apply: false });
  const rows = await planLabels(db, "app", "r1");
  const byNumber = new Map(rows.map((row) => [row.number, row]));
  assert.equal(dryRun.planned, 2);
  assert.equal(countPlan(rows).toAdd, dryRun.planned);
  assert.deepEqual(byNumber.get(1)?.add, ["normal"]);
  assert.deepEqual(byNumber.get(2)?.add, ["normal"]);
  assert.match(byNumber.get(2)?.note ?? "", /performance/);
  for (const number of [3, 4, 5]) assert.equal(byNumber.get(number)?.status, "already");
  assert.deepEqual(w.gh.writes, []);
});
