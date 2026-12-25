import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const backups = pgTable("backups", {
  id: text("id").primaryKey(), // sha256 of the user's private sync code
  data: jsonb("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
