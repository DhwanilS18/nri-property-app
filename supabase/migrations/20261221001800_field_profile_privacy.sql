-- Field managers saw every profile. They now see the people they work with:
-- other staff, and the owners, tenants and applicants of the homes they manage
-- or have a job at.
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or public.is_staff()
  or (public.app_role() = 'field' and (
        profiles.role in ('field', 'office', 'admin')
        or exists (select 1 from public.properties p
                    where p.owner_id = profiles.id
                      and (p.manager_id = auth.uid()
                           or exists (select 1 from public.jobs j where j.property_id = p.id and j.assignee_id = auth.uid())))
        or exists (select 1 from public.tenancies t join public.properties p on p.id = t.property_id
                    where t.tenant_id = profiles.id and p.manager_id = auth.uid())
        or exists (select 1 from public.applications a join public.properties p on p.id = a.property_id
                    where a.applicant_id = profiles.id and p.manager_id = auth.uid())))
  -- owners see their manager and their tenants
  or exists (select 1 from public.properties p where p.owner_id = auth.uid() and p.manager_id = profiles.id)
  or exists (select 1 from public.tenancies t join public.properties p on p.id = t.property_id
             where p.owner_id = auth.uid() and t.tenant_id = profiles.id)
  -- tenants see their property's manager
  or exists (select 1 from public.tenancies t join public.properties p on p.id = t.property_id
             where t.tenant_id = auth.uid() and p.manager_id = profiles.id)
);

-- Managers handle agreements, receipts and reports, not the owner's tax
-- papers, invoices or ID documents.
drop policy documents_select on public.documents;
create policy documents_select on public.documents for select to authenticated using (
  public.is_staff()
  or uploaded_by = auth.uid()
  or profile_id = auth.uid()
  or (property_id is not null and public.owns_property(property_id))
  or (property_id is not null and public.manages_property(property_id)
      and kind not in ('tax', 'pan', 'id_proof', 'invoice'))
  or (tenancy_id is not null and exists (select 1 from public.tenancies t
                                         where t.id = documents.tenancy_id and t.tenant_id = auth.uid()))
);
