CREATE TABLE public.pitch_match_refreshes (
    "matchId" integer PRIMARY KEY REFERENCES public.matches(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "fixtureKey" text NOT NULL,
    "phaseKey" text NOT NULL,
    "claimToken" text NOT NULL,
    "nextPollAt" timestamptz(3) NOT NULL,
    provider jsonb,
    live jsonb,
    final jsonb
);

ALTER TABLE public.pitch_match_refreshes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pitch_match_refreshes FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.pitch_match_refreshes TO football_web;
CREATE POLICY football_web ON public.pitch_match_refreshes TO football_web USING (true) WITH CHECK (true);
