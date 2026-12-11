-- AlterTable
ALTER TABLE "Lesson" ADD COLUMN     "aiDrafts" JSONB;

-- CreateTable
CREATE TABLE "AiDraftRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lessonId" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiDraftRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiDraftRun_userId_createdAt_idx" ON "AiDraftRun"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "AiDraftRun" ADD CONSTRAINT "AiDraftRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase exposes the public schema through its Data API.
ALTER TABLE "AiDraftRun" ENABLE ROW LEVEL SECURITY;
