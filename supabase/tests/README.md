# Database tests

`npm run test:db` makes a fresh `dukaan_test` database on Postgres, runs
`supabase-stub.sql` (a small stand-in for the parts of Supabase the migrations
use: the anon / authenticated roles, `auth.users`, `auth.uid()`, pgcrypto),
then every file in `../migrations/` in order, and runs the tests.

- `security.test.ts`: acts as a stranger, another shop's owner, a worker, a
  locked shop and the admin, and checks the database refuses what it must.
- `sync.test.ts`: the phone's tables (`src/db/schema.ts`), the PowerSync rules
  (`powersync/sync-config.yaml`) and the online tables must match.
- `phones.test.ts`: an owner's and two waiters' phones, with and without
  internet, run the app's own code (orders, bills, credit, costs) and send it
  through the real sync code to this database (the phones are in `phones.ts`).

Postgres address: `DATABASE_URL`, default `postgres://postgres:postgres@localhost:5432/postgres`.
Never point it at the real Supabase database: the tests drop and make `dukaan_test`.
