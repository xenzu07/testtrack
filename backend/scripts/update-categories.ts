// Brings the report categories in the database in line with
// prisma/categories-data.ts: renames or creates each category, moves the
// reports of merged (older) categories onto it, and removes the emptied ones.
//
//   npm run categories:update               preview only (changes nothing)
//   npm run categories:update -- --confirm  apply (one transaction)
//
// Safe to run more than once. Job Order Forms are not touched: they keep the
// category name they were signed with.

import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { CATEGORIES } from '../prisma/categories-data';

const prisma = new PrismaClient();
const apply = process.argv.includes('--confirm');

async function main() {
  const units = new Map((await prisma.tradeUnit.findMany()).map((u) => [u.name, u.id]));
  for (const c of CATEGORIES) {
    if (!units.has(c.unit)) throw new Error(`Trade unit "${c.unit}" does not exist`);
  }
  const existing = await prisma.issueCategory.findMany({
    include: { _count: { select: { reports: true } }, defaultTradeUnit: true },
  });
  const byName = new Map(existing.map((c) => [c.name, c]));
  const keep = new Set(CATEGORIES.map((c) => c.name));

  const plan: string[] = [];
  const steps: ((tx: Omit<PrismaClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'>) => Promise<unknown>)[] = [];

  for (const spec of CATEGORIES) {
    const unitId = units.get(spec.unit)!;
    const olds = (spec.from ?? []).map((n) => byName.get(n)).filter((c) => c && !keep.has(c.name)) as typeof existing;
    const current = byName.get(spec.name);
    // the category to keep: the one with the new name, else the first old one (renamed)
    const target = current ?? olds[0];
    if (!target) {
      plan.push(`+ add      "${spec.name}" -> ${spec.unit}, severity ${spec.severity}`);
      steps.push((tx) => tx.issueCategory.create({ data: { name: spec.name, defaultTradeUnitId: unitId, severity: spec.severity } }));
      continue;
    }
    if (target.name !== spec.name) plan.push(`~ rename   "${target.name}" -> "${spec.name}" (${target._count.reports} report(s))`);
    if (target.defaultTradeUnitId !== unitId || target.severity !== spec.severity) {
      plan.push(`~ set      "${spec.name}": ${target.defaultTradeUnit.name} sev ${target.severity} -> ${spec.unit} sev ${spec.severity}`);
    }
    if (target.name !== spec.name || target.defaultTradeUnitId !== unitId || target.severity !== spec.severity) {
      steps.push((tx) =>
        tx.issueCategory.update({ where: { id: target.id }, data: { name: spec.name, defaultTradeUnitId: unitId, severity: spec.severity } }),
      );
    }
    for (const old of olds) {
      if (old.id === target.id) continue;
      plan.push(`> merge    "${old.name}" into "${spec.name}" (${old._count.reports} report(s) move), then remove it`);
      steps.push((tx) => tx.report.updateMany({ where: { categoryId: old.id }, data: { categoryId: target.id } }));
      steps.push((tx) => tx.issueCategory.delete({ where: { id: old.id } }));
    }
  }

  // anything else no longer in the list
  const merged = new Set(CATEGORIES.flatMap((c) => c.from ?? []));
  for (const c of existing) {
    if (!keep.has(c.name) && !merged.has(c.name)) {
      plan.push(`! not in the list: "${c.name}" (${c._count.reports} report(s)) - left as is; add it to "from" of a category to merge it`);
    }
  }

  console.log(plan.length ? plan.join('\n') : 'Categories already match prisma/categories-data.ts');
  if (!apply) {
    console.log('\nPreview only. Nothing was changed. Run with -- --confirm to apply.');
    return;
  }
  await prisma.$transaction(async (tx) => {
    for (const s of steps) await s(tx);
  });
  const after = await prisma.issueCategory.findMany({
    include: { _count: { select: { reports: true } }, defaultTradeUnit: true },
    orderBy: { name: 'asc' },
  });
  console.log('\nApplied. Categories now:');
  for (const c of after) console.log(`  ${String(c._count.reports).padStart(3)} report(s)  ${c.name}  ->  ${c.defaultTradeUnit.name}, severity ${c.severity}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
