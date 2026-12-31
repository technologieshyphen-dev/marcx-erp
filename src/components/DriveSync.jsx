// Header button + dialog that shows where the ERP data is saved (Google Drive or this browser)
// and offers sync, JSON backup and restore.
import { useEffect, useRef, useState } from "react";
import { can, ownWorkOnly } from "../lib/access.js";
import { fmtDateTime } from "../lib/format.js";
import { api, downloadExcel } from "../sync/client.js";
import { useStore } from "../store.jsx";

const DOT = {
  saved: "saved",
  idle: "saved",
  saving: "saving",
  held: "saving",
  error: "error",
  offline: "error",
  local: "offline",
  checking: "offline",
};

function label(mode, sync) {
  if (mode === "local") return "This browser";
  if (sync.status === "saving") return "Saving…";
  if (sync.status === "held") return "Undo?";
  if (sync.status === "error" || sync.status === "offline") return "Not saved";
  return "Backup";
}

const CloudIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M6 17h12a4 4 0 0 0 0-8 6 6 0 0 0-11.6-1A4.6 4.6 0 0 0 6 17ZM12 11v8m-3-3 3 3 3-3" />
  </svg>
);

function download(name, content, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

function DriveDialog({ open, onClose }) {
  const ref = useRef(null);
  const fileRef = useRef(null);
  const { S, mode, sync, syncNow, restoreBackup, user, toast, health, confirm } =
    useStore();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const owner = can(user, "settings", "full");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const run = async (key, fn) => {
    setBusy(key);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage(e.message || "Something went wrong");
    } finally {
      setBusy("");
    }
  };

  const exportJson = () =>
    run("export", async () => {
      if (mode === "server" && owner) {
        const { backup, saved } = await api.exportAll();
        download(`MARCX-ERP-${stamp()}.json`, JSON.stringify(backup, null, 2));
        setMessage(`Backup downloaded and saved in Drive › ${saved.name}`);
      } else {
        download(
          `MARCX-ERP-${stamp()}.json`,
          JSON.stringify(
            {
              format: "MARCX_ERP_BACKUP",
              version: 1,
              createdAt: new Date().toISOString(),
              data: S,
            },
            null,
            2,
          ),
        );
        setMessage("Backup downloaded.");
      }
    });

  const restore = (file) =>
    run("restore", async () => {
      let text;
      if (/\.zip$/i.test(file.name)) {
        const { default: JSZip } = await import("jszip");
        const zip = await JSZip.loadAsync(await file.arrayBuffer());
        const entry = zip.file(/\.json$/i)[0];
        if (!entry) throw new Error("This ZIP has no MARCX backup in it.");
        text = await entry.async("string");
      } else text = await file.text();
      const pack = JSON.parse(text);
      // the popup stands on the page itself, so this window closes first
      onClose();
      await confirm({
        title: "Replace the whole book with this backup?",
        lines: [["File", file.name], pack.createdAt && ["Made on", fmtDateTime(pack.createdAt)]],
        warn: "Everything entered after this backup is gone from the book.",
        text: "A copy of the book as it is now is kept first.",
        word: "RESTORE",
        tone: "danger",
        yes: "Yes, replace everything",
        run: async () => {
          await restoreBackup(pack);
          toast("Backup restored");
        },
      });
    });

  const status =
    mode === "local"
      ? "Saved in this browser only"
      : sync.status === "held"
        ? "The last change is saved in a few seconds"
        : sync.status === "saving"
        ? `Saving ${sync.pending || ""} change${sync.pending === 1 ? "" : "s"}…`
        : sync.status === "error" || sync.status === "offline"
          ? "Changes are waiting to be saved"
          : `All changes saved${sync.storage === "drive" ? " to Google Drive" : ""}`;

  return (
    <dialog
      ref={ref}
      className="mdrive-dialog"
      onClose={onClose}
      onCancel={onClose}
      aria-labelledby="mdrive-title"
    >
      <div className="mdrive-head">
        <div className="mdrive-mark">
          <CloudIcon />
        </div>
        <div>
          <h2 id="mdrive-title">
            {mode === "local"
              ? "Browser storage"
              : sync.storage === "drive"
                ? "Google Drive storage"
                : "Server storage"}
          </h2>
          <p>
            {mode === "server"
              ? sync.storage === "drive"
                ? "Every create, edit and delete is saved as JSON files in your company Drive folder."
                : "Every create, edit and delete is saved as JSON files on the server (development storage)."
              : "No server storage is configured for this site, so records stay on this device."}
          </p>
        </div>
        <button
          className="mdrive-close"
          type="button"
          aria-label="Close"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="mdrive-body">
        <div className="mdrive-status" data-testid="drive-status">
          <strong>{status}</strong>
          {mode === "server" && (
            <small>
              Revision {sync.rev}
              {sync.savedAt ? ` · last saved ${fmtDateTime(sync.savedAt)}` : ""}
              {sync.folder?.name ? ` · folder “${sync.folder.name}”` : ""}
              {health?.googleAccount
                ? ` · Google account ${health.googleAccount}`
                : ""}
            </small>
          )}
          {sync.message && <small>{sync.message}</small>}
        </div>
        <div className="mdrive-actions">
          {mode === "server" && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() => run("sync", syncNow)}
            >
              {busy === "sync" ? "Syncing…" : "Sync now"}
            </button>
          )}
          {mode === "server" && sync.folder?.link && (
            <button
              type="button"
              onClick={() =>
                window.open(sync.folder.link, "_blank", "noopener")
              }
            >
              Open Drive folder
            </button>
          )}
          {mode === "server" &&
            ["owner", "accountant"].includes(user?.role) && (
              <button
                type="button"
                disabled={!!busy}
                onClick={() =>
                  run("excel", async () => {
                    await downloadExcel();
                    setMessage("Excel downloaded.");
                  })
                }
              >
                {busy === "excel" ? "Preparing…" : "Download Excel"}
              </button>
            )}
          <button
            type="button"
            disabled={(mode === "server" && !owner) || !!busy}
            onClick={exportJson}
          >
            {busy === "export" ? "Preparing…" : "Download backup"}
          </button>
          <button
            type="button"
            disabled={!owner || !!busy}
            onClick={() => fileRef.current?.click()}
          >
            Restore backup…
          </button>
          {mode === "server" && owner && health?.googleSource === "app" && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() => {
                onClose();
                confirm({
                  title: "Connect the Google account again?",
                  text: "Google opens and asks you to sign in with the company’s account. Your data stays where it is.",
                  money: false,
                  yes: "Yes, open Google",
                  run: async () => {
                    const { authUrl } = await api.googleConnect({});
                    window.location.href = authUrl;
                  },
                });
              }}
            >
              Reconnect Google
            </button>
          )}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json,.zip"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) restore(f);
          }}
        />
        <p className="mdrive-message" role="status">
          {message}
        </p>
        <div className="mdrive-note">
          {mode === "server" ? (
            <p>
              <b>Live › MARCX ERP Data.xlsx</b> is the Excel copy, one sheet per
              register, updated after every change. Bills, receipts and photos
              are in <b>Periods</b>, one folder per month and one per bill.
              Seller IDs are in <b>KYC (private)</b>. Every night a backup goes
              to <b>Backups › Daily</b>. Please do not move or edit the files in{" "}
              <b>Live</b>. Space used, backups and the restore test are in
              Settings → Storage & backup.
            </p>
          ) : (
            <p>
              To save to Google Drive, the site owner sets the Google
              credentials on the server (see README → “Google Drive setup”).
              Until then use <b>Download backup</b> regularly.
            </p>
          )}
        </div>
      </div>
    </dialog>
  );
}

export function DriveSyncButton() {
  const { user, mode, sync } = useStore();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  // a staff login sees only whether its work is saved, nothing about the company’s Drive
  if (ownWorkOnly(user))
    return (
      <span className="marcx-drive-trigger" role="status" title={label(mode, sync)} aria-label={label(mode, sync)}>
        <CloudIcon />
        <span className="marcx-dot" data-state={DOT[sync.status] || "offline"} />
      </span>
    );
  return (
    <>
      <button
        type="button"
        className="marcx-drive-trigger"
        title={mode === "server" ? "Google Drive sync" : "Backup"}
        aria-label="Storage and backup"
        onClick={() => setOpen(true)}
      >
        <CloudIcon />
        <span className="marcx-drive-label">{label(mode, sync)}</span>
        <span
          className="marcx-dot"
          data-state={DOT[sync.status] || "offline"}
        />
      </button>
      <DriveDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}
