-- Security pass before launch.

-- 1. A tenant can reach their home's folder in storage (to upload rent receipts
--    and repair photos), but must not read the owner's papers kept there
--    (tax papers, management agreement). A file in the documents bucket can be
--    read only by someone who can see its row in public.documents; the
--    documents table's own rules decide who that is.
drop policy app_files_select on storage.objects;
create policy app_files_select_photos on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.can_see_storage_path(name));
create policy app_files_select_documents on storage.objects for select to authenticated
  using (bucket_id = 'documents'
         and (public.is_staff()
              or split_part(name, '/', 1) = 'profile' and split_part(name, '/', 2) = auth.uid()::text
              or exists (select 1 from public.documents d where d.storage_path = storage.objects.name)));
-- Someone who just uploaded a file sees it until its documents row exists.
create policy app_files_select_own_upload on storage.objects for select to authenticated
  using (bucket_id = 'documents' and owner = auth.uid());

-- 2. Signed-out visitors cannot call any function; signed-in people call the
--    RPCs, which check roles themselves. The outbox writer stays internal.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.notify(uuid, uuid, text, text, text, text) from authenticated;
-- Functions added later start closed too (globally for PUBLIC, and Supabase's
-- per-schema grant to anon).
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges in schema public grant execute on functions to authenticated;
