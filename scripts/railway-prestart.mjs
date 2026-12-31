// Railway starts this service through npm. Local previews can run without Postgres.
if (process.env.RAILWAY_SERVICE_ID) {
  if (!process.env.DATABASE_URL) throw new Error('Railway startup requires DATABASE_URL for migrations');
  await import('./start-captions.mjs');
  await import('./railway-migrate.mjs');
}
