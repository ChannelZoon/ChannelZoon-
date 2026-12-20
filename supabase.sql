-- ============================================================
-- ChannelZoon — הקמת מסד הנתונים ב-Supabase
-- להריץ פעם אחת: Supabase Dashboard -> SQL Editor -> הדבק -> Run
-- ============================================================

-- טבלת הערוצים
create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 60),
  url text not null unique check (url ~ '^https?://'),
  description text not null check (char_length(description) between 10 and 300),
  category text not null check (category in (
    'הארי פוטר','חדשות','ספורט','מוזיקה','גיימינג','סרטים וסדרות',
    'הומור','לימודים','טכנולוגיה','אוכל','אחר'
  )),
  image_url text,
  status text not null default 'pending' check (status in ('pending','approved')),
  created_at timestamptz not null default now()
);

-- הפעלת Row Level Security
alter table public.channels enable row level security;

-- 1) קריאה ציבורית: רק ערוצים מאושרים
drop policy if exists "public read approved" on public.channels;
create policy "public read approved"
  on public.channels for select
  to anon, authenticated
  using (status = 'approved');

-- 2) הוספה ציבורית: רק כ-pending (אי אפשר לאשר את עצמך)
drop policy if exists "public submit pending" on public.channels;
create policy "public submit pending"
  on public.channels for insert
  to anon, authenticated
  with check (status = 'pending');

-- 3) ניהול: רק משתמש מחובר (האדמין).
-- חשוב: ב-Supabase יש לכבות הרשמה ציבורית
-- (Authentication -> Sign In / Providers -> Email -> כבה "Allow new users to sign up")
-- וליצור ידנית משתמש אחד בלבד לטל, כדי שרק הוא יהיה authenticated.
drop policy if exists "admin read all" on public.channels;
create policy "admin read all"
  on public.channels for select
  to authenticated
  using (true);

drop policy if exists "admin update" on public.channels;
create policy "admin update"
  on public.channels for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "admin delete" on public.channels;
create policy "admin delete"
  on public.channels for delete
  to authenticated
  using (true);

-- ============================================================
-- אחסון תמונות ערוצים (Storage)
-- ============================================================
insert into storage.buckets (id, name, public)
values ('channel-images', 'channel-images', true)
on conflict (id) do nothing;

-- קריאת תמונות: ציבורית (התמונות מופיעות באתר)
drop policy if exists "public read channel images" on storage.objects;
create policy "public read channel images"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'channel-images');

-- העלאת תמונה: ציבורית (חלק מטופס ההוספה, לפני אישור)
drop policy if exists "public upload channel images" on storage.objects;
create policy "public upload channel images"
  on storage.objects for insert
  to anon, authenticated
  with check (bucket_id = 'channel-images');

-- מחיקת תמונות: רק אדמין מחובר
drop policy if exists "admin delete channel images" on storage.objects;
create policy "admin delete channel images"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'channel-images');

-- ============================================================
-- אופציונלי: הערוץ הראשון של טל, כבר מאושר.
-- להסיר את ה--- מתחילת השורות ולהריץ, או להוסיף דרך האתר ולאשר.
-- ============================================================
-- insert into public.channels (name, url, description, category, status)
-- values (
--   'Gryffindor Empire 🦁',
--   'https://whatsapp.com/channel/0029Vb8YSq7BVJky8DpkoF31',
--   'ערוץ הארי פוטר בעברית: חדשות על הסדרה החדשה, משחקים, חידות ועדכונים כל יום 🦁⚡',
--   'הארי פוטר',
--   'approved'
-- )
-- on conflict (url) do nothing;
