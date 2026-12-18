import { configuration } from './config.js';
import { all, audit, migrate, openDatabase } from './database.js';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw new Error('Usage: npm run admin -- person@example.com');
const db = await openDatabase(await configuration());
try {
  await migrate(db);
  await db.transaction(async tx => {
    const users = await all(tx, 'SELECT id,role FROM users WHERE lower(email)=$1 FOR UPDATE', [email]);
    if (users.length !== 1) throw new Error('Exactly one existing Google account must match the email.');
    const user = users[0];
    if (user.role === 'admin') return;
    await tx.query("UPDATE users SET role='admin' WHERE id=$1", [user.id]);
    await tx.query('DELETE FROM gate_assignments WHERE user_id=$1', [user.id]);
    await audit(tx, user.id, 'role_changed', 'user', user.id, { from: user.role, to: 'admin', provisionedBy: 'server operator' });
  });
  console.log('Administrator role provisioned.');
} finally {
  await db.close();
}
