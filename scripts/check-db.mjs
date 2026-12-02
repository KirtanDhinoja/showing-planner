import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL ?? '';
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

console.log('project host:', url ? new URL(url).host : 'MISSING');
console.log(
  'key type:',
  key.startsWith('sb_secret_') ? 'secret key (good)'
    : key.startsWith('sb_publishable_') ? 'PUBLISHABLE key (wrong one)'
    : key.startsWith('eyJ') ? 'legacy JWT (role unknown)'
    : key ? 'unrecognised format'
    : 'MISSING',
);

const sb = createClient(url, key, { auth: { persistSession: false } });

for (const table of ['weather_cache', 'showings']) {
  const { data, error, status } = await sb.from(table).select('*').limit(1);
  console.log(
    table,
    'HTTP',
    status,
    error ? `FAILED: ${error.message} (${error.code})` : `OK, rows returned: ${data.length}`,
  );
}