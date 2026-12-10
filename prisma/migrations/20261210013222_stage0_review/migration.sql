-- DropForeignKey
ALTER TABLE "DiscussionPost" DROP CONSTRAINT "DiscussionPost_parentId_fkey";

-- DropForeignKey
ALTER TABLE "Learner" DROP CONSTRAINT "Learner_ltiPlatformId_fkey";

-- DropIndex
DROP INDEX "Attempt_lessonId_learnerId_number_key";

-- DropIndex
DROP INDEX "Clip_lessonId_position_key";

-- DropIndex
DROP INDEX "TrailAttempt_trailId_learnerId_key";

-- DropIndex
DROP INDEX "TrailLeg_trailId_position_key";

-- AlterTable
ALTER TABLE "Attempt" ADD COLUMN     "resourceLinkId" TEXT;

-- AlterTable
ALTER TABLE "GradeSync" ADD COLUMN     "attemptId" TEXT;

-- AlterTable
ALTER TABLE "Interaction" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Lesson" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TrailAttempt" ADD COLUMN     "resourceLinkId" TEXT;

-- CreateIndex
CREATE INDEX "Attempt_lessonId_learnerId_resourceLinkId_number_idx" ON "Attempt"("lessonId", "learnerId", "resourceLinkId", "number");

-- CreateIndex
CREATE INDEX "Clip_lessonId_position_idx" ON "Clip"("lessonId", "position");

-- CreateIndex
CREATE INDEX "TrailAttempt_trailId_learnerId_resourceLinkId_idx" ON "TrailAttempt"("trailId", "learnerId", "resourceLinkId");

-- CreateIndex
CREATE INDEX "TrailLeg_trailId_position_idx" ON "TrailLeg"("trailId", "position");

-- AddForeignKey
ALTER TABLE "Learner" ADD CONSTRAINT "Learner_ltiPlatformId_fkey" FOREIGN KEY ("ltiPlatformId") REFERENCES "LtiPlatform"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attempt" ADD CONSTRAINT "Attempt_resourceLinkId_fkey" FOREIGN KEY ("resourceLinkId") REFERENCES "LtiResourceLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscussionPost" ADD CONSTRAINT "DiscussionPost_instructorId_fkey" FOREIGN KEY ("instructorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscussionPost" ADD CONSTRAINT "DiscussionPost_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "DiscussionPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrailAttempt" ADD CONSTRAINT "TrailAttempt_resourceLinkId_fkey" FOREIGN KEY ("resourceLinkId") REFERENCES "LtiResourceLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GradeSync" ADD CONSTRAINT "GradeSync_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "Attempt"("id") ON DELETE SET NULL ON UPDATE CASCADE;
