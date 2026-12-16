-- Job URL identity: one row per (user_id, canonical source_url).
--
-- insertJob canonicalizes URLs in TS (canonicalizeJobUrl in
-- modules/jobs/repository.ts) and relies on the unique index below plus
-- ON CONFLICT DO NOTHING for race-safe idempotent inserts. This migration
-- mirrors the TS rules in SQL for existing rows:
--   * strip fragment, force https scheme
--   * remove known tracking params (utm_*, fbclid, gclid, gclsrc, dclid,
--     msclkid, igshid, mc_cid, mc_eid, ref, ref_src); three passes because
--     adjacent tracking params shield each other from a single global pass
--   * strip trailing path slash, lowercase host, restore root '/'
-- Path case, query values and parameter order are preserved. Rows that are
-- duplicates under these rules are deleted keeping the earliest row
-- (created_at, then id); nothing references jobs.id, so deletes are safe.
-- Known residual: rows differing only by parameter order stay distinct,
-- matching TS behavior; no silent merging beyond the rules above.
--
-- Apply together with the matching server deploy.

with step1 as (
  select id, regexp_replace(split_part(source_url, '#', 1), '^https?://', 'https://') as u
  from public.jobs
),
step2 as (
  select id,
    regexp_replace(u, '(?i)([?&])(utm_source|utm_medium|utm_campaign|utm_term|utm_content|fbclid|gclid|gclsrc|dclid|msclkid|igshid|mc_cid|mc_eid|ref|ref_src)=[^&]*&', '\1', 'g') as u
  from step1
),
step3 as (
  select id,
    regexp_replace(u, '(?i)([?&])(utm_source|utm_medium|utm_campaign|utm_term|utm_content|fbclid|gclid|gclsrc|dclid|msclkid|igshid|mc_cid|mc_eid|ref|ref_src)=[^&]*&', '\1', 'g') as u
  from step2
),
step4 as (
  select id,
    regexp_replace(u, '(?i)([?&])(utm_source|utm_medium|utm_campaign|utm_term|utm_content|fbclid|gclid|gclsrc|dclid|msclkid|igshid|mc_cid|mc_eid|ref|ref_src)=[^&]*&', '\1', 'g') as u
  from step3
),
step5 as (
  select id,
    regexp_replace(u, '(?i)([?&])(utm_source|utm_medium|utm_campaign|utm_term|utm_content|fbclid|gclid|gclsrc|dclid|msclkid|igshid|mc_cid|mc_eid|ref|ref_src)=[^&]*$', '', 'g') as u
  from step4
),
step6 as (
  select id, regexp_replace(u, '/(\?|$)', '\1') as u
  from step5
),
canon as (
  select id,
    'https://' || lower(split_part(split_part(u, '/', 3), '?', 1)) ||
    case
      when substring(u from length('https://' || split_part(u, '/', 3)) + 1) = '' then '/'
      when substring(u from length('https://' || split_part(u, '/', 3)) + 1) like '?%'
        then '/' || substring(u from length('https://' || split_part(u, '/', 3)) + 1)
      else substring(u from length('https://' || split_part(u, '/', 3)) + 1)
    end as canonical
  from step6
)
update public.jobs j
   set source_url = c.canonical
  from canon c
 where j.id = c.id
   and j.source_url <> c.canonical;

delete from public.jobs j
using (
  select id,
    row_number() over (partition by user_id, source_url order by created_at, id) as rn
  from public.jobs
) ranked
where j.id = ranked.id
  and ranked.rn > 1;

create unique index jobs_user_canonical_url_idx
  on public.jobs (user_id, source_url);
