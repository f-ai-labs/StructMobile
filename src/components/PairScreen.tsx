import { useState } from "react";
import { claimPairing, type DesktopConnection } from "../lib/desktopClient";

/**
 * Pairing screen: enter the desktop's LAN address and the 6-digit code shown
 * in the Struct desktop window ("Phone pairing" card), like `opencode pair`.
 */
export default function PairScreen({
  onPaired,
  onCancel,
}: {
  onPaired: (conn: DesktopConnection) => void;
  /** When set (opened as an overlay over the chat UI), show a Cancel button. */
  onCancel?: () => void;
}) {
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pair = async () => {
    setError(null);
    if (!address.trim()) return setError("Enter the address shown on the desktop (e.g. 192.168.1.20:47631).");
    if (code.replace(/\D/g, "").length !== 6) return setError("Pairing codes are 6 digits.");
    setBusy(true);
    try {
      const conn = await claimPairing(address, code);
      onPaired(conn);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-4 px-5 py-8">
      <div>
        <h1 className="text-xl font-semibold text-(--text-primary)">Pair with Struct desktop</h1>
        <p className="mt-1 text-sm text-(--text-secondary)">
          Struct Mobile runs your desktop's agent: chats, tools and approvals happen on the
          computer, this phone just drives it. On the desktop, look for the "Phone pairing"
          card in the top-right corner — it shows the address and a 6-digit code (valid 5
          minutes). Both devices must be on the same Wi-Fi.
        </p>
      </div>

      <label className="flex flex-col gap-1 text-sm text-(--text-secondary)">
        Desktop address
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="192.168.1.20:47631"
          inputMode="text"
          autoCapitalize="off"
          autoCorrect="off"
          className="rounded-lg border border-(--border) bg-(--bg-elevated) px-3 py-2.5 text-(--text-primary) outline-none focus:border-(--border-strong)"
        />
      </label>

      <label className="flex flex-col gap-1 text-sm text-(--text-secondary)">
        Pairing code
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="123456"
          inputMode="numeric"
          className="rounded-lg border border-(--border) bg-(--bg-elevated) px-3 py-2.5 font-mono text-lg tracking-[0.3em] text-(--text-primary) outline-none focus:border-(--border-strong)"
        />
      </label>

      {error && <p className="text-sm text-red-400">{error}</p>}

      <button
        onClick={() => void pair()}
        disabled={busy}
        className="rounded-lg bg-(--fill-2) px-4 py-3 font-medium text-(--text-primary) disabled:opacity-50"
      >
        {busy ? "Pairing…" : "Pair this phone"}
      </button>

      {onCancel && (
        <button
          onClick={onCancel}
          className="rounded-lg border border-(--border) px-4 py-3 text-sm text-(--text-secondary)"
        >
          Cancel
        </button>
      )}
    </div>
  );
}
