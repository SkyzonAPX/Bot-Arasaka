-- CreateTable
CREATE TABLE "BulkToken" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetIds" TEXT[],
    "params" JSONB NOT NULL DEFAULT '{}',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BulkToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BulkToken_expiresAt_idx" ON "BulkToken"("expiresAt");
