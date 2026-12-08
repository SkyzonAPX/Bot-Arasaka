-- AlterTable
ALTER TABLE "GuildConfig" ADD COLUMN     "reportCounter" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Report" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "reporterId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "channelId" TEXT,
    "messageId" TEXT,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "handledBy" TEXT,
    "handledAt" TIMESTAMP(3),
    "resolution" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Report_guildId_number_key" ON "Report"("guildId", "number");

-- CreateIndex
CREATE INDEX "Report_guildId_status_createdAt_idx" ON "Report"("guildId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Report_guildId_reporterId_createdAt_idx" ON "Report"("guildId", "reporterId", "createdAt");

-- CreateIndex
CREATE INDEX "Report_guildId_targetId_idx" ON "Report"("guildId", "targetId");
