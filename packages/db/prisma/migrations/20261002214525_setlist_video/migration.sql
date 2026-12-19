-- AlterEnum
ALTER TYPE "ItemType" ADD VALUE 'VIDEO';

-- AlterTable
ALTER TABLE "SetlistItem" ADD COLUMN     "mediaId" TEXT;

-- AddForeignKey
ALTER TABLE "SetlistItem" ADD CONSTRAINT "SetlistItem_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "Media"("id") ON DELETE SET NULL ON UPDATE CASCADE;
