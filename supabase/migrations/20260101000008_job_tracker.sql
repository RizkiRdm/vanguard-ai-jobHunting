-- Evolve public.jobs into the central Job Search Workspace tracker table.
-- Additive forward migration only; never modify 20260101000000-20260101000007.

alter table public.jobs
  add column if not exists status text not null default 'saved'
    check (status in ('saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn')),
  add column if not exists work_mode text not null default 'unknown'
    check (work_mode in ('remote', 'hybrid', 'onsite', 'unknown')),
  add column if not exists salary_text text,
  add column if not exists source_type text not null default 'manual'
    check (source_type in ('manual', 'url_import')),
  add column if not exists raw_metadata jsonb,
  add column if not exists notes text,
  add column if not exists applied_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists jobs_user_status_idx
  on public.jobs (user_id, status, updated_at desc);

drop trigger if exists jobs_set_updated_at on public.jobs;
create trigger jobs_set_updated_at
  before update on public.jobs
  for each row execute function public.set_updated_at();
