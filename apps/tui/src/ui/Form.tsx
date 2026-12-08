import { Box, Text, useInput } from "ink";
import { useState } from "react";
import { TextInput } from "./TextInput";
import { useTyping } from "./frame";

export type Field =
  | {
      name: string;
      label: string;
      kind?: "text";
      placeholder?: string;
      max?: number;
      required?: boolean;
      initial?: string;
      /** a password: shown as dots */
      mask?: boolean;
      /** shown (and checked) only while this holds */
      when?: (values: Record<string, string>) => boolean;
    }
  | {
      name: string;
      label: string;
      kind: "choice";
      options: { value: string; label: string }[];
      initial?: string;
      when?: (values: Record<string, string>) => boolean;
    };

/**
 * A small form: ↑/↓ or Tab move between fields, ←/→ change a choice, Enter
 * on the last field (or Ctrl+S anywhere) submits, Escape cancels.
 */
export function Form({
  title,
  intro,
  fields,
  busy,
  error,
  submitLabel = "save",
  onSubmit,
  onCancel,
}: {
  title: string;
  /** lines above the fields (what applying will do), from the values typed so far */
  intro?: string[] | ((values: Record<string, string>) => string[]);
  fields: Field[];
  busy?: boolean;
  error?: string | null;
  submitLabel?: string;
  onSubmit: (values: Record<string, string>) => void;
  onCancel: () => void;
}) {
  useTyping(true);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, f.initial ?? (f.kind === "choice" ? f.options[0]!.value : "")])),
  );
  const [atRaw, setAt] = useState(0);
  const [missing, setMissing] = useState<string | null>(null);
  const shown = fields.filter((f) => !f.when || f.when(values));
  const at = Math.min(atRaw, shown.length - 1);

  const submit = () => {
    if (busy) return;
    const empty = shown.find((f) => f.kind !== "choice" && f.required && !values[f.name]!.trim());
    if (empty) {
      setMissing(`${empty.label} is needed.`);
      setAt(shown.indexOf(empty));
      return;
    }
    setMissing(null);
    // only the fields on screen count
    onSubmit(Object.fromEntries(shown.map((f) => [f.name, values[f.name]!])));
  };

  const field = shown[at]!;
  useInput((input, key) => {
    if (key.escape) return onCancel();
    if (key.ctrl && input === "s") return submit();
    if (key.upArrow || (key.tab && key.shift)) return setAt(Math.max(0, at - 1));
    if (key.downArrow || key.tab) return setAt(Math.min(shown.length - 1, at + 1));
    if (field.kind === "choice") {
      const i = field.options.findIndex((o) => o.value === values[field.name]);
      const n = field.options.length;
      if (key.leftArrow || key.rightArrow) {
        const next = field.options[(i + (key.leftArrow ? n - 1 : 1)) % n]!.value;
        setValues((v) => ({ ...v, [field.name]: next }));
      }
      if (key.return) {
        if (at === shown.length - 1) submit();
        else setAt(at + 1);
      }
    }
  });

  const width = Math.max(...fields.map((f) => f.label.length)) + 2;
  const introLines = typeof intro === "function" ? intro(values) : (intro ?? []);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold>{title}</Text>
      {introLines.map((l, i) => (
        <Text key={i} color="yellow">
          {l}
        </Text>
      ))}
      {shown.map((f, i) => (
        <Box key={f.name}>
          <Box width={width}>
            <Text color={i === at ? "cyan" : undefined}>{f.label}</Text>
          </Box>
          {f.kind === "choice" ? (
            <Text>
              {f.options.map((o) => (
                <Text key={o.value} inverse={o.value === values[f.name]} color={o.value === values[f.name] ? "cyan" : "gray"}>
                  {` ${o.label} `}
                </Text>
              ))}
            </Text>
          ) : (
            <Text> </Text>
          )}
          {f.kind !== "choice" && (
            <TextInput
              focus={i === at}
              value={values[f.name]!}
              placeholder={f.placeholder}
              max={f.max}
              mask={f.mask}
              onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))}
              onSubmit={() => (at === shown.length - 1 ? submit() : setAt(at + 1))}
              onCancel={onCancel}
            />
          )}
        </Box>
      ))}
      {(missing || error) && <Text color="red">{missing ?? error}</Text>}
      <Text dimColor>
        {busy ? "Saving…" : `↑↓ field · ←→ choice · Enter next / ${submitLabel} · Ctrl+S ${submitLabel} · Esc cancel`}
      </Text>
    </Box>
  );
}

/** "Delete …? y/N": y confirms, anything else cancels. */
export function Confirm({ question, onYes, onNo }: { question: string; onYes: () => void; onNo: () => void }) {
  useTyping(true);
  useInput((input) => (input.toLowerCase() === "y" ? onYes() : onNo()));
  return (
    <Text color="yellow">
      {question} <Text bold>y</Text>/N
    </Text>
  );
}
