CREATE TABLE "SaasPlanMenuGrant" (
  "planId" INTEGER NOT NULL,
  "systemMenuId" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SaasPlanMenuGrant_pkey" PRIMARY KEY ("planId", "systemMenuId")
);

CREATE INDEX "SaasPlanMenuGrant_systemMenuId_idx"
  ON "SaasPlanMenuGrant"("systemMenuId");

ALTER TABLE "SaasPlanMenuGrant"
  ADD CONSTRAINT "SaasPlanMenuGrant_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "SaasPlan"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SaasPlanMenuGrant"
  ADD CONSTRAINT "SaasPlanMenuGrant_systemMenuId_fkey"
  FOREIGN KEY ("systemMenuId") REFERENCES "SystemMenu"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

WITH RECURSIVE "menuClosure" AS (
  SELECT "id", "parentId"
  FROM "SystemMenu"
  WHERE "defaultGranted" = true AND "isEnabled" = true AND "deletedAt" IS NULL
  UNION
  SELECT parent."id", parent."parentId"
  FROM "SystemMenu" parent
  JOIN "menuClosure" child ON child."parentId" = parent."id"
  WHERE parent."isEnabled" = true AND parent."deletedAt" IS NULL
)
INSERT INTO "SaasPlanMenuGrant" ("planId", "systemMenuId")
SELECT plan."id", menu."id"
FROM "SaasPlan" plan
CROSS JOIN "menuClosure" menu
WHERE plan."deletedAt" IS NULL
ON CONFLICT DO NOTHING;
