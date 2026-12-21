-- Persistent Better Auth rate-limit counters for multi-isolate Worker deployments.
-- Column names and types follow Better Auth 1.7.31's documented rateLimit schema.
CREATE TABLE "rateLimit" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "key" TEXT NOT NULL UNIQUE,
  "count" INTEGER NOT NULL,
  "lastRequest" INTEGER NOT NULL
);
