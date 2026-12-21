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

`supabase/tests/10_rules_test.sql` checks each of these.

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

The first admin is set once in the Supabase SQL editor, after they sign in:

```sql
update public.profiles set role = 'admin' where email = 'founder@company.com';
```

After that, admins give field managers and office staff their roles on the
office app's Team page.

## Placeholders to replace

- Bundle ids `com.nriproperty.*` in each `app.json`, once the brand name is set.
- Hand-written types in `packages/shared/src/types.ts`: regenerate with
  `npx supabase gen types typescript` after the project exists.
