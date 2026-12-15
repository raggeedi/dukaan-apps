// Joins every file in supabase/migrations/ (in order) into
// supabase/all-migrations.sql, so a new Supabase project can be set up
// with one paste into the SQL editor.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = 'supabase/migrations';
const parts = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => `\n-- ===== ${f} =====\n${readFileSync(`${dir}/${f}`, 'utf8')}`);
const header =
  '-- ALL migrations in one file, to paste into the Supabase SQL editor once.\n' +
  "-- Made from supabase/migrations/ (run: npm run sql:all). Don't edit by hand.\n";
writeFileSync('supabase/all-migrations.sql', header + parts.join(''));
console.log('Wrote supabase/all-migrations.sql');
