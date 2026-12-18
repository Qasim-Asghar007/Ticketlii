import { one } from './database.js';

export const demoUsers = [
  ['attendee', 'Ayesha Khan'],
  ['organizer', 'Hamza Ali'],
  ['gate', 'Sara Ahmed'],
  ['admin', 'Zain Malik'],
];

const seedEvents = [
  ['Battle of the Bands', 'GIKI Music Society', 'Music', 'Open Air Theatre', 600, 180, 7, 'bands',
    'A night of live student bands, original tracks, and a crowd that knows every chorus. Bring a friend and pick a spot at the Open Air Theatre as bands take the stage for the final showcase.'],
  ['Build Night', 'IEEE GIKI Student Branch', 'Technology', 'Engineering Labs', 350, 70, 12, 'build',
    'Spend an evening prototyping with fellow students. Bring your own idea or join a team, get hands-on with the lab equipment, and see what you can build by the end of the night.'],
  ['Frame by Frame', 'GIKI Media Club', 'Arts & Culture', 'Student Centre Lawn', 400, 100, 16, 'film',
    'A screening under the stars featuring short films from student filmmakers. Stay for a conversation with the directors after the final screening.'],
];

export async function seedDemo(db) {
  await db.transaction(async tx => {
    for (const [role, name] of demoUsers) {
      await tx.query(
        'INSERT INTO users (id, google_id, name, email, role) VALUES (gen_random_uuid(),$1,$2,$3,$4) ON CONFLICT (google_id) DO NOTHING',
        ['demo-' + role, name, role + '@ticketlii.example', role],
      );
    }
    if (await one(tx, "SELECT name FROM schema_migrations WHERE name='demo-events'")) return;
    const organizer = await one(tx, "SELECT id FROM users WHERE google_id='demo-organizer'");
    const gate = await one(tx, "SELECT id FROM users WHERE google_id='demo-gate'");
    for (const [title, society, category, venue, price, capacity, days, image, description] of seedEvents) {
      const starts = new Date();
      starts.setUTCHours(image === 'build' ? 12 : 14, 0, 0, 0);
      starts.setUTCDate(starts.getUTCDate() + days);
      const deadline = new Date(starts.getTime() - 86400000);
      const event = await one(tx, `INSERT INTO events (id, organizer_id, title, society, category, description, venue,
        starts_at, booking_deadline, price, capacity, receiving_account, account_key, payment_contact, poster_asset, status, was_published)
        VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'published',true) RETURNING id`,
      [organizer.id, title, society, category, description, venue, starts.toISOString(), deadline.toISOString(),
        price, capacity, 'Demo account · sample uploads only', 'democampussociety', 'organizer@ticketlii.example', '/images/' + image + '.webp']);
      await tx.query('INSERT INTO gate_assignments VALUES ($1,$2)', [gate.id, event.id]);
    }
    await tx.query("INSERT INTO schema_migrations VALUES ('demo-events')");
  });
}
