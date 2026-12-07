-- DropIndex
DROP INDEX "AuditLog_guildId_actorId_idx";

-- DropIndex
DROP INDEX "AuditLog_guildId_targetId_idx";

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "commandId" TEXT,
ADD COLUMN     "correlationId" TEXT,
ADD COLUMN     "newValue" JSONB,
ADD COLUMN     "oldValue" JSONB,
ADD COLUMN     "reason" TEXT;

-- AlterTable
ALTER TABLE "MemberProfile" ADD COLUMN     "category" TEXT,
ADD COLUMN     "messageCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "trustLevel" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "watchStatus" TEXT NOT NULL DEFAULT 'none';

-- CreateTable
CREATE TABLE "MemberTag" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberTag_pkey" PRIMARY KEY ("guildId","userId","tag")
);

-- CreateTable
CREATE TABLE "RoleChange" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actorId" TEXT,
    "origin" TEXT NOT NULL DEFAULT 'discord',
    "source" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoleChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NicknameChange" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "oldNick" TEXT,
    "newNick" TEXT,
    "actorId" TEXT,
    "origin" TEXT NOT NULL DEFAULT 'discord',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NicknameChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageEvent" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "length" INTEGER NOT NULL DEFAULT 0,
    "attachments" INTEGER NOT NULL DEFAULT 0,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageHourly" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "hour" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MessageHourly_pkey" PRIMARY KEY ("guildId","userId","channelId","hour")
);

-- CreateTable
CREATE TABLE "VoiceEvent" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channelId" TEXT,
    "kind" TEXT NOT NULL,
    "fromChannelId" TEXT,
    "origin" TEXT NOT NULL DEFAULT 'discord',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VoiceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VoiceSession" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "durationSec" INTEGER,
    "origin" TEXT NOT NULL DEFAULT 'discord',

    CONSTRAINT "VoiceSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityEvent" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "data" JSONB,
    "origin" TEXT NOT NULL DEFAULT 'discord',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationEvent" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "userId" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT true,
    "outcome" TEXT NOT NULL,
    "detail" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AutomationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberTag_guildId_tag_idx" ON "MemberTag"("guildId", "tag");

-- CreateIndex
CREATE INDEX "RoleChange_guildId_userId_at_idx" ON "RoleChange"("guildId", "userId", "at");

-- CreateIndex
CREATE INDEX "RoleChange_guildId_kind_at_idx" ON "RoleChange"("guildId", "kind", "at");

-- CreateIndex
CREATE INDEX "NicknameChange_guildId_userId_at_idx" ON "NicknameChange"("guildId", "userId", "at");

-- CreateIndex
CREATE INDEX "MessageEvent_guildId_userId_at_idx" ON "MessageEvent"("guildId", "userId", "at");

-- CreateIndex
CREATE INDEX "MessageEvent_guildId_kind_at_idx" ON "MessageEvent"("guildId", "kind", "at");

-- CreateIndex
CREATE INDEX "MessageEvent_guildId_channelId_at_idx" ON "MessageEvent"("guildId", "channelId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "MessageEvent_guildId_messageId_kind_at_key" ON "MessageEvent"("guildId", "messageId", "kind", "at");

-- CreateIndex
CREATE INDEX "MessageHourly_guildId_hour_idx" ON "MessageHourly"("guildId", "hour");

-- CreateIndex
CREATE INDEX "VoiceEvent_guildId_userId_at_idx" ON "VoiceEvent"("guildId", "userId", "at");

-- CreateIndex
CREATE INDEX "VoiceEvent_guildId_kind_at_idx" ON "VoiceEvent"("guildId", "kind", "at");

-- CreateIndex
CREATE INDEX "VoiceSession_guildId_userId_startedAt_idx" ON "VoiceSession"("guildId", "userId", "startedAt");

-- CreateIndex
CREATE INDEX "VoiceSession_guildId_endedAt_idx" ON "VoiceSession"("guildId", "endedAt");

-- CreateIndex
CREATE INDEX "ActivityEvent_guildId_userId_at_idx" ON "ActivityEvent"("guildId", "userId", "at");

-- CreateIndex
CREATE INDEX "ActivityEvent_guildId_type_at_idx" ON "ActivityEvent"("guildId", "type", "at");

-- CreateIndex
CREATE INDEX "AutomationEvent_guildId_userId_at_idx" ON "AutomationEvent"("guildId", "userId", "at");

-- CreateIndex
CREATE INDEX "AutomationEvent_guildId_ruleId_at_idx" ON "AutomationEvent"("guildId", "ruleId", "at");

-- CreateIndex
CREATE INDEX "AuditLog_guildId_actorId_createdAt_idx" ON "AuditLog"("guildId", "actorId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_guildId_targetId_createdAt_idx" ON "AuditLog"("guildId", "targetId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_guildId_source_createdAt_idx" ON "AuditLog"("guildId", "source", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_guildId_action_createdAt_idx" ON "AuditLog"("guildId", "action", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_correlationId_idx" ON "AuditLog"("correlationId");


-- Append-only : UPDATE/DELETE interdits sauf session de maintenance (purge de rétention, effacement).
CREATE OR REPLACE FUNCTION arasaka_append_only() RETURNS trigger AS $$
BEGIN
  IF current_setting('arasaka.maintenance', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'append-only: % sur "%" interdit', TG_OP, TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

-- Une session vocale peut être fermée (endedAt/durationSec/origin) mais jamais réécrite autrement.
CREATE OR REPLACE FUNCTION arasaka_voice_session_guard() RETURNS trigger AS $$
BEGIN
  IF current_setting('arasaka.maintenance', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND OLD."id" = NEW."id" AND OLD."guildId" = NEW."guildId" AND OLD."userId" = NEW."userId"
     AND OLD."channelId" = NEW."channelId" AND OLD."startedAt" = NEW."startedAt"
     AND OLD."endedAt" IS NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'append-only: % sur "VoiceSession" interdit', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AuditLog_append_only" BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION arasaka_append_only();
CREATE TRIGGER "MessageEvent_append_only" BEFORE UPDATE OR DELETE ON "MessageEvent" FOR EACH ROW EXECUTE FUNCTION arasaka_append_only();
CREATE TRIGGER "VoiceEvent_append_only" BEFORE UPDATE OR DELETE ON "VoiceEvent" FOR EACH ROW EXECUTE FUNCTION arasaka_append_only();
CREATE TRIGGER "RoleChange_append_only" BEFORE UPDATE OR DELETE ON "RoleChange" FOR EACH ROW EXECUTE FUNCTION arasaka_append_only();
CREATE TRIGGER "NicknameChange_append_only" BEFORE UPDATE OR DELETE ON "NicknameChange" FOR EACH ROW EXECUTE FUNCTION arasaka_append_only();
CREATE TRIGGER "ActivityEvent_append_only" BEFORE UPDATE OR DELETE ON "ActivityEvent" FOR EACH ROW EXECUTE FUNCTION arasaka_append_only();
CREATE TRIGGER "AutomationEvent_append_only" BEFORE UPDATE OR DELETE ON "AutomationEvent" FOR EACH ROW EXECUTE FUNCTION arasaka_append_only();
CREATE TRIGGER "VoiceSession_guard" BEFORE UPDATE OR DELETE ON "VoiceSession" FOR EACH ROW EXECUTE FUNCTION arasaka_voice_session_guard();
