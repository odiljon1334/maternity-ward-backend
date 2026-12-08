-- Terminal boshqaruvi: qurilma ma'lumoti, uzilgan o'tishlarni yuklash oynasi, amallar jurnali
ALTER TABLE "HikTerminal"
  ADD COLUMN "model" TEXT,
  ADD COLUMN "serialNumber" TEXT,
  ADD COLUMN "firmwareVersion" TEXT,
  ADD COLUMN "infoCheckedAt" TIMESTAMP(3),
  ADD COLUMN "backfillFrom" TIMESTAMP(3),
  ADD COLUMN "backfillUntil" TIMESTAMP(3),
  ADD COLUMN "lastBackfillAt" TIMESTAMP(3);

CREATE TABLE "HikTerminalLog" (
    "id" TEXT NOT NULL,
    "terminalId" TEXT NOT NULL,
    "hospitalId" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT true,
    "message" TEXT,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (now() AT TIME ZONE 'UTC'::text),

    CONSTRAINT "HikTerminalLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HikTerminalLog_terminalId_createdAt_idx" ON "HikTerminalLog"("terminalId", "createdAt");

ALTER TABLE "HikTerminalLog" ADD CONSTRAINT "HikTerminalLog_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "HikTerminal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
