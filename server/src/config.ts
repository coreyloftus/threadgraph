import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import dotenv from "dotenv";
import { z } from "zod";
export const root = fileURLToPath(new URL("../../", import.meta.url));
dotenv.config({ path: resolve(root, ".env"), quiet: true });
const env = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    AI_MODE: z.enum(["auto", "offline"]).default("auto"),
    GEMINI_IMAGE_MODEL: z.string().default("gemini-2.5-flash-image"),
    GEMINI_API_KEY: z.string().optional(),
    RELATE_DB_PATH: z.string().default("data/wardrobe"),
  })
  .parse(process.env);
export const config = {
  ...env,
  geminiImageModel: env.GEMINI_IMAGE_MODEL,
  dbPath:
    env.RELATE_DB_PATH === ":memory:"
      ? ":memory:"
      : resolve(root, env.RELATE_DB_PATH),
  photoDir: resolve(root, "data/photos"),
};
