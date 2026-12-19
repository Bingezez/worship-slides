ALTER TABLE "Media" ADD COLUMN "isLogo" BOOLEAN NOT NULL DEFAULT false;

-- Логотипи, які вже використовуються, одразу потрапляють у набір.
UPDATE "Media" SET "isLogo" = true
WHERE "id" IN (SELECT "logoMediaId" FROM "Team" WHERE "logoMediaId" IS NOT NULL)
   OR "id" IN (SELECT "logoMediaId" FROM "ServiceProfile" WHERE "logoMediaId" IS NOT NULL);
