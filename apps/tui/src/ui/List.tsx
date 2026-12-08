import { Box, Text } from "ink";
import type { ReactNode } from "react";

/** The window of a long list that keeps `selected` in view. */
export function windowOf(count: number, selected: number, height: number): [number, number] {
  if (count <= height) return [0, count];
  const start = Math.min(Math.max(0, selected - Math.floor(height / 2)), count - height);
  return [start, start + height];
}

/** A list with a cursor (›) on `selected`; scrolls to keep it in view. */
export function List<T>({
  items,
  selected,
  height,
  render,
  empty = "Nothing here yet.",
  active = true,
}: {
  items: T[];
  selected: number;
  height: number;
  render: (item: T, isSelected: boolean) => ReactNode;
  empty?: string;
  active?: boolean;
}) {
  if (!items.length) return <Text dimColor>{empty}</Text>;
  const [from, to] = windowOf(items.length, selected, Math.max(1, height));
  return (
    <Box flexDirection="column">
      {from > 0 && <Text dimColor>  ↑ {from} more</Text>}
      {items.slice(from, to).map((item, i) => {
        const on = from + i === selected;
        return (
          <Box key={from + i}>
            <Text color={on && active ? "cyan" : undefined}>{on ? "› " : "  "}</Text>
            <Box flexGrow={1}>{render(item, on)}</Box>
          </Box>
        );
      })}
      {to < items.length && <Text dimColor>  ↓ {items.length - to} more</Text>}
    </Box>
  );
}

/** ↑/↓ (and k/j, PgUp/PgDn, Home/End) move a cursor over `count` items. */
export function step(
  key: { upArrow: boolean; downArrow: boolean; pageUp: boolean; pageDown: boolean; home?: boolean; end?: boolean },
  input: string,
  current: number,
  count: number,
  page = 10,
): number | null {
  if (!count) return null;
  let next: number | null = null;
  if (key.upArrow || input === "k") next = current - 1;
  else if (key.downArrow || input === "j") next = current + 1;
  else if (key.pageUp) next = current - page;
  else if (key.pageDown) next = current + page;
  else if (key.home || input === "g") next = 0;
  else if (key.end || input === "G") next = count - 1;
  return next === null ? null : Math.min(count - 1, Math.max(0, next));
}
