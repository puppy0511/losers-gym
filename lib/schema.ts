export const SCHEMA = `
create table if not exists crew(
  id int primary key default 1 check (id = 1),
  name text not null, invite_code text not null, created_at timestamptz not null);
create table if not exists users(
  id serial primary key, name text not null, name_key text not null unique,
  pass_hash text not null, color int not null, is_admin boolean not null default false,
  created_at timestamptz not null);
create table if not exists sessions(
  token_hash text primary key, user_id int not null references users(id) on delete cascade,
  expires_at timestamptz not null);
create table if not exists login_attempts(name_key text not null, at timestamptz not null);
create table if not exists goals(
  id serial primary key, user_id int not null references users(id) on delete cascade,
  kind text not null check (kind in ('gym','weight','custom')), title text not null,
  per_week int not null check (per_week between 1 and 7),
  start_weight double precision, target_weight double precision,
  start_week date not null, warmup boolean not null, end_week date,
  created_at timestamptz not null);
create table if not exists stakes(
  id serial primary key, text text not null, created_by int references users(id) on delete set null);
create unique index if not exists stakes_text on stakes(lower(text));
create table if not exists stake_choices(
  user_id int not null references users(id) on delete cascade, from_week date not null,
  stake_id int not null references stakes(id), primary key(user_id, from_week));
create table if not exists signs(day date primary key, sign text not null);
create table if not exists debts(
  id serial primary key, user_id int not null references users(id) on delete cascade,
  week date not null, text text not null, settled_at timestamptz, unique(user_id, week));
create table if not exists proofs(
  id serial primary key, user_id int not null references users(id) on delete cascade,
  goal_id int references goals(id) on delete cascade, debt_id int references debts(id) on delete cascade,
  day date not null, week date not null, sign text not null, note text not null default '',
  weight double precision, status text not null default 'pending' check (status in ('pending','valid','invalid')),
  created_at timestamptz not null, decided_at timestamptz,
  check ((goal_id is null) <> (debt_id is null)));
create unique index if not exists proofs_debt on proofs(debt_id) where status <> 'invalid';
create index if not exists proofs_created on proofs(created_at desc);
create table if not exists photos(
  proof_id int not null references proofs(id) on delete cascade, mime text not null, data bytea not null);
-- Mehrere Fotos pro Beweis, pos bestimmt die Reihenfolge.
alter table photos add column if not exists pos int not null default 0;
alter table photos drop constraint if exists photos_pkey;
create unique index if not exists photos_pos on photos(proof_id, pos);
create table if not exists votes(
  proof_id int not null references proofs(id) on delete cascade,
  user_id int not null references users(id) on delete cascade,
  ok boolean not null, reason text not null default '', week date not null, created_at timestamptz not null,
  primary key(proof_id, user_id));
create table if not exists comments(
  id serial primary key, proof_id int not null references proofs(id) on delete cascade,
  user_id int not null references users(id) on delete cascade, text text not null, created_at timestamptz not null);
create table if not exists reactions(
  proof_id int not null references proofs(id) on delete cascade,
  user_id int not null references users(id) on delete cascade, emoji text not null,
  primary key(proof_id, user_id, emoji));
create table if not exists pauses(
  user_id int not null references users(id) on delete cascade, week date not null,
  reason text not null, primary key(user_id, week));
create table if not exists week_results(
  user_id int not null references users(id) on delete cascade, week date not null,
  status text not null, done int not null, total int not null, points int not null, streak int not null,
  primary key(user_id, week));
create table if not exists events(
  id serial primary key, kind text not null, user_id int not null references users(id) on delete cascade,
  text text not null, created_at timestamptz not null);

create table if not exists avatars(
  user_id int primary key references users(id) on delete cascade, mime text not null, data bytea not null, version int not null);

create table if not exists push_keys(id int primary key default 1 check (id = 1), public text not null, private text not null);
-- An die Anmeldung gebunden: Abmelden beendet auch die Benachrichtigungen auf dem Gerät.
create table if not exists push_subs(
  endpoint text primary key, user_id int not null references users(id) on delete cascade,
  session text not null references sessions(token_hash) on delete cascade, p256dh text not null, auth text not null);
create table if not exists outbox(
  id serial primary key, user_id int not null references users(id) on delete cascade,
  title text not null, body text not null, url text not null, tag text not null, created_at timestamptz not null);
create table if not exists nudges(
  from_user int not null references users(id) on delete cascade, to_user int not null references users(id) on delete cascade,
  day date not null, kind text not null, at timestamptz not null default now());
-- Früher galt einmal pro Tag, jetzt zählt die letzte Stunde.
alter table nudges drop constraint if exists nudges_pkey;
alter table nudges add column if not exists at timestamptz not null default now();
alter table nudges add column if not exists text text not null default '';
create table if not exists reminders(day date primary key);
create table if not exists weights(
  user_id int not null references users(id) on delete cascade, day date not null, kg double precision not null, primary key(user_id, day));

create table if not exists posts(
  id serial primary key, user_id int not null references users(id) on delete cascade, text text not null, created_at timestamptz not null);
create index if not exists posts_created on posts(created_at desc);
create table if not exists post_photos(
  post_id int not null references posts(id) on delete cascade, pos int not null, mime text not null, data bytea not null, primary key(post_id, pos));
create table if not exists post_comments(
  id serial primary key, post_id int not null references posts(id) on delete cascade,
  user_id int not null references users(id) on delete cascade, text text not null, created_at timestamptz not null);
create table if not exists post_reactions(
  post_id int not null references posts(id) on delete cascade, user_id int not null references users(id) on delete cascade,
  emoji text not null, primary key(post_id, user_id, emoji));

-- Zurückgesetzt wird durch Ausblenden (archived, waived_at), Fotos gehen dabei nie verloren.
alter table users add column if not exists start_day date;
alter table proofs add column if not exists archived boolean not null default false;
alter table votes add column if not exists archived boolean not null default false;
alter table debts add column if not exists waived_at timestamptz;
alter table events add column if not exists week date;
create unique index if not exists proofs_goal_day_live on proofs(goal_id, day) where status <> 'invalid' and not archived;
drop index if exists proofs_goal_day;

-- Griechenland-Pott: amount ist der Betrag, der beim Verpassen galt.
alter table crew add column if not exists pot_amount int not null default 20;
alter table crew add column if not exists open_signup boolean not null default true;
alter table stakes add column if not exists is_pot boolean not null default false;
alter table debts add column if not exists amount int;

-- Supabase veröffentlicht Tabellen sonst über seine eigene API.
do $$ declare t text; begin
  foreach t in array array['crew','users','sessions','login_attempts','goals','stakes','stake_choices','signs',
    'debts','proofs','photos','votes','comments','reactions','pauses','week_results','events','avatars',
    'push_keys','push_subs','outbox','nudges','reminders','weights',
    'posts','post_photos','post_comments','post_reactions'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

insert into stakes(text) values
  ('Flasche im Club'), ('Für die anderen kochen'), ('Geld in den Griechenland-Pott')
on conflict do nothing;
update stakes set is_pot = true where text = 'Geld in den Griechenland-Pott' and created_by is null and not is_pot;
`;
