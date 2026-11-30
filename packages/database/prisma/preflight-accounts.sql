BEGIN READ ONLY;

SELECT to_regclass('public.users') IS NOT NULL AS has_users \gset
\if :has_users

WITH email_groups AS (
    SELECT lower(btrim(email, E' \t\n\r\x0b\f') COLLATE "C") AS normalized_email, count(*) AS users
    FROM public.users GROUP BY 1
)
SELECT count(*) FILTER (WHERE users > 1) AS duplicate_groups,
       COALESCE(sum(users) FILTER (WHERE users > 1), 0) AS users_with_colliding_email
FROM email_groups;

SELECT count(*) AS accounts,
       count(*) FILTER (WHERE "emailVerified" IS NULL) AS unverified_accounts,
       count(*) FILTER (WHERE role = 'ADMIN') AS admin_accounts,
       count(*) FILTER (WHERE role = 'ADMIN' AND "emailVerified" IS NULL) AS unverified_admin_accounts
FROM public.users;

\else
\echo User table is absent. The database has no existing identities to check.
\endif

COMMIT;
