-- NRI property app: who can see and change which rows.
--   owner  : their own properties and everything about them
--   tenant : their own tenancy, repairs and rent
--   field  : properties they manage or have a job at
--   office : everything (admin too)

-- Anonymous visitors get nothing from these tables.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'properties', 'documents', 'applications', 'screenings',
                           'tenancies', 'repair_requests', 'jobs', 'checklist_items', 'photos',
                           'keys', 'key_events', 'vendors', 'rate_card', 'quotes', 'quote_lines',
                           'approvals', 'rent_records', 'invoices', 'messages'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- profiles ------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or public.is_staff()
  or public.app_role() = 'field'
  -- owners see their manager and their tenants
  or exists (select 1 from public.properties p where p.owner_id = auth.uid() and p.manager_id = profiles.id)
  or exists (select 1 from public.tenancies t join public.properties p on p.id = t.property_id
             where p.owner_id = auth.uid() and t.tenant_id = profiles.id)
  -- tenants see their property's manager
  or exists (select 1 from public.tenancies t join public.properties p on p.id = t.property_id
             where t.tenant_id = auth.uid() and p.manager_id = profiles.id)
);
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_staff()) with check (id = auth.uid() or public.is_staff());

-- properties ----------------------------------------------------------------
create policy properties_select on public.properties for select to authenticated
  using (public.can_see_property(id));
create policy properties_insert on public.properties for insert to authenticated
  with check (public.is_staff() or (owner_id = auth.uid() and public.app_role() = 'owner'));
create policy properties_update on public.properties for update to authenticated
  using (public.is_staff() or owner_id = auth.uid())
  with check (public.is_staff() or owner_id = auth.uid());
create policy properties_delete on public.properties for delete to authenticated
  using (public.is_staff());

-- documents -----------------------------------------------------------------
create policy documents_select on public.documents for select to authenticated using (
  public.is_staff()
  or uploaded_by = auth.uid()
  or profile_id = auth.uid()
  or (property_id is not null and (public.owns_property(property_id) or public.manages_property(property_id)))
  or (tenancy_id is not null and exists (select 1 from public.tenancies t
                                         where t.id = documents.tenancy_id and t.tenant_id = auth.uid()))
);
create policy documents_insert on public.documents for insert to authenticated with check (
  uploaded_by = auth.uid()
  and (public.is_staff()
       or (property_id is not null and public.can_see_property(property_id))
       or (property_id is null and profile_id = auth.uid()))
);
create policy documents_delete on public.documents for delete to authenticated
  using (public.is_staff());

-- applications and screenings ---------------------------------------------------
create policy applications_select on public.applications for select to authenticated using (
  public.is_staff()
  or applicant_id = auth.uid()
  or public.manages_property(property_id)
  -- owners see only the shortlist, and only applicants whose ID check passed
  or (public.owns_property(property_id)
      and status in ('shortlisted', 'approved', 'rejected')
      and public.id_check_passed(id))
);
create policy applications_insert on public.applications for insert to authenticated
  with check (public.is_staff() or applicant_id = auth.uid());
create policy applications_update on public.applications for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy screenings_select on public.screenings for select to authenticated using (
  public.is_staff()
  or exists (select 1 from public.applications a where a.id = screenings.application_id)
);
create policy screenings_write on public.screenings for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- tenancies -------------------------------------------------------------------
create policy tenancies_select on public.tenancies for select to authenticated using (
  public.is_staff() or tenant_id = auth.uid()
  or public.owns_property(property_id) or public.manages_property(property_id)
);
create policy tenancies_write on public.tenancies for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- repair requests ---------------------------------------------------------------
create policy repairs_select on public.repair_requests for select to authenticated
  using (public.can_see_property(property_id));
create policy repairs_insert on public.repair_requests for insert to authenticated
  with check (reported_by = auth.uid() and public.can_see_property(property_id));
create policy repairs_update on public.repair_requests for update to authenticated
  using (public.is_staff() or public.manages_property(property_id))
  with check (public.is_staff() or public.manages_property(property_id));

-- jobs and checklists -------------------------------------------------------------
create policy jobs_select on public.jobs for select to authenticated using (
  public.is_staff() or assignee_id = auth.uid()
  or public.owns_property(property_id) or public.manages_property(property_id)
);
create policy jobs_insert on public.jobs for insert to authenticated with check (
  public.is_staff() or (type = 'vendor_job' and public.manages_property(property_id))
);
create policy jobs_update on public.jobs for update to authenticated
  using (public.is_staff() or assignee_id = auth.uid())
  with check (public.is_staff() or assignee_id = auth.uid());
create policy jobs_delete on public.jobs for delete to authenticated using (public.is_staff());

