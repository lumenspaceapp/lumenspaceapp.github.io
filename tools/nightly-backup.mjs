/* Nightly backup of every Lumen workspace (run by .github/workflows/nightly-backup.yml).
   Reads each workspace with the Firebase service account and writes one encrypted file per workspace into backups/:
     <workspace>-<id>-<date>.lumenbak  =  "LUMENBAK1" + salt(16) + iv(12) + AES-256-GCM( gzip( JSON ) ) + tag(16)
   The JSON is the same as Settings → Backups → Export ({ lumenBackup: 1, ws, at, by, counts, data, pages }), so
   Settings → Backups → Restore from file reads it (it asks for the passphrase). The key comes from BACKUP_PASSPHRASE
   (PBKDF2-SHA256, 210 000 rounds). Nothing readable is written to the log: this repository is public.
   Env: FIREBASE_SERVICE_ACCOUNT (JSON), BACKUP_PASSPHRASE. Also notes the result in workspaces/<id>/settings/backup.nightly. */
import admin from "firebase-admin";
import { gzipSync } from "node:zlib";
import { randomBytes, pbkdf2Sync, createCipheriv } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const SKIP = new Set(["presence", "notifications", "logins", "apikeys"]); // live or private data: not worth restoring
const ROUNDS = 210000;
const pass = process.env.BACKUP_PASSPHRASE || "";
if (pass.length < 12) { console.error("BACKUP_PASSPHRASE is missing or shorter than 12 characters"); process.exit(1); }
let sa; try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || ""); } catch { console.error("FIREBASE_SERVICE_ACCOUNT isn't valid JSON"); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(sa) });
const db = admin.firestore();

// Firestore values -> plain JSON, the same way js/backups.js does it (Timestamps become { __ts: ms })
function enc(v) {
  if (v === null || v === undefined) return v ?? null;
  if (v instanceof admin.firestore.Timestamp) return { __ts: v.toMillis() };
  if (v instanceof admin.firestore.DocumentReference) return v.path;
  if (v instanceof admin.firestore.GeoPoint) return { lat: v.latitude, lng: v.longitude };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return null;
  if (Array.isArray(v)) return v.map(enc);
  if (typeof v === "object") { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = enc(x); return o; }
  return v;
}
function encrypt(buf) {
  const salt = randomBytes(16), iv = randomBytes(12), key = pbkdf2Sync(pass, salt, ROUNDS, 32, "sha256");
  const c = createCipheriv("aes-256-gcm", key, iv), ct = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([Buffer.from("LUMENBAK1"), salt, iv, ct, c.getAuthTag()]);
}
const slug = s => String(s || "workspace").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "workspace";

const day = new Date().toISOString().slice(0, 10);
mkdirSync("backups", { recursive: true });
const wss = await db.collection("workspaces").get();
let ok = 0, failed = 0, bytes = 0;
for (const w of wss.docs) {
  try {
    const d = w.data(), data = {}, counts = {}, pages = {};
    for (const col of await w.ref.listCollections()) {
      if (SKIP.has(col.id)) continue;
      const snap = await col.get();
      if (!snap.size) continue;
      if (col.id === "pages") snap.forEach(x => { pages[x.id] = enc(x.data()); });
      else { const o = {}; snap.forEach(x => { o[x.id] = enc(x.data()); }); data[col.id] = o; }
      counts[col.id] = snap.size;
    }
    const obj = { lumenBackup: 1, ws: { id: w.id, name: d.name || "", icon: d.icon || "", root: Array.isArray(d.root) ? d.root : [], branchLabel: d.branchLabel || "" },
      at: Date.now(), by: "nightly backup", counts, data, pages };
    const file = encrypt(gzipSync(Buffer.from(JSON.stringify(obj)), { level: 9 }));
    writeFileSync(`backups/${slug(d.name)}-${w.id}-${day}.lumenbak`, file);
    bytes += file.length; ok++;
    const items = Object.values(counts).reduce((a, n) => a + n, 0);
    await w.ref.collection("settings").doc("backup").set({ nightly: { lastAt: Date.now(), ok: true, size: file.length, items } }, { merge: true });
  } catch (e) {
    failed++;
    console.error(`workspace ${failed}: ${e.code || e.message}`); // no names or data in the public log
    await w.ref.collection("settings").doc("backup").set({ nightly: { lastAt: Date.now(), ok: false, error: String(e.code || "failed").slice(0, 80) } }, { merge: true }).catch(() => {});
  }
}
console.log(`Backed up ${ok} of ${wss.size} workspaces (${(bytes / 1048576).toFixed(1)} MB encrypted)${failed ? `, ${failed} failed` : ""}.`);
if (!ok && wss.size) process.exit(1);
