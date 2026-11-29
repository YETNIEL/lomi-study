-- CreateUniqueIndex (idempotency for retried score submissions: same
-- user + game + client timestamp is the same submission, so a retry
-- after an aborted POST cannot store a duplicate row)
CREATE UNIQUE INDEX "GameScore_userId_game_clientTimestamp_key" ON "GameScore"("userId", "game", "clientTimestamp");
