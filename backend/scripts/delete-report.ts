// Deletes ONE report and everything tied to it: its photos, job order,
// assignments, status history, delays, feedback, priority adjustments,
// duplicate flags, Job Order Form (with the signature) and notifications,
// plus its files in Supabase Storage. Other reports are not touched.
//
// Find the report by its job order number, its report id, or a piece of
// its description (the match must find exactly one report):
//
//   npm run reports:delete -- JO-2026-0002              # preview only
//   npm run reports:delete -- "shshsvavaba"             # preview only
//   npm run reports:delete -- JO-2026-0002 --confirm    # really delete (cannot be undone)
import { PrismaClient } from '@prisma/client';

try {
  process.loadEnvFile();
} catch {
  // no .env file: variables come from the environment
}

const prisma = new PrismaClient();

const baseUrl = (process.env.SUPABASE_URL ?? '')
  .trim()
  .replace(/\/+$/, '')
  .replace(/\/(rest|storage)\/v1$/i, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'report-photos';

const isStoragePath = (p: string | null): p is string =>
  !!p && !p.startsWith('/') && !/^https?:/i.test(p);

async function findReport(query: string) {
  const select = {
    id: true,
    description: true,
    status: true,
    createdAt: true,
    reporter: { select: { fullName: true } },
    category: { select: { name: true } },
    location: { select: { building: true, room: true } },
    jobOrder: { select: { id: true, jobOrderNo: true } },
    jobOrderForm: { select: { id: true, signaturePath: true } },
    photos: { select: { storageUrl: true } },
  } as const;
  if (/^JO-\d{4}-\d+$/i.test(query)) {
    const jo = await prisma.jobOrder.findUnique({
      where: { jobOrderNo: query.toUpperCase() },
      select: { reportId: true },
    });
    return jo ? prisma.report.findMany({ where: { id: jo.reportId }, select }) : [];
  }
  if (/^[0-9a-f-]{36}$/i.test(query)) {
    return prisma.report.findMany({ where: { id: query }, select });
  }
  return prisma.report.findMany({
    where: { description: { contains: query, mode: 'insensitive' } },
    select,
  });
}

async function main() {
  const args = process.argv.slice(2);
  const confirm = args.includes('--confirm');
  const query = args.find((a) => !a.startsWith('--'))?.trim();
  if (!query) {
    console.log('Usage: npm run reports:delete -- <JO number | report id | description text> [--confirm]');
    process.exitCode = 1;
    return;
  }

  const found = await findReport(query);
  if (found.length === 0) {
    console.log(`No report matches "${query}". Nothing was deleted.`);
    return;
  }
  if (found.length > 1) {
    console.log(`${found.length} reports match "${query}". Use the job order number or report id instead:`);
    for (const r of found) {
      console.log(`  ${r.id}  ${r.jobOrder?.jobOrderNo ?? '(no job order)'}  ${r.category.name}  "${r.description.slice(0, 60)}"`);
    }
    console.log('Nothing was deleted.');
    process.exitCode = 1;
    return;
  }

  const r = found[0];
  const logPhotos = await prisma.statusLog.findMany({
    where: { reportId: r.id, photoUrl: { not: null } },
    select: { photoUrl: true },
  });
  const files = [
    ...new Set(
      [
        ...r.photos.map((p) => p.storageUrl),
        ...logPhotos.map((l) => l.photoUrl),
        r.jobOrderForm?.signaturePath ?? null,
      ].filter(isStoragePath),
    ),
  ];

  console.log('Report to delete:');
  console.table({
    id: r.id,
    jobOrder: r.jobOrder?.jobOrderNo ?? '(none)',
    category: r.category.name,
    place: `${r.location.building} / ${r.location.room}`,
    reporter: r.reporter.fullName,
    status: r.status,
    sent: r.createdAt.toISOString(),
    description: r.description.slice(0, 80),
    jobOrderForm: r.jobOrderForm ? 'yes' : 'no',
    storageFiles: files.length,
  });

  if (!confirm) {
    console.log('Preview only. Nothing was deleted. Add --confirm to delete this report.');
    return;
  }

  const jobId = r.jobOrder?.id;
  const formId = r.jobOrderForm?.id;
  await prisma.$transaction(async (tx) => {
    await tx.notification.deleteMany({
      where: {
        OR: [
          { reportId: r.id },
          ...(jobId ? [{ jobOrderId: jobId }] : []),
          ...(formId ? [{ formId }] : []),
        ],
      },
    });
    await tx.feedback.deleteMany({ where: { reportId: r.id } });
    await tx.statusLog.deleteMany({ where: { reportId: r.id } });
    await tx.priorityAdjustment.deleteMany({ where: { reportId: r.id } });
    await tx.duplicateFlag.deleteMany({ where: { OR: [{ reportId: r.id }, { candidateId: r.id }] } });
    await tx.jobOrderForm.deleteMany({ where: { reportId: r.id } });
    await tx.reportPhoto.deleteMany({ where: { reportId: r.id } });
    if (jobId) {
      await tx.materialDelay.deleteMany({ where: { jobOrderId: jobId } });
      await tx.jobAssignment.deleteMany({ where: { jobOrderId: jobId } });
      await tx.jobOrder.updateMany({ where: { mergedIntoId: jobId }, data: { mergedIntoId: null } });
      await tx.jobOrder.delete({ where: { id: jobId } });
    }
    await tx.report.updateMany({ where: { duplicateOfId: r.id }, data: { duplicateOfId: null } });
    await tx.report.delete({ where: { id: r.id } });
  });
  console.log('Report deleted from the database.');

  if (files.length === 0) return;
  if (!baseUrl || !key) {
    console.log(`SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set: ${files.length} stored file(s) were left behind.`);
    return;
  }
  const res = await fetch(`${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${key}`, apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: files }),
  });
  console.log(
    res.ok
      ? `Storage: ${files.length} file(s) deleted.`
      : `Storage: could not delete the files (HTTP ${res.status} ${await res.text()}).`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
