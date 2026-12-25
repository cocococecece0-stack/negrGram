import type { AuthAction, AuthValues } from "../components/AuthForm";
import { Rejected, type LoginTransport } from "./transport";

type View = {
  phase: "connecting" | "form" | "ready" | "unavailable";
  auth: string;
  pending: boolean;
  error: boolean;
};
const initial: View = {
  phase: "connecting",
  auth: "",
  pending: true,
  error: false,
};
const actionFor: Record<AuthAction, string> = {
  params: "WaitTdlibParameters",
  setAuthenticationPhoneNumber: "WaitPhoneNumber",
  checkAuthenticationCode: "WaitCode",
  checkAuthenticationPassword: "WaitPassword",
};

/** Never constructs the normal desktop app, which starts loading chats on Ready. */
export class LoginController {
  private view: View = initial;
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private epoch = 0;
  private disposed = false;
  private started = false;

  constructor(
    private bridge: LoginTransport,
    private interval = 750,
  ) {}
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  read = () => this.view;
  private change(view: View) {
    this.view = view;
    for (const fn of this.listeners) fn();
  }
  private active(n: number) {
    return !this.disposed && n === this.epoch;
  }

  start = async () => {
    if (this.started || this.disposed) return;
    this.started = true;
    const n = this.epoch;
    try {
      await this.bridge.start();
      if (this.active(n)) await this.poll(n);
    } catch {
      if (this.active(n)) this.stop("unavailable");
    }
  };
  private async poll(n: number, rejected = false) {
    if (!this.active(n)) return;
    try {
      const s = await this.bridge.snapshot();
      if (!this.active(n)) return;
      if (s.ready || s.authState === "Ready") return this.stop("ready");
      const auth = s.authState;
      if (auth === "Closed" || auth === "LoggingOut" || auth === "Closing")
        return this.stop("unavailable");
      this.change({
        phase: "form",
        auth,
        pending: s.pending,
        error:
          s.failed ||
          rejected ||
          (auth === this.view.auth && this.view.error && !s.pending),
      });
      this.timer = setTimeout(() => void this.poll(n), this.interval);
    } catch {
      if (this.active(n)) this.stop("unavailable");
    }
  }
  submit = async (expected: string, action: AuthAction, values: AuthValues) => {
    if (
      this.disposed ||
      this.view.phase !== "form" ||
      this.view.pending ||
      this.view.auth !== expected ||
      actionFor[action] !== expected
    )
      return;
    const n = ++this.epoch; // Makes any earlier poll unable to unlock this form.
    clearTimeout(this.timer);
    this.change({ ...this.view, pending: true, error: false });
    let rejected = false;
    try {
      await this.bridge.submit(action, values, crypto.randomUUID());
    } catch (e) {
      if (!this.active(n)) return;
      if (!(e instanceof Rejected)) return this.stop("unavailable"); // Ambiguous network result: never replay.
      rejected = true;
    }
    if (this.active(n)) await this.poll(n, rejected);
  };
  stop = (phase: "ready" | "unavailable" = "unavailable") => {
    if (this.disposed) return;
    this.disposed = true;
    clearTimeout(this.timer);
    this.bridge.close();
    this.change({ phase, auth: "", pending: true, error: false });
  };
}
