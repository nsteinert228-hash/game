-- Private leagues are removed: everyone competes on the one public
-- leaderboard. Adds "sit this one out" (Abstention).
-- DropForeignKey
ALTER TABLE "League" DROP CONSTRAINT "League_ownerId_fkey";

-- DropForeignKey
ALTER TABLE "LeagueMember" DROP CONSTRAINT "LeagueMember_leagueId_fkey";

-- DropForeignKey
ALTER TABLE "LeagueMember" DROP CONSTRAINT "LeagueMember_userId_fkey";

-- DropForeignKey
-- PickRevision is append-only (trigger). A pick withdrawn by sitting out is
-- deleted, so its revisions can no longer point at it with a foreign key.
ALTER TABLE "PickRevision" DROP CONSTRAINT "PickRevision_pickId_fkey";

-- AlterTable
ALTER TABLE "PickRevision" ALTER COLUMN "pickId" DROP NOT NULL,
ALTER COLUMN "cardStopId" DROP NOT NULL;

-- DropTable
DROP TABLE "League";

-- DropTable
DROP TABLE "LeagueMember";

-- CreateTable
CREATE TABLE "Abstention" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "cardId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Abstention_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Abstention_cardId_idx" ON "Abstention"("cardId");

-- CreateIndex
CREATE UNIQUE INDEX "Abstention_userId_cardId_key" ON "Abstention"("userId", "cardId");

-- AddForeignKey
ALTER TABLE "Abstention" ADD CONSTRAINT "Abstention_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Abstention" ADD CONSTRAINT "Abstention_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Keep the new table closed to Supabase's public Data API, like every other
-- table (see 20261215200000_lock_down_public_api). The event trigger there
-- already does this on Supabase; this makes it explicit everywhere.
ALTER TABLE "Abstention" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "Abstention" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "Abstention" FROM authenticated;
  END IF;
END $$;
