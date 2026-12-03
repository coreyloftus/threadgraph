import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { bodyLimit } from "hono/body-limit";
import { join } from "node:path";
import {
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { photoLimit, validatePhoto } from "../services/garmentService.js";

const formats = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
export function currentProfile(dir: string) {
  for (const [ext, mimeType] of Object.entries(formats)) {
    const name = "profile." + ext;
    const path = join(dir, name);
    const stat = statSync(path, { throwIfNoEntry: false });
    if (stat?.isFile())
      return {
        path,
        mimeType,
        mtimeMs: stat.mtimeMs,
        photoUrl: "/photos/" + name + "?v=" + stat.mtimeMs,
        updatedAt: stat.mtime.toISOString(),
      };
  }
  return null;
}
export function profileRoutes(dir: string) {
  const app = new Hono();
  const clear = (keep?: string) => {
    for (const ext of Object.keys(formats))
      if (ext !== keep) rmSync(join(dir, "profile." + ext), { force: true });
  };
  app.use("/photo", bodyLimit({ maxSize: photoLimit + 128 * 1024 }));
  app.get("/photo", (c) => {
    const p = currentProfile(dir);
    return c.json({
      hasPhoto: !!p,
      photoUrl: p?.photoUrl ?? null,
      updatedAt: p?.updatedAt ?? null,
    });
  });
  app.post("/photo", async (c) => {
    const { photo } = await c.req.parseBody();
    if (!(photo instanceof File))
      throw new HTTPException(400, { message: "Missing photo" });
    validatePhoto(photo);
    const bytes = Buffer.from(await photo.arrayBuffer());
    const ext = bytes
      .subarray(0, 8)
      .equals(Buffer.from("89504e470d0a1a0a", "hex"))
      ? "png"
      : bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))
        ? "jpg"
        : bytes.toString("latin1", 0, 4) === "RIFF" &&
            bytes.toString("latin1", 8, 12) === "WEBP"
          ? "webp"
          : null;
    if (!ext || formats[ext] !== photo.type)
      throw new HTTPException(400, {
        message: "Image signature does not match its type",
      });
    mkdirSync(dir, { recursive: true });
    const temp = join(dir, randomUUID() + ".tmp");
    try {
      writeFileSync(temp, bytes, { mode: 0o600, flag: "wx" });
      renameSync(temp, join(dir, "profile." + ext));
      clear(ext);
    } finally {
      rmSync(temp, { force: true });
    }
    return c.json({ hasPhoto: true, photoUrl: currentProfile(dir)!.photoUrl });
  });
  app.delete("/photo", (c) => {
    clear();
    return c.json({ hasPhoto: false, photoUrl: null });
  });
  return app;
}
