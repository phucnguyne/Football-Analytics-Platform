BEGIN;

ALTER TABLE public.sessions ADD COLUMN "adminVerifiedUntil" timestamptz(3);

CREATE TABLE public.admin_mfa (
    "userId" text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "encryptedSecret" text NOT NULL,
    "lastAcceptedStep" integer NOT NULL DEFAULT -1
);

ALTER TABLE public.admin_mfa ENABLE ROW LEVEL SECURITY;
CREATE POLICY football_web ON public.admin_mfa TO football_web USING (true) WITH CHECK (true);
GRANT SELECT ON public.admin_mfa TO football_web;
GRANT UPDATE ("lastAcceptedStep") ON public.admin_mfa TO football_web;

COMMIT;
