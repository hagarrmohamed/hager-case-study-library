-- =============================================================================
-- Hager Case Study Library — database schema, Row Level Security, storage
-- Run once in the Supabase SQL editor (or `supabase db push`).
--
-- Access model
--   * Exactly one WORKSPACE OWNER (row in public.workspace_owner). Only the
--     owner can read or write any private table or the private file bucket.
--   * PUBLISHED case studies live in a separate table that holds only the
--     curated, approved snapshot. Internal records are never exposed.
--       - audience = 'public'  -> readable by anyone (anon key)
--       - audience = 'client'  -> readable only by signed-in users whose email
--                                  is on an active (not revoked, not expired)
--                                  client share that contains the case study
--   * Files: bucket `private-files` = owner only. Bucket `published-media`
--     holds copies of approved images; reads follow the same rule as the
--     published case study they belong to (first folder = case study id).
-- =============================================================================

-- ---------------------------------------------------------------- helpers ----
create table if not exists public.workspace_owner (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- only one owner row may ever exist
create unique index if not exists workspace_owner_single on public.workspace_owner ((true));

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.workspace_owner where user_id = auth.uid());
$$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ------------------------------------------------------------ core tables ----
create table if not exists public.industries (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  archived    boolean not null default false,
  tags        text[] not null default '{}',
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  industry_id uuid not null references public.industries(id) on delete cascade,
  name        text not null check (length(trim(name)) > 0),
  archived    boolean not null default false,
  tags        text[] not null default '{}',
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists projects_industry_idx on public.projects(industry_id);

create table if not exists public.experiments (
  id               uuid primary key default gen_random_uuid(),
  industry_id      uuid not null references public.industries(id) on delete cascade,
  project_id       uuid references public.projects(id) on delete set null,
  title            text not null default 'Untitled experiment',
  status           text not null default 'draft'
                   check (status in ('draft','planned','running','completed','inconclusive','archived')),
  visibility       text not null default 'private'
                   check (visibility in ('private','client','public')),
  platform         text,
  category         text,
  objective        text,
  experiment_start date,
  experiment_end   date,
  follow_up_date   date,
  conclusion       text,
  tags             text[] not null default '{}',
  data             jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists experiments_industry_idx on public.experiments(industry_id);
create index if not exists experiments_project_idx on public.experiments(project_id);

-- previous versions of an experiment, written automatically on update
create table if not exists public.experiment_revisions (
  id            uuid primary key default gen_random_uuid(),
  experiment_id uuid not null references public.experiments(id) on delete cascade,
  snapshot      jsonb not null,
  created_at    timestamptz not null default now()
);
create index if not exists experiment_revisions_exp_idx on public.experiment_revisions(experiment_id, created_at desc);

create table if not exists public.change_log (
  id            uuid primary key default gen_random_uuid(),
  experiment_id uuid not null references public.experiments(id) on delete cascade,
  logged_at     timestamptz,
  data          jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists change_log_exp_idx on public.change_log(experiment_id);

create table if not exists public.creatives (
  id          uuid primary key default gen_random_uuid(),
  industry_id uuid references public.industries(id) on delete set null,
  project_id  uuid references public.projects(id) on delete set null,
  name        text not null default 'Untitled creative',
  platform    text,
  format      text,
  visibility  text not null default 'private' check (visibility in ('private','client','public')),
  tags        text[] not null default '{}',
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.research (
  id              uuid primary key default gen_random_uuid(),
  industry_id     uuid references public.industries(id) on delete set null,
  project_id      uuid references public.projects(id) on delete set null,
  competitor_name text not null default 'Untitled research',
  tags            text[] not null default '{}',
  data            jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.insights (
  id          uuid primary key default gen_random_uuid(),
  industry_id uuid references public.industries(id) on delete set null,
  title       text not null default 'Untitled insight',
  tags        text[] not null default '{}',
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- files and links; exactly one "owner" record per attachment is expected,
-- change_log_id optionally narrows an experiment attachment to one entry
create table if not exists public.attachments (
  id            uuid primary key default gen_random_uuid(),
  industry_id   uuid references public.industries(id) on delete cascade,
  project_id    uuid references public.projects(id) on delete cascade,
  experiment_id uuid references public.experiments(id) on delete cascade,
  change_log_id uuid references public.change_log(id) on delete set null,
  creative_id   uuid references public.creatives(id) on delete cascade,
  research_id   uuid references public.research(id) on delete cascade,
  insight_id    uuid references public.insights(id) on delete cascade,
  section       text not null default 'reference',
  kind          text not null default 'file' check (kind in ('file','link')),
  storage_path  text,
  file_name     text,
  mime_type     text,
  size_bytes    bigint,
  url           text,
  data          jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists attachments_exp_idx on public.attachments(experiment_id);

-- generic many-to-many cross references (creative <-> experiment, research <-> project, ...)
create table if not exists public.record_links (
  id         uuid primary key default gen_random_uuid(),
  a_type     text not null,
  a_id       uuid not null,
  b_type     text not null,
  b_id       uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (a_type, a_id, b_type, b_id)
);

create table if not exists public.settings (
  id         text primary key,
  value      jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------- publishing ----
-- Owner-only working copy: which fields/metrics/images were selected, edited
-- public wording, status. Never readable by anyone but the owner.
create table if not exists public.case_study_versions (
  id            uuid primary key default gen_random_uuid(),
  experiment_id uuid references public.experiments(id) on delete set null,
  insight_id    uuid references public.insights(id) on delete set null,
  kind          text not null default 'experiment' check (kind in ('experiment','insight')),
  audience      text not null default 'public' check (audience in ('public','client')),
  status        text not null default 'draft' check (status in ('draft','published','unpublished')),
  title         text not null default 'Untitled case study',
  data          jsonb not null default '{}'::jsonb,
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- The approved snapshot. A row exists ONLY while the case study is published.
-- Unpublishing deletes the row (and the app deletes its media copies).
create table if not exists public.published_case_studies (
  id            uuid primary key references public.case_study_versions(id) on delete cascade,
  audience      text not null check (audience in ('public','client')),
  slug          text not null unique,
  title         text not null,
  summary       text,
  industry_label text,
  platform      text,
  category      text,
  tags          text[] not null default '{}',
  content       jsonb not null default '{}'::jsonb,
  media         jsonb not null default '[]'::jsonb,
  published_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.client_shares (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  client_email text not null check (position('@' in client_email) > 1),
  expires_at   timestamptz,
  revoked      boolean not null default false,
  data         jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.client_share_items (
  id         uuid primary key default gen_random_uuid(),
  share_id   uuid not null references public.client_shares(id) on delete cascade,
  version_id uuid not null references public.case_study_versions(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (share_id, version_id)
);

-- ------------------------------------------------------- access functions ----
create or replace function public.current_email() returns text
language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''));
$$;

-- true when the signed-in user is the client on an active share containing this case study
create or replace function public.has_client_access(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.client_share_items i
    join public.client_shares s on s.id = i.share_id
    where i.version_id = p_id
      and not s.revoked
      and (s.expires_at is null or s.expires_at > now())
      and auth.uid() is not null
      and public.current_email() <> ''
      and lower(s.client_email) = public.current_email()
  );
$$;

create or replace function public.can_view_published(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner()
      or exists (
        select 1 from public.published_case_studies p
        where p.id = p_id
          and (p.audience = 'public' or public.has_client_access(p.id))
      );
$$;

-- storage paths look like "<case-study-uuid>/<file>"; never raise on junk input
create or replace function public.can_view_published_path(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  first_part text := split_part(p_name, '/', 1);
begin
  if first_part !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return public.is_owner();
  end if;
  return public.can_view_published(first_part::uuid);
end $$;

-- ---------------------------------------------------------------- triggers ----
do $$
declare t text;
begin
  foreach t in array array['industries','projects','experiments','change_log','creatives','research',
                           'insights','attachments','record_links','settings','case_study_versions',
                           'published_case_studies','client_shares','client_share_items']
  loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

-- keep a previous copy of the experiment on save (at most one every 10 minutes,
-- so autosave does not flood history; the newest pre-edit state is always kept
-- when a new editing session starts)
create or replace function public.experiment_revision() returns trigger
language plpgsql as $$
begin
  if not exists (
    select 1 from public.experiment_revisions r
    where r.experiment_id = old.id and r.created_at > now() - interval '10 minutes'
  ) then
    insert into public.experiment_revisions (experiment_id, snapshot)
    values (old.id, to_jsonb(old));
  end if;
  return new;
end $$;
drop trigger if exists experiments_revision on public.experiments;
create trigger experiments_revision before update on public.experiments
  for each row execute function public.experiment_revision();

-- remove dangling cross references when a record is deleted
create or replace function public.cleanup_links() returns trigger
language plpgsql as $$
begin
  delete from public.record_links
   where (a_type = tg_argv[0] and a_id = old.id) or (b_type = tg_argv[0] and b_id = old.id);
  return old;
end $$;
do $$
declare pair text[];
begin
  foreach pair slice 1 in array array[
    array['industries','industry'], array['projects','project'], array['experiments','experiment'],
    array['creatives','creative'], array['research','research'], array['insights','insight']]
  loop
    execute format('drop trigger if exists %I_links on public.%I', pair[1], pair[1]);
    execute format('create trigger %I_links after delete on public.%I for each row execute function public.cleanup_links(%L)',
                   pair[1], pair[1], pair[2]);
  end loop;
end $$;

-- ---------------------------------------------------------------- RLS ---------
do $$
declare t text;
begin
  foreach t in array array['workspace_owner','industries','projects','experiments','experiment_revisions',
                           'change_log','creatives','research','insights','attachments','record_links',
                           'settings','case_study_versions','published_case_studies','client_shares',
                           'client_share_items']
  loop
    -- (not FORCE: the security-definer helpers above run as the table owner
    --  and must be able to read workspace_owner / share tables)
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- private tables: owner only, and anon has no table privileges at all
do $$
declare t text;
begin
  foreach t in array array['industries','projects','experiments','experiment_revisions','change_log',
                           'creatives','research','insights','attachments','record_links','settings',
                           'case_study_versions']
  loop
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t);
  end loop;
end $$;

-- workspace_owner: the owner may read its own row; nobody may write via the API
revoke all on public.workspace_owner from anon;
grant select on public.workspace_owner to authenticated;
drop policy if exists owner_read_self on public.workspace_owner;
create policy owner_read_self on public.workspace_owner for select to authenticated
  using (user_id = auth.uid());

-- published snapshots
revoke all on public.published_case_studies from anon;
grant select on public.published_case_studies to anon;
grant select, insert, update, delete on public.published_case_studies to authenticated;
drop policy if exists published_owner_all on public.published_case_studies;
create policy published_owner_all on public.published_case_studies for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists published_public_read on public.published_case_studies;
create policy published_public_read on public.published_case_studies for select to anon, authenticated
  using (audience = 'public');
drop policy if exists published_client_read on public.published_case_studies;
create policy published_client_read on public.published_case_studies for select to authenticated
  using (public.has_client_access(id));

-- client shares: owner manages; a client can see only its own active shares
revoke all on public.client_shares from anon;
revoke all on public.client_share_items from anon;
grant select, insert, update, delete on public.client_shares, public.client_share_items to authenticated;
drop policy if exists shares_owner_all on public.client_shares;
create policy shares_owner_all on public.client_shares for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists shares_client_read on public.client_shares;
create policy shares_client_read on public.client_shares for select to authenticated
  using (not revoked and (expires_at is null or expires_at > now())
         and public.current_email() <> '' and lower(client_email) = public.current_email());
drop policy if exists share_items_owner_all on public.client_share_items;
create policy share_items_owner_all on public.client_share_items for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists share_items_client_read on public.client_share_items;
create policy share_items_client_read on public.client_share_items for select to authenticated
  using (public.has_client_access(version_id));

grant execute on function public.is_owner(), public.can_view_published(uuid),
  public.has_client_access(uuid), public.can_view_published_path(text), public.current_email()
  to anon, authenticated;

-- ---------------------------------------------------------------- storage -----
insert into storage.buckets (id, name, public)
values ('private-files', 'private-files', false), ('published-media', 'published-media', false)
on conflict (id) do update set public = false;

drop policy if exists "hcsl private owner all" on storage.objects;
create policy "hcsl private owner all" on storage.objects for all to authenticated
  using (bucket_id = 'private-files' and public.is_owner())
  with check (bucket_id = 'private-files' and public.is_owner());

drop policy if exists "hcsl published owner write" on storage.objects;
create policy "hcsl published owner write" on storage.objects for all to authenticated
  using (bucket_id = 'published-media' and public.is_owner())
  with check (bucket_id = 'published-media' and public.is_owner());

drop policy if exists "hcsl published read" on storage.objects;
create policy "hcsl published read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'published-media' and public.can_view_published_path(name));
