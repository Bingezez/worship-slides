-- AlterEnum
ALTER TYPE "ItemType" ADD VALUE 'SCRIPTURE';

-- AlterTable
ALTER TABLE "Setlist" ADD COLUMN     "profileId" TEXT;

-- AlterTable
ALTER TABLE "SetlistItem" ADD COLUMN     "scripture" JSONB;

-- CreateTable
CREATE TABLE "BibleTranslation" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "verses" INTEGER NOT NULL DEFAULT 0,
    "installedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BibleTranslation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BibleVerse" (
    "translation" TEXT NOT NULL,
    "book" INTEGER NOT NULL,
    "chapter" INTEGER NOT NULL,
    "verse" INTEGER NOT NULL,
    "text" TEXT NOT NULL,

    CONSTRAINT "BibleVerse_pkey" PRIMARY KEY ("translation","book","chapter","verse")
);

-- CreateTable
CREATE TABLE "ServiceProfile" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "weekday" INTEGER,
    "time" TEXT,
    "themeId" TEXT,
    "logoMediaId" TEXT,
    "startSlideText" TEXT,
    "color" TEXT NOT NULL DEFAULT '#F5B83D',
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ServiceProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BibleVerse_translation_book_chapter_idx" ON "BibleVerse"("translation", "book", "chapter");

-- CreateIndex
CREATE INDEX "ServiceProfile_teamId_position_idx" ON "ServiceProfile"("teamId", "position");

-- AddForeignKey
ALTER TABLE "Setlist" ADD CONSTRAINT "Setlist_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "ServiceProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BibleVerse" ADD CONSTRAINT "BibleVerse_translation_fkey" FOREIGN KEY ("translation") REFERENCES "BibleTranslation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceProfile" ADD CONSTRAINT "ServiceProfile_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceProfile" ADD CONSTRAINT "ServiceProfile_themeId_fkey" FOREIGN KEY ("themeId") REFERENCES "Theme"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceProfile" ADD CONSTRAINT "ServiceProfile_logoMediaId_fkey" FOREIGN KEY ("logoMediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;
