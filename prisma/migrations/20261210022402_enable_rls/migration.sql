-- Supabase exposes the public schema through its Data API. Row Level Security with no
-- policies blocks that path completely. The app connects as the table owner, which
-- bypasses RLS, so Prisma is unaffected.
-- Every later migration that creates a table must enable RLS on the new table as well.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
