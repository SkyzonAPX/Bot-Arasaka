-- CreateTable
CREATE TABLE "MessageLog" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "edits" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MessageLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MessageLog_guildId_createdAt_idx" ON "MessageLog"("guildId", "createdAt");

-- CreateIndex
CREATE INDEX "MessageLog_guildId_authorId_idx" ON "MessageLog"("guildId", "authorId");

-- CreateIndex
CREATE UNIQUE INDEX "MessageLog_guildId_messageId_key" ON "MessageLog"("guildId", "messageId");
