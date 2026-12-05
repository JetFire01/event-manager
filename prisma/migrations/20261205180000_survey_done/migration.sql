-- Опросник проходят один раз: при первом заходе тусовка открывается на нём,
-- после «Сохранить ответы» вкладка пропадает, свои ответы правят в разделах.
ALTER TABLE "Participant" ADD COLUMN "surveyOpenedAt" DATETIME;
ALTER TABLE "Participant" ADD COLUMN "surveyDoneAt" DATETIME;
-- Кто уже отвечал на опросник, считается прошедшим его.
UPDATE "Participant" SET "surveyOpenedAt" = "updatedAt", "surveyDoneAt" = "updatedAt"
WHERE "id" IN (SELECT "participantId" FROM "SurveyResponse");
