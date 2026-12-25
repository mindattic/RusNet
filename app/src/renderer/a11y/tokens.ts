/*
 * The graph views' colours and the contrast each pair must reach (WCAG 2.2 1.4.3 and 1.4.11). Traffic kinds are coloured
 * by the kit's tokens; the ground, ink and nodes are the app's own. No imports, so npm run a11y can load the file.
 */

export const TEXT_CONTRAST = 4.5;
export const GRAPHIC_CONTRAST = 3;

export const DEEPSEA = {
  abyss: "#04060b",
  abyssDeep: "#010208",
  /** The lightest stop of the views' background gradient: the worst case for light marks. */
  abyssGlow: "#0a1018",
  cyan: "#2be9c8",
  amber: "#ffb86b",
  slate: "#8a94a6",
  ink: "#eef2f6",
  inkDim: "#90a0ad",
} as const;

/**
 * The one list of traffic colours: each kind's kit token, --ma-<name>. The graphs are dark in every theme, so they take
 * the dark theme's value of it, and so does the legend, which must look like the graph.
 */
export const TRAFFIC_TOKENS = {
  web: "muted",
  smb: "warn",
  rdp: "other",
  print: "bad",
  db: "link",
  control: "good",
} as const;

/** The least opacity at which every category colour still reaches GRAPHIC_CONTRAST on the views' background. */
export const GRAPHIC_MIN_ALPHA = 0.7;

function channels(hex: string): [number, number, number] {
  const at = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
  return [at(1), at(3), at(5)];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast ratio of two #rrggbb colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** What `front` looks like over `back` at `alpha`. */
export function blend(front: string, back: string, alpha: number): string {
  const under = channels(back);
  return `#${channels(front)
    .map((v, i) =>
      Math.round(v * alpha + (under[i] ?? 0) * (1 - alpha))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/**
 * Every foreground the views draw on their background, with the ratio it must reach. `palette` is the kit's dark theme by
 * token name, without --ma-.
 */
export function viewPairs(
  palette: Readonly<Record<string, string>>,
): { name: string; front: string; back: string; minimum: number }[] {
  const { abyssGlow, ink, inkDim, cyan, amber, slate } = DEEPSEA;
  const traffic = Object.entries(TRAFFIC_TOKENS).map(([kind, token]): [string, string] => {
    const color = palette[token];
    if (!color) throw new Error(`The dark theme has no --ma-${token}.`);
    return [`${kind} traffic`, color];
  });
  return [
    { name: "ink text", front: ink, back: abyssGlow, minimum: TEXT_CONTRAST },
    { name: "dim text and control borders", front: inkDim, back: abyssGlow, minimum: TEXT_CONTRAST },
    ...[...Object.entries({ cyan, amber, slate }), ...traffic].flatMap(([name, front]) => [
      { name: `${name} text`, front, back: abyssGlow, minimum: TEXT_CONTRAST },
      {
        name: `${name} mark at the least opacity`,
        front: blend(front, abyssGlow, GRAPHIC_MIN_ALPHA),
        back: abyssGlow,
        minimum: GRAPHIC_CONTRAST,
      },
    ]),
  ];
}
