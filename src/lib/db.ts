import { PrismaClient } from "@prisma/client";
import { poolerSafeUrl } from "./db-url";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

// Query logging stays off: queries can contain learner answers (FERPA).
export const db =
  globalForPrisma.prisma ??
  new PrismaClient({ log: ["error"], datasourceUrl: poolerSafeUrl(process.env.DATABASE_URL) });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
