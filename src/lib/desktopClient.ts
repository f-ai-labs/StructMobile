/**
 * Struct desktop remote client (OpenCode-style pairing).
 *
 * The desktop app is the host: it runs the agent loop, sessions and tools.
 * This phone is a thin client — pair once with the 6-digit code shown on the
 * desktop (LAN, 5-minute expiry), then drive that desktop over HTTP + SSE.
 * See `electron/remoteServer.cjs` in the Struct desktop repo.
 */

export interface DesktopConnection {
  baseUrl: string;
  token: string;
}

export interface RemoteSessionSummary {
  id: string;
  title: string;
  updatedAt: number;
  createdAt: number;
  messageCount: number;
  /** Desktop project folder the chat belongs to, when it has one. */
  workspaceRoot?: string | null;
}

export interface RemoteMessage {
  role: string;
  content: string;
  /** Tool-result images (media editor snapshots, generated media) as data URLs. */
  images?: string[];
  toolCalls?: { id: string; name: string }[];
  toolCallId?: string;
  toolName?: string;
  model?: string;
  provider?: string;
}

export interface RemoteActivity {
  id: string;
  tool: string;
  status: string;
  messageIndex: number;
  output?: string;
  error?: string;
  durationMs?: number;
}

export interface RemoteSession extends RemoteSessionSummary {
  messages: RemoteMessage[];
  /** Desktop tool-activity rows (files/shell/git/computer/MCP…). */
  activities?: RemoteActivity[];
  /** Desktop-side error for the last run, when the provider call failed. */
  error?: string;
}

export type RemoteEvent =
  | { type: "session-updated"; sessionId?: string | null }
  | { type: "approval-request"; id: string; tool: string }
  | {
      type: "question-request";
      id: string;
      question: string;
      header?: string;
      options?: string[];
    }
  | { type: "turn-done"; sessionId?: string | null; error?: string }
  | { type: "ready" };

const STORAGE_KEY = "structDesktopConnection";

export function normalizeBaseUrl(input: string): string {
  let raw = input.trim().replace(/\/+$/, "");
  if (!raw) return "";
  if (!/^https?:\/\//i.test(raw)) raw = `http://${raw}`;
  return raw;
}

export function loadConnection(): DesktopConnection | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DesktopConnection;
    return parsed.baseUrl && parsed.token ? parsed : null;
  } catch {
    return null;
  }
}

export function saveConnection(conn: DesktopConnection): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(conn));
  } catch {
    /* storage unavailable (private mode): pairing lasts for this session */
  }
}

export function clearConnection(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error || `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

/** Exchange a one-time desktop pair code for a persistent token. */
export async function claimPairing(baseUrl: string, code: string): Promise<DesktopConnection> {
  const base = normalizeBaseUrl(baseUrl);
  let res: Response;
  try {
    res = await fetch(`${base}/pair/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: code.replace(/\D/g, "") }),
    });
  } catch {
    throw new Error(`Can't reach ${base}. Is the desktop app open and on the same Wi-Fi?`);
  }
  if (!res.ok) throw new Error(await readError(res));
  const body = (await res.json()) as { token: string };
  const conn = { baseUrl: base, token: body.token };
  saveConnection(conn);
  return conn;
}

export class DesktopClient {
  private conn: DesktopConnection;
  constructor(conn: DesktopConnection) {
    this.conn = conn;
  }

  get baseUrl(): string {
    return this.conn.baseUrl;
  }

  private async api<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.conn.baseUrl}${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${this.conn.token}`,
          "content-type": "application/json",
          ...(init?.headers ?? {}),
        },
      });
    } catch {
      throw new Error("Lost connection to the desktop. Is it still open on the same Wi-Fi?");
    }
    if (res.status === 401) throw new Error("Desktop rejected this phone's pairing. Pair again.");
    if (!res.ok) throw new Error(await readError(res));
    return (await res.json()) as T;
  }

  info(): Promise<{ name: string; host: string; port: number }> {
    return this.api("/api/info");
  }

  listSessions(): Promise<RemoteSessionSummary[]> {
    return this.api("/api/sessions");
  }

  getSession(id: string): Promise<RemoteSession> {
    return this.api(`/api/sessions/${encodeURIComponent(id)}`);
  }

  /**
   * Send a message. The desktop acks immediately ({accepted:true}) and the
   * turn streams back over SSE (session-updated … turn-done) — the HTTP
   * request never stays open for the whole run. `images` are data URLs the
   * desktop saves to files and opens in its media editor.
   */
  sendMessage(
    text: string,
    sessionId: string | null,
    images?: string[],
  ): Promise<{ accepted: boolean }> {
    return this.api("/api/messages", {
      method: "POST",
      body: JSON.stringify({
        text,
        sessionId,
        ...(images?.length ? { images } : {}),
      }),
    });
  }

  /** Stop the desktop's current run. */
  interrupt(): Promise<{ ok: boolean }> {
    return this.api("/api/interrupt", { method: "POST", body: "{}" });
  }

  /** What the desktop agent is currently waiting on (approval/question). */
  getPending(): Promise<{
    approval: { id: string; tool: string } | null;
    question: { id: string; question: string; options?: string[] } | null;
  }> {
    return this.api("/api/pending");
  }

  /** Answer an `ask_user` question the desktop agent asked (phone sheet). */
  answerQuestion(
    id: string,
    answer: { selected: string[]; other?: string } | null,
  ): Promise<{ ok: boolean }> {
    return this.api("/api/questions", {
      method: "POST",
      body: JSON.stringify({ id, answer }),
    });
  }

  answerApproval(id: string, approved: boolean): Promise<{ ok: boolean }> {
    return this.api("/api/approvals", {
      method: "POST",
      body: JSON.stringify({ id, approved }),
    });
  }

  /**
   * SSE stream (fetch-based so the auth token can be sent as a header).
   * Auto-reconnects with backoff when the connection drops — a single dead
   * stream previously meant "never synced again".
   */
  subscribeEvents(onEvent: (event: RemoteEvent) => void): () => void {
    const ctrl = new AbortController();
    void (async () => {
      let delay = 1000;
      while (!ctrl.signal.aborted) {
        try {
          const res = await fetch(`${this.conn.baseUrl}/api/events`, {
            headers: { authorization: `Bearer ${this.conn.token}` },
            signal: ctrl.signal,
          });
          if (!res.ok || !res.body) throw new Error(`events endpoint ${res.status}`);
          delay = 1000;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let idx: number;
            while ((idx = buffer.indexOf("\n\n")) >= 0) {
              const frame = buffer.slice(0, idx);
              buffer = buffer.slice(idx + 2);
              for (const line of frame.split("\n")) {
                if (line.startsWith("data: ")) {
                  try {
                    onEvent(JSON.parse(line.slice(6)) as RemoteEvent);
                  } catch {
                    /* keepalive / partial frame */
                  }
                }
              }
            }
          }
        } catch {
          /* aborted, or desktop went away — reconnect below */
        }
        if (ctrl.signal.aborted) break;
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 5000);
      }
    })();
    return () => ctrl.abort();
  }
}
