-- =============================================================================
-- Storage-Bucket `proofs` für Beweisfotos.
-- Pfadkonvention: {event_id}/{challenge_id}/{uuid}.jpg
-- Der erste Pfadsegment ist die event_id – daran hängt die RLS-Policy.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'proofs',
  'proofs',
  false,                                   -- privat: Zugriff nur über signed URLs
  10485760,                                -- 10 MB
  array['image/jpeg','image/png','image/webp','image/heic']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "members read proofs"   on storage.objects;
drop policy if exists "members upload proofs" on storage.objects;
drop policy if exists "members delete proofs" on storage.objects;

create policy "members read proofs" on storage.objects
  for select using (
    bucket_id = 'proofs'
    and public.is_event_member(((storage.foldername(name))[1])::uuid)
  );

create policy "members upload proofs" on storage.objects
  for insert with check (
    bucket_id = 'proofs'
    and public.is_event_member(((storage.foldername(name))[1])::uuid)
  );

create policy "members delete proofs" on storage.objects
  for delete using (
    bucket_id = 'proofs'
    and public.is_event_member(((storage.foldername(name))[1])::uuid)
  );
