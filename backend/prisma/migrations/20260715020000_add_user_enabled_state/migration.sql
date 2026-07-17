ALTER TABLE "User"
ADD COLUMN "isEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX "User_isEnabled_idx" ON "User"("isEnabled");
