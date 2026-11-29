/**
 * Route helpers: Zod body/params/query parsing into the structured
 * `{ error: { code, message, details } }` 400 shape, and the public user
 * mapping (never returns the password hash).
 */
import { z } from "zod";
import type { User } from "@prisma/client";
import type { UserPublic } from "@lomi-study/shared";
import { badRequest } from "../errors.js";

export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw badRequest("Request validation failed.", result.error.issues);
  }
  return result.data;
}

export function parseParams<T>(schema: z.ZodType<T>, params: unknown): T {
  const result = schema.safeParse(params);
  if (!result.success) {
    throw badRequest("Request validation failed.", result.error.issues);
  }
  return result.data;
}

export function parseQuery<T>(schema: z.ZodType<T>, query: unknown): T {
  const result = schema.safeParse(query);
  if (!result.success) {
    throw badRequest("Request validation failed.", result.error.issues);
  }
  return result.data;
}

export function toUserPublic(user: User): UserPublic {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    emailVerified: user.emailVerified,
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
