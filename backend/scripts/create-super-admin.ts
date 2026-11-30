// Creates the first Super Admin (and optionally a Developer) without putting
// any credentials in the code.
//
//   SUPER_ADMIN_EMAIL=... SUPER_ADMIN_PASSWORD=... npm run superadmin:create
//   npm run superadmin:create               # asks for the values when they are not set
//   npm run superadmin:create -- --promote  # make an EXISTING account Super Admin
//
// Optional: SUPER_ADMIN_NAME (default "Super Admin"). Outside production also
// DEVELOPER_EMAIL / DEVELOPER_PASSWORD / DEVELOPER_NAME for one Developer.
// New accounts must change their password at first sign-in. Every creation is
// written to the audit log. Safe to re-run: an existing Super Admin is left as is.
import { PrismaClient, Role } from '@prisma/client';
import { createInterface } from 'readline';
import { hashPassword } from '../src/auth/password';
import { appEnv } from '../src/auth/permissions';

try {
  process.loadEnvFile();
} catch {
  // no .env file: variables come from the environment
}

const prisma = new PrismaClient();

function ask(question: string, hidden = false): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) {
    // do not echo the password
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
      if (s.includes(question)) process.stdout.write(s);
    };
  }
  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    }),
  );
}

// the same rule as every password set in the app (src/auth/password.ts)
function passwordProblem(p: string): string | null {
  if (p.length < 8) return 'at least 8 characters';
  if (Buffer.byteLength(p, 'utf8') > 72) return 'at most 72 bytes';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'at least one letter and one number';
  return null;
}

async function value(env: string, question: string, hidden = false) {
  const v = process.env[env]?.trim();
  if (v) return v;
  if (!process.stdin.isTTY) throw new Error(`${env} is not set (and there is no terminal to ask)`);
  return ask(question, hidden);
}

async function ensure(role: Role, emailEnv: string, passwordEnv: string, nameEnv: string, promote: boolean) {
  const label = role === Role.SUPER_ADMIN ? 'Super Admin' : 'Developer';
  const email = (await value(emailEnv, `${label} email: `)).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(`${emailEnv}: not a valid email`);

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing?.role === role) {
    console.log(`${email} is already a ${label}. Nothing changed.`);
    return;
  }
  if (existing && !promote) {
    throw new Error(`${email} already exists as ${existing.role}. Re-run with --promote to make it ${label}.`);
  }
  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      // the role change ends its sessions
      data: { role, isActive: true, tradeUnitId: null, userType: null, tokenVersion: { increment: 1 } },
    });
    await prisma.auditLog.create({
      data: { action: 'account.bootstrap_promote', targetType: 'user', targetId: existing.id, changes: { from: existing.role, to: role } },
    });
    console.log(`${email} is now ${label} (password unchanged).`);
    return;
  }

  const password = await value(passwordEnv, `${label} password: `, true);
  const problem = passwordProblem(password);
  if (problem) throw new Error(`${passwordEnv}: the password needs ${problem}`);
  const fullName = process.env[nameEnv]?.trim() || label;
  const user = await prisma.user.create({
    data: { fullName, email, passwordHash: await hashPassword(password), role, mustChangePassword: true },
  });
  await prisma.auditLog.create({
    data: { action: 'account.bootstrap_create', targetType: 'user', targetId: user.id, changes: { email, role } },
  });
  console.log(`Created ${label} ${email}. They must choose a new password at first sign-in.`);
}

async function main() {
  const promote = process.argv.includes('--promote');
  await ensure(Role.SUPER_ADMIN, 'SUPER_ADMIN_EMAIL', 'SUPER_ADMIN_PASSWORD', 'SUPER_ADMIN_NAME', promote);
  if (process.env.DEVELOPER_EMAIL) {
    if (appEnv() === 'production') console.log('DEVELOPER_EMAIL is ignored in production.');
    else await ensure(Role.DEVELOPER, 'DEVELOPER_EMAIL', 'DEVELOPER_PASSWORD', 'DEVELOPER_NAME', promote);
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
