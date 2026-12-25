import { CATEGORY_COLOR, type EdgeCategory } from "../graph-shared";

/** A shape and a name for each traffic category, so its colour is never the only cue (WCAG 1.4.1). */
export const CATEGORY_CUE: Record<EdgeCategory, { glyph: string; name: string }> = {
  control: { glyph: "●", name: "control" },
  smb: { glyph: "■", name: "file sharing" },
  rdp: { glyph: "◆", name: "remote desktop" },
  print: { glyph: "▲", name: "printing" },
  db: { glyph: "✚", name: "database" },
  web: { glyph: "○", name: "web" },
};

export function CategoryTag({ cat }: { cat: EdgeCategory }) {
  const { glyph, name } = CATEGORY_CUE[cat];
  return (
    <span style={{ color: CATEGORY_COLOR[cat], whiteSpace: "nowrap" }}>
      <span aria-hidden="true">{glyph}</span> {name}
    </span>
  );
}
