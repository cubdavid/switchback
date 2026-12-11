-- A reply keeps its "reply" mark when its first note is gone (learner record deleted), so it
-- never turns into a top-level note and still counts as a reply.
-- Written to be safe to run twice: an earlier copy of this migration carried a timestamp that
-- sorted before the table's own migration, and some databases already ran that copy.
ALTER TABLE "Annotation" ADD COLUMN IF NOT EXISTS "reply" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Annotation" SET "reply" = true WHERE "parentId" IS NOT NULL;

-- A group that still has notes is not removable: without its group a note would show to everyone.
ALTER TABLE "Annotation" DROP CONSTRAINT IF EXISTS "Annotation_groupId_fkey";
ALTER TABLE "Annotation" ADD CONSTRAINT "Annotation_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
