-- CreateTable
CREATE TABLE "AutomodRule" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "simulate" BOOLEAN NOT NULL DEFAULT true,
    "config" JSONB NOT NULL DEFAULT '{}',
    "actions" JSONB NOT NULL DEFAULT '[]',
    "exemptRoleIds" TEXT[],
    "exemptUserIds" TEXT[],
    "exemptChannelIds" TEXT[],
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomodRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomodHit" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "ruleId" TEXT,
    "ruleName" TEXT NOT NULL,
    "ruleType" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "reason" TEXT NOT NULL,
    "simulated" BOOLEAN NOT NULL,
    "actionsTaken" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AutomodHit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutomodRule_guildId_enabled_idx" ON "AutomodRule"("guildId", "enabled");

-- CreateIndex
CREATE INDEX "AutomodHit_guildId_createdAt_idx" ON "AutomodHit"("guildId", "createdAt");

-- CreateIndex
CREATE INDEX "AutomodHit_guildId_userId_idx" ON "AutomodHit"("guildId", "userId");

-- AddForeignKey
ALTER TABLE "AutomodHit" ADD CONSTRAINT "AutomodHit_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "AutomodRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

