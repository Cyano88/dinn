BEGIN;
ALTER TABLE public.dinn_creator_lore ADD COLUMN IF NOT EXISTS reserved_symbol text;

-- Keep existing briefs readable even if two already shared a ticker.
WITH candidates AS (
    SELECT DISTINCT ON (story, upper(trim(concept->>'symbol')))
        owner, story, upper(trim(concept->>'symbol')) AS symbol
    FROM public.dinn_creator_lore
    WHERE nullif(trim(concept->>'symbol'), '') IS NOT NULL
    ORDER BY story, upper(trim(concept->>'symbol')), owner
)
UPDATE public.dinn_creator_lore AS l SET reserved_symbol = c.symbol
FROM candidates AS c
WHERE (l.owner,l.story) = (c.owner,c.story)
  AND NOT EXISTS (SELECT 1 FROM public.dinn_creator_lore AS r
                  WHERE r.story = c.story AND r.reserved_symbol = c.symbol);

CREATE UNIQUE INDEX IF NOT EXISTS dinn_lore_story_symbol
    ON public.dinn_creator_lore (story,reserved_symbol);

CREATE OR REPLACE FUNCTION public.dinn_set_lore_symbol() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF TG_OP = 'INSERT' OR (NEW.concept->>'symbol') IS DISTINCT FROM (OLD.concept->>'symbol') THEN
        NEW.reserved_symbol := nullif(upper(trim(NEW.concept->>'symbol')), '');
    END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER set_creator_symbol BEFORE INSERT OR UPDATE OF concept
    ON public.dinn_creator_lore FOR EACH ROW EXECUTE FUNCTION public.dinn_set_lore_symbol();
COMMIT;
