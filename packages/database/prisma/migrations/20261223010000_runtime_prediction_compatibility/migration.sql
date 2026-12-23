-- Keep the cached prediction fields writable for the previous web release and
-- allow prediction placement to lock a fixture without modifying provider data.
REVOKE UPDATE ("rawData") ON public.matches FROM football_web;
GRANT UPDATE ("winProbHome", "winProbDraw", "winProbAway", "winProbKey", "updatedAt")
    ON public.matches TO football_web;
