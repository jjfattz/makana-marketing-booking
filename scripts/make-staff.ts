/**
 * Gives someone Makana staff access (the Makana HQ workspace). There is no public sign-up, so this is how the
 * first person gets in; after that, staff create accounts from HQ.
 *
 *   node scripts/make-staff.ts someone@example.com "Their Name"
 *
 * Works against whatever platformFromEnv() points at: local .data by default, or production with MAKANA_ENV=prod
 * and the same variables the services use (see infra/README.md).
 */
import { MemoryStore, platformFromEnv } from '@makana/platform';
import { P, userForEmail } from '@makana/api';

const [email, name] = process.argv.slice(2);
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('Usage: node scripts/make-staff.ts <email> "<name>"');
  process.exit(1);
}
const p = await platformFromEnv();
const user = await userForEmail(p, email.toLowerCase(), name || email.split('@')[0]);
await p.db.update(P.user(user.id), { staff: true });
if (p.db instanceof MemoryStore) await p.db.flush();
console.log(`${email} is now Makana staff (${p.config.env}). They sign in at ${p.config.dashboardUrl} with an emailed code.`);
