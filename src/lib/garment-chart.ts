// Garment measurement tables that some stores put in their product descriptions
// (for example Aimé Leon Dore). These are measurements of the garment itself, per
// size, which is far better than a standard body-size chart.
//
// Example table:  SIZE | BODY LENGTH | CHEST WIDTH | SLEEVE LENGTH
//                 M    | 26¾         | 21½         | 18½
// All values are inches. Widths are measured flat (half the way round).

/** One size's garment measurements, in inches. Girths are full circumferences. */
export type GarmentDims = {
  bodyLength?: number;
  /** Chest circumference of the garment (twice the flat chest width). */
  chest?: number;
  /** Sleeve length, measured from the centre back of the neck. */
  sleeveLength?: number;
  /** Waist circumference (the "relaxed" waist on pants). */
  waist?: number;
  hip?: number;
  inseam?: number;
  rise?: number;
  /** Leg opening circumference (twice the flat width). */
  legOpening?: number;
};

export type GarmentChart = Record<string, GarmentDims>;

const FRACTIONS: Record<string, number> = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875 };

/** "26¾" -> 26.75, "30" -> 30, "12.5" -> 12.5, anything else -> null. */
export function parseInches(raw: string): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*([¼½¾⅛⅜⅝⅞])?\s*(?:"|in|”)?$/.exec(raw.trim());
  return m ? Number(m[1]) + (m[2] ? FRACTIONS[m[2]] : 0) : null;
}

function cellText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Maps a column heading to a field. Flat widths are doubled to circumferences;
 * waist and hip are doubled only when the numbers are clearly flat (under 24").
 */
const COLUMNS: [RegExp, keyof GarmentDims, "flat" | "length" | "girth"][] = [
  [/^body length$|^length$/i, "bodyLength", "length"],
  [/^chest( width)?$|pit to pit/i, "chest", "flat"],
  [/^sleeve( length)?$/i, "sleeveLength", "length"],
  [/^waist/i, "waist", "girth"],
  [/^hip/i, "hip", "girth"],
  [/^inseam/i, "inseam", "length"],
  [/rise/i, "rise", "length"],
  [/leg opening/i, "legOpening", "flat"],
];

/** Finds a SIZE table in a product description. Returns null if there is none. */
export function parseGarmentChart(html: string | null | undefined): GarmentChart | null {
  if (!html) return null;
  for (const table of html.match(/<table[\s\S]*?<\/table>/gi) ?? []) {
    const rows = (table.match(/<tr[\s\S]*?<\/tr>/gi) ?? [])
      .map((tr) => (tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) ?? []).map(cellText))
      .filter((r) => r.length > 1);
    if (rows.length < 2 || !/^size$/i.test(rows[0][0])) continue;

    const columns = rows[0].slice(1).map((h) => COLUMNS.find(([re]) => re.test(h)) ?? null);
    if (columns.every((c) => c === null)) continue;

    const chart: GarmentChart = {};
    for (const row of rows.slice(1)) {
      const dims: GarmentDims = {};
      row.slice(1).forEach((cell, i) => {
        const col = columns[i];
        const value = parseInches(cell);
        if (!col || value === null) return;
        const [, key, kind] = col;
        dims[key] = kind === "flat" || (kind === "girth" && value < 24) ? value * 2 : value;
      });
      if (Object.keys(dims).length) chart[row[0]] = dims;
    }
    if (Object.keys(chart).length) return chart;
  }
  return null;
}

/** The product description without its measurement tables (they are shown separately). */
export function withoutTables(html: string): string {
  return html.replace(/<table[\s\S]*?<\/table>/gi, " ");
}
