import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../ui/outpost";
import { useT } from "./i18n";
import { frameMessages } from "./messages";

/**
 * Modal sheet on <dialog> (.dialog, DESIGN.md 0.2): head with title and
 * close button, a body and optional actions. Escape, the close button and
 * a click on the backdrop close it; with `dirty` they first ask whether to
 * discard what was entered (a stray tap next to the sheet on a phone must
 * not lose a half-written post). A Cancel button of the caller's closes
 * at once: that one says what it does.
 */
export function Dialog({
  title,
  onClose,
  children,
  actions,
  onSubmit,
  scroll = false,
  dirty = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** buttons at the bottom; inside the form when onSubmit is given */
  actions?: ReactNode;
  /** makes the dialog a form (Enter submits) */
  onSubmit?: () => void;
  scroll?: boolean;
  /** something entered here isn't saved: closing asks first */
  dirty?: boolean;
}) {
  const t = useT(frameMessages);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [asking, setAsking] = useState(false);
  const requestClose = () => (dirty ? setAsking(true) : onClose());

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const inner = (
    <>
      <div className="dialog-head">
        <h2 className="h2" id={titleId}>
          {title}
        </h2>
        <button type="button" className="btn btn-icon" aria-label={t("close")} onClick={requestClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="dialog-body">{children}</div>
      {actions && <div className="dialog-actions">{actions}</div>}
    </>
  );

  return (
    <dialog
      ref={ref}
      className={`dialog${scroll ? " dialog-scroll" : ""}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        requestClose();
      }}
      onClick={(e) => e.target === e.currentTarget && requestClose()}
    >
      {onSubmit ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {inner}
        </form>
      ) : (
        inner
      )}
      {asking &&
        createPortal(
          <ConfirmDialog
            title={t("discardTitle")}
            message={t("discardBody")}
            confirm={t("discard")}
            cancel={t("keepEditing")}
            onConfirm={() => {
              setAsking(false);
              onClose();
            }}
            onCancel={() => setAsking(false)}
          />,
          document.body,
        )}
    </dialog>
  );
}

/**
 * True once any of the values differs from what they were when the
 * component mounted: a form's `dirty` (`<Dialog dirty={useChanged(a, b)}>`).
 */
export function useChanged(...values: unknown[]) {
  const now = JSON.stringify(values);
  const [first] = useState(now);
  return now !== first;
}

/**
 * Asks before something that can't be taken back (delete, unpair, block):
 * the question, Cancel and the action in red. Use this, never
 * window.confirm (unstyled, in the browser's language, no red button).
 */
export function ConfirmDialog({
  title,
  message,
  confirm,
  cancel,
  tone = "crit",
  onConfirm,
  onCancel,
}: {
  /** default "Please confirm" */
  title?: string;
  /** the question, naming what is affected */
  message: ReactNode;
  /** the action's label (default "Delete") */
  confirm?: string;
  /** default "Cancel" */
  cancel?: string;
  /** crit: destroys something; primary: only asks */
  tone?: "crit" | "primary";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT(frameMessages);
  const keep = useRef<HTMLButtonElement>(null);
  // the safe choice has the focus: Enter or a double tap doesn't delete
  useEffect(() => keep.current?.focus(), []);
  return (
    <Dialog
      title={title ?? t("confirmTitle")}
      onClose={onCancel}
      actions={
        <>
          <button ref={keep} type="button" className="btn" onClick={onCancel}>
            {cancel ?? t("cancel")}
          </button>
          <button type="button" className={`btn ${tone === "crit" ? "btn-crit" : "btn-primary"}`} onClick={onConfirm}>
            {confirm ?? t("delete")}
          </button>
        </>
      }
    >
      <p>{message}</p>
    </Dialog>
  );
}

type ConfirmRequest = Omit<Parameters<typeof ConfirmDialog>[0], "onConfirm" | "onCancel">;

/**
 * `const [confirmEl, confirm] = useConfirm();` then
 * `if (await confirm({ message })) remove.mutate()` and render `{confirmEl}`
 * anywhere in the component (it goes to <body>, so it may sit in a form).
 */
export function useConfirm() {
  const [req, setReq] = useState<(ConfirmRequest & { resolve: (ok: boolean) => void }) | null>(null);
  const confirm = useCallback(
    (r: ConfirmRequest) => new Promise<boolean>((resolve) => setReq({ ...r, resolve })),
    [],
  );
  // an unmount while asking answers "no", so no caller waits forever
  const pending = useRef(req);
  pending.current = req;
  useEffect(() => () => pending.current?.resolve(false), []);
  const answer = (ok: boolean) => {
    req?.resolve(ok);
    setReq(null);
  };
  const el = req
    ? createPortal(
        <ConfirmDialog {...req} onConfirm={() => answer(true)} onCancel={() => answer(false)} />,
        document.body,
      )
    : null;
  return [el, confirm] as const;
}

/** A dialog asking for one line of text (a name). onDone(null) on cancel. */
export function PromptDialog({
  title,
  label,
  initial = "",
  confirm,
  maxLength,
  error,
  busy = false,
  onDone,
}: {
  title: string;
  label: string;
  initial?: string;
  confirm: string;
  maxLength?: number;
  error?: string | null;
  busy?: boolean;
  onDone: (value: string | null) => void;
}) {
  const t = useT(frameMessages);
  const [value, setValue] = useState(initial);
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    // select the name without its extension, like a file manager
    const dot = initial.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);

  return (
    <Dialog
      title={title}
      onClose={() => onDone(null)}
      onSubmit={() => value.trim() && onDone(value.trim())}
      actions={
        <>
          <button type="button" className="btn" onClick={() => onDone(null)}>
            {t("cancel")}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !value.trim()}>
            {confirm}
          </button>
        </>
      }
    >
      <div className={`field${error ? " is-error" : ""}`}>
        <label className="label" htmlFor={inputId}>
          {label}
        </label>
        <input
          ref={input}
          id={inputId}
          className="input"
          required
          maxLength={maxLength}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {error && <span className="field-error">{error}</span>}
      </div>
    </Dialog>
  );
}
