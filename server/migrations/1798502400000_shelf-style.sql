-- Up Migration

-- Design pass (Dec 2026): how a saved shelf is drawn on the Shelves page.
-- 'ledge' stands its covers face-out on a ledge (the default); 'spines'
-- files them spine-out, like the Top shelf.
ALTER TABLE saved_shelves
  ADD COLUMN style text NOT NULL DEFAULT 'ledge' CHECK (style IN ('ledge', 'spines'));

-- Down Migration

ALTER TABLE saved_shelves DROP COLUMN style;
