# NRI property app

Property management for owners who live abroad: they see and approve everything
about their Ahmedabad home from their phone. Four apps share one backend.

| App | Folder | Who | Built with |
| --- | --- | --- | --- |
| Owner app | `apps/owner` | Owners abroad (iPhone, Android) | Expo |
| Tenant app | `apps/tenant` | Tenants (Android, web link) | Expo |
| Field app | `apps/field` | Field managers (Android) | Expo |
| Office web app | `apps/office` | Ops, admin, finance | Next.js |
| Backend | `supabase/` | Everyone | Supabase (Postgres, Auth, Storage) |

Shared code lives in `packages/shared` (types, roles, API calls) and
`packages/mobile` (Supabase client, sign-in, session for the Expo apps).

The build plan, sprint by sprint, is in the
[build roadmap](https://claude.ai/artifact/3bGC1dkS4rubw8dfJYnZaC).

## What each app does

- **Owner app:** sign up and verify ID and PAN; add homes; choose the plan and an
  emergency limit; approve or question repair quotes; inspection, move-in and
  move-out reports with photos; choose a tenant from the shortlist and sign;
  monthly statement (PDF); document vault; invoices with a pay link; chat with
  the manager; rate each report.
- **Tenant app** (also a web page): accept an invite and apply with ID; sign the
  agreement; report repairs with photos; rent reminders, payment proof and TDS
  help; give notice; see the move-out report and the deposit coming back.
- **Field app:** today's jobs; repairs and quick quotes from the rate card;
  vendor jobs with before and after photos; room-by-room inspections with
  stamped photos that upload when there is signal; key log; showings; propose
  deposit deductions; chat with owners.
- **Office app:** dashboard with the ten KPIs; owners and verification;
  properties and manager assignment; listings and leads; tenants, applications,
  tenancies and compliance; jobs, quotes and vendors; rent; GST invoices;
  messages; reports; team roles; import of pilot homes.

Until the outside services are connected, the office records ID checks,
background checks and signatures by hand, and notifications show in each app's
updates list (push goes live with the sender function).

## The rules live in the database

The MVP's acceptance criteria are enforced in `supabase/migrations`, so no app
can skip them:

- No repair job starts without the owner's approval, or a quote within the
  owner's emergency limit.
- Every approval records who approved, when and the amount, and can never be
  changed.
- Owners only see applicants whose ID check has passed.
- Keys go to a tenant only after the agreement is signed and police
  registration is recorded.
- An inspection can't close with a required photo missing; a repair can't
  close without before and after photos.
- Each role sees only its own rows (row-level security).

- Rent, invoices, deductions and approvals follow fixed steps: tenants add proof,
  the office confirms it; issued invoices are frozen; only the owner decides a
  deposit deduction.
- PAN numbers, owners' tax papers and leads' phone numbers stay with the people
  who need them.

`supabase/tests/` checks each of these (`pnpm test:db`).

## Run it

```sh
pnpm install
pnpm test:db          # migrations + rule tests on a throwaway local Postgres
pnpm typecheck
cp .env.example apps/owner/.env   # then fill in the Supabase URL and key
pnpm owner            # or: pnpm tenant, pnpm field, pnpm office
```

To set up the hosted backend once a Supabase project exists:

```sh
npx supabase link --project-ref <ref>
npx supabase db push
```

Phone OTP sign-in needs an SMS provider (MSG91) configured in Supabase Auth.

For a test project, `supabase/seed.sql` loads demo data: an owner in Toronto
with three homes (rented, listed, just added), a tenant, a field manager, an
office admin, this month's rent, a repair quote waiting for approval, a
listing with a lead and a message. Add the four phone numbers at the top of
that file as test numbers with a fixed code in Supabase Auth to sign in as
each of them. Never load it into the live project.

The first admin is set once in the Supabase SQL editor, after they sign in:

```sql
update public.profiles set role = 'admin' where email = 'founder@company.com';
```

After that, admins give field managers and office staff their roles on the
office app's Team page.

### Going live checklist

1. **Push notifications.** Deploy the sender and run it every minute:

   ```sh
   npx supabase functions deploy send-notifications --no-verify-jwt
   ```

   ```sql
   create extension if not exists pg_net;
   select cron.schedule('send-notifications', '* * * * *', $$
     select net.http_post(
       url := 'https://<ref>.supabase.co/functions/v1/send-notifications',
       headers := jsonb_build_object('Authorization', 'Bearer ' || '<service role key>'))
   $$);
   ```

   Each app registers its push token once `extra.eas.projectId` is set
   (`npx eas-cli@latest init` in each app folder).
2. **Scheduled jobs** (added by the migrations where pg_cron exists):
   inspections daily at 06:00 IST, the rent cycle at 09:00 IST, fee invoices on
   the 1st of each month.
3. **Pilot homes.** `npx supabase functions deploy import-homes`, then load the
   pilot sheet (saved as CSV) on the office app's Import page.
4. **Store builds.** In each app folder: `npx eas-cli@latest build --profile production`,
   then `npx eas-cli@latest submit`. Use `--profile preview` for test phones.

## Placeholders to replace

- Bundle ids `com.nriproperty.*` in each `app.json`, once the brand name is set.
- `extra.eas.projectId` in each `app.json`, from `eas init`.
- The e-sign and background-check providers: the office records results by hand
  until they are chosen (`record_signature`, screenings).
- Hand-written types in `packages/shared/src/types.ts`: regenerate with
  `npx supabase gen types typescript` after the project exists.
