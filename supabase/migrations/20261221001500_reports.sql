-- A8: office reports. Repair response times and open jobs per field manager,
-- and vacancy days per empty home. They run as the caller (office staff see all).

create view public.manager_report with (security_invoker = true) as
  select pr.id as manager_id, pr.full_name,
         (select count(*) from public.properties p where p.manager_id = pr.id and p.status <> 'offboarded') as homes,
         (select count(*) from public.jobs j where j.assignee_id = pr.id and j.status in ('scheduled', 'in_progress')) as open_jobs,
         (select count(*) from public.jobs j where j.assignee_id = pr.id and j.status in ('scheduled', 'in_progress')
                                              and j.due_on < current_date) as overdue_jobs,
         (select round(avg(extract(epoch from q.sent_at - r.created_at) / 3600)::numeric, 1)
            from public.quotes q join public.repair_requests r on r.id = q.repair_request_id
            join public.properties p on p.id = r.property_id
           where p.manager_id = pr.id and q.sent_at > now() - interval '90 days') as avg_hours_to_quote,
         (select round(100.0 * count(*) filter (where j.completed_at::date <= j.due_on) / nullif(count(*), 0), 1)
            from public.jobs j
           where j.assignee_id = pr.id and j.status = 'done' and j.completed_at > now() - interval '90 days'
             and j.type in ('onboarding_inspection', 'quarterly_inspection', 'vacant_inspection', 'move_in', 'move_out'))
           as inspections_on_time_pct
    from public.profiles pr
   where pr.role = 'field' and public.is_staff();
grant select on public.manager_report to authenticated;

create view public.vacancy_report with (security_invoker = true) as
  select p.id as property_id, p.title, p.address_line, p.area, p.status, p.plan, p.listed_at,
         last_t.end_on as last_tenancy_ended,
         current_date - coalesce(least(last_t.end_on, current_date), p.listed_at::date, p.created_at::date) as days_empty,
         (select count(*) from public.leads l where l.property_id = p.id) as leads
    from public.properties p
    left join lateral (
      select t.end_on from public.tenancies t
       where t.property_id = p.id and t.status = 'ended' order by t.end_on desc limit 1
    ) last_t on true
   where p.status in ('vacant', 'listed') and public.is_staff();
grant select on public.vacancy_report to authenticated;
