-- TASK-79.2: Make Job.primarySpecialization nullable for no-signal review queue & stub jobs
ALTER TABLE "Job" ALTER COLUMN "primarySpecialization" DROP NOT NULL;

