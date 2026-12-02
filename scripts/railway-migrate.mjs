import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000 });
const directory = new URL('../migrations/', import.meta.url);
await client.connect();
try {
  // Serialize schema changes if two Railway instances start together.
  await client.query("SELECT pg_advisory_lock(hashtextextended('dinn:railway:migrations', 0))");
  for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()) {
    const sql = await readFile(new URL(name, directory), 'utf8');
    await client.query(sql.replace(/^\uFEFF/, ''));
    console.log('Applied', name);
  }
  await client.query(await readFile(new URL('./logo-schema.sql', import.meta.url), 'utf8'));
  console.log('Database schema ready');
} finally {
  await client.end();
}
