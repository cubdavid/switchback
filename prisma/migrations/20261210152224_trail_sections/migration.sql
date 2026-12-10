-- CreateEnum
CREATE TYPE "LessonKind" AS ENUM ('VIDEO', 'QUESTIONS');

-- AlterTable
ALTER TABLE "Interaction" ALTER COLUMN "clipId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Lesson" ADD COLUMN     "kind" "LessonKind" NOT NULL DEFAULT 'VIDEO';
