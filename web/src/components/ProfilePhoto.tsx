import { useEffect, useState } from "react";
import {
  getProfilePhoto,
  uploadProfilePhoto,
  deleteProfilePhoto,
} from "../lib/api";
export default function ProfilePhoto({ changed }: { changed: () => void }) {
  const [url, set] = useState<string | null>(null),
    [busy, wait] = useState(true),
    [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    getProfilePhoto()
      .then((p) => live && set(p.photoUrl))
      .catch((e) => live && fail(String(e)))
      .finally(() => live && wait(false));
    return () => {
      live = false;
    };
  }, []);
  async function update(file?: File) {
    wait(true);
    fail("");
    try {
      set(
        (file ? await uploadProfilePhoto(file) : await deleteProfilePhoto())
          .photoUrl,
      );
      changed();
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="profile-widget">
      {url && <img src={url} alt="Your try-on reference" />}
      <div>
        <strong>Your Try-On Photo</strong>
        <small>Stored locally only · optional</small>
        <label>
          Upload photo
          <input
            disabled={busy}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void update(file);
            }}
          />
        </label>{" "}
        {url && (
          <button disabled={busy} onClick={() => update()}>
            Remove
          </button>
        )}
        {error && <small role="alert">{error}</small>}
      </div>
    </div>
  );
}
