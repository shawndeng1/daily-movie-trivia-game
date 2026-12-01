import { pgTable, text, boolean, timestamp } from "drizzle-orm/pg-core";

const date = (name: string) => timestamp(name, { withTimezone: true });
const common = () => ({
  id: text("id").primaryKey(),
  createdAt: date("createdAt").notNull(),
  updatedAt: date("updatedAt").notNull(),
});
export const user = pgTable("auth_user", {
  ...common(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  emailVerified: boolean("emailVerified").notNull(),
  image: text("image"),
});
export const session = pgTable("auth_session", {
  ...common(),
  userId: text("userId").notNull(),
  token: text("token").notNull(),
  expiresAt: date("expiresAt").notNull(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
});
export const account = pgTable("auth_account", {
  ...common(),
  userId: text("userId").notNull(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  password: text("password"),
  scope: text("scope"),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: date("accessTokenExpiresAt"),
  refreshTokenExpiresAt: date("refreshTokenExpiresAt"),
});
export const verification = pgTable("auth_verification", {
  ...common(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: date("expiresAt").notNull(),
});
