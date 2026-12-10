import { useEffect, useState } from "react";
import {
  getProfilePhoto,
  uploadProfilePhoto,
  deleteProfilePhoto,
} from "../lib/api";
import { errorText } from "../lib/labels";

export default function ProfilePhoto({ changed }: { changed: () => void }) {
  const [url, set] = useState<string | null>(null),
    [busy, wait] = useState(true),
    [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    getProfilePhoto()
      .then((p) => live && set(p.photoUrl))
      .catch((e) => live && fail(errorText(e)))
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
      fail(errorText(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="profile-widget">
      {url && <img src={url} alt="Your try-on reference" />}
      <div className="profile-copy">
        <strong>See outfits on you (optional)</strong>
        <small>
          Stored on this local server. Generating AI try-ons sends it to Google
          Gemini when an API key is configured.
        </small>
        <div className="profile-actions">
          <label>
            {url ? "Change photo" : "Upload photo"}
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
          </label>
          {url && (
            <button disabled={busy} onClick={() => update()}>
              Remove
            </button>
          )}
        </div>
        {error && <small role="alert">{error}</small>}
      </div>
    </div>
  );
}
