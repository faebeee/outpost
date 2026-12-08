import { Text, useInput } from "ink";

/**
 * One line of text: typing, Backspace, Ctrl+U clears. Enter and Escape go
 * to the caller. `mask` hides the characters (passwords).
 */
export function TextInput({
  value,
  onChange,
  onSubmit,
  onCancel,
  focus = true,
  mask = false,
  placeholder = "",
  max = 4000,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit?: () => void;
  onCancel?: () => void;
  focus?: boolean;
  mask?: boolean;
  placeholder?: string;
  max?: number;
}) {
  useInput(
    (input, key) => {
      if (key.return) return onSubmit?.();
      if (key.escape) return onCancel?.();
      // most terminals send DEL for Backspace, which Ink calls "delete"
      if (key.backspace || key.delete) return onChange(value.slice(0, -1));
      if (key.ctrl && input === "u") return onChange("");
      if (key.ctrl || key.meta || key.tab || key.upArrow || key.downArrow || key.leftArrow || key.rightArrow) return;
      if (key.pageUp || key.pageDown) return;
      // pasted text arrives in one piece; drop control characters
      const clean = input.replace(/[\u0000-\u001f\u007f]/g, "");
      if (clean) onChange((value + clean).slice(0, max));
    },
    { isActive: focus },
  );
  const shown = mask ? "•".repeat(value.length) : value;
  return (
    <Text>
      {shown || (!focus ? <Text dimColor>{placeholder}</Text> : "")}
      {focus ? <Text inverse> </Text> : null}
      {focus && !shown && placeholder ? <Text dimColor>{placeholder}</Text> : null}
    </Text>
  );
}