create policy checklist_select on public.checklist_items for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = checklist_items.job_id));
create policy checklist_write on public.checklist_items for all to authenticated
  using (public.is_staff() or exists (select 1 from public.jobs j
                                      where j.id = checklist_items.job_id and j.assignee_id = auth.uid()))
  with check (public.is_staff() or exists (select 1 from public.jobs j
                                           where j.id = checklist_items.job_id and j.assignee_id = auth.uid()));

-- photos ------------------------------------------------------------------------
create policy photos_select on public.photos for select to authenticated
  using (public.can_see_property(property_id));
create policy photos_insert on public.photos for insert to authenticated with check (
  uploaded_by = auth.uid()
  and (public.is_staff() or public.manages_property(property_id)
       or (repair_request_id is not null and public.is_tenant_of(property_id)))
);
create policy photos_delete on public.photos for delete to authenticated using (public.is_staff());

-- keys --------------------------------------------------------------------------
create policy keys_select on public.keys for select to authenticated using (
  public.is_staff() or public.owns_property(property_id) or public.manages_property(property_id)
);
create policy keys_write on public.keys for all to authenticated
  using (public.is_staff() or public.manages_property(property_id))
  with check (public.is_staff() or public.manages_property(property_id));

create policy key_events_select on public.key_events for select to authenticated
  using (exists (select 1 from public.keys k where k.id = key_events.key_id));
create policy key_events_insert on public.key_events for insert to authenticated with check (
  recorded_by = auth.uid()
  and exists (select 1 from public.keys k where k.id = key_events.key_id
              and (public.is_staff() or public.manages_property(k.property_id)))
);

-- vendors and rate card ------------------------------------------------------------
create policy vendors_select on public.vendors for select to authenticated
  using (public.app_role() in ('field', 'office', 'admin'));
create policy vendors_write on public.vendors for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy rate_card_select on public.rate_card for select to authenticated
  using (public.app_role() in ('field', 'office', 'admin'));
create policy rate_card_write on public.rate_card for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- quotes --------------------------------------------------------------------------
create policy quotes_select on public.quotes for select to authenticated using (
  public.is_staff() or public.manages_property(property_id)
  or (public.owns_property(property_id) and status <> 'draft')
);
create policy quotes_insert on public.quotes for insert to authenticated with check (
  created_by = auth.uid() and (public.is_staff() or public.manages_property(property_id))
);
create policy quotes_update on public.quotes for update to authenticated
  using (public.is_staff() or public.manages_property(property_id))
  with check (public.is_staff() or public.manages_property(property_id));

create policy quote_lines_select on public.quote_lines for select to authenticated
  using (exists (select 1 from public.quotes q where q.id = quote_lines.quote_id));
create policy quote_lines_write on public.quote_lines for all to authenticated
  using (exists (select 1 from public.quotes q where q.id = quote_lines.quote_id
                 and (public.is_staff() or public.manages_property(q.property_id))))
  with check (exists (select 1 from public.quotes q where q.id = quote_lines.quote_id
                      and (public.is_staff() or public.manages_property(q.property_id))));

-- approvals: read-only for people; written by decide_quote / decide_application ----
create policy approvals_select on public.approvals for select to authenticated using (
  public.is_staff() or public.owns_property(property_id) or public.manages_property(property_id)
);

-- rent records ---------------------------------------------------------------------
create policy rent_select on public.rent_records for select to authenticated using (
  public.is_staff()
  or exists (select 1 from public.tenancies t where t.id = rent_records.tenancy_id
             and (t.tenant_id = auth.uid() or public.owns_property(t.property_id)))
);
create policy rent_insert on public.rent_records for insert to authenticated
  with check (public.is_staff());
create policy rent_update on public.rent_records for update to authenticated
  using (public.is_staff() or exists (select 1 from public.tenancies t
                                      where t.id = rent_records.tenancy_id and t.tenant_id = auth.uid()))
  with check (public.is_staff() or exists (select 1 from public.tenancies t
                                           where t.id = rent_records.tenancy_id and t.tenant_id = auth.uid()));

-- invoices -------------------------------------------------------------------------
create policy invoices_select on public.invoices for select to authenticated
  using (public.is_staff() or owner_id = auth.uid());
create policy invoices_write on public.invoices for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- messages: one conversation per owner with the office and their managers ----------
create policy messages_select on public.messages for select to authenticated using (
  owner_id = auth.uid() or public.is_staff()
  or exists (select 1 from public.properties p where p.owner_id = messages.owner_id and p.manager_id = auth.uid())
);
create policy messages_insert on public.messages for insert to authenticated with check (
  sender_id = auth.uid()
  and (owner_id = auth.uid() or public.is_staff()
       or exists (select 1 from public.properties p where p.owner_id = messages.owner_id and p.manager_id = auth.uid()))
);
