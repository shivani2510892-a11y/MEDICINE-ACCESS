/**
 * SmartMed - Supabase project
 *
 * These two values are PUBLIC by design (they ship to every browser).
 * Data is protected by the Row Level Security rules in supabase/schema.sql.
 * Never put the service_role key or the database password here.
 */
export const supabaseUrl = 'https://kqklipbaqfbyxkyrzqlz.supabase.co';
export const supabaseKey = 'sb_publishable_S9Wk09FkNza1Ct7SgPEBRA_ABicK46h';

export const isConfigured = supabaseUrl.startsWith('https://') && !supabaseKey.startsWith('YOUR_');
