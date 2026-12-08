/** The shopping bag: plain functions on a list of items, so they are easy to test. */

export type CartItem = {
  id: string;
  size: string;
  qty: number;
  title: string;
  brand: string;
  price: number;
  image: string;
  /** The product page on the store that sells it, when it is an outside store. */
  url?: string;
};

export const MAX_QTY = 10;
export const CART_KEY = "digital-twins-bag";

const same = (a: { id: string; size: string }, b: { id: string; size: string }) => a.id === b.id && a.size === b.size;
const clampQty = (n: number) => Math.min(MAX_QTY, Math.max(0, Math.floor(n)));

/** Adds one (or `qty`) of an item; the same product in the same size adds to the existing line. */
export function addItem(items: CartItem[], item: Omit<CartItem, "qty">, qty = 1): CartItem[] {
  const existing = items.find((i) => same(i, item));
  if (!existing) return [...items, { ...item, qty: clampQty(qty) }];
  return items.map((i) => (same(i, item) ? { ...i, qty: clampQty(i.qty + qty) } : i));
}

/** Sets a line's quantity; zero (or less) removes it. */
export function setQty(items: CartItem[], line: { id: string; size: string }, qty: number): CartItem[] {
  const next = clampQty(qty);
  return next === 0 ? removeItem(items, line) : items.map((i) => (same(i, line) ? { ...i, qty: next } : i));
}

export const removeItem = (items: CartItem[], line: { id: string; size: string }) => items.filter((i) => !same(i, line));

export const itemCount = (items: CartItem[]) => items.reduce((n, i) => n + i.qty, 0);

/** Total in cents-safe dollars (rounded to the cent). */
export const subtotal = (items: CartItem[]) => Math.round(items.reduce((sum, i) => sum + i.price * 100 * i.qty, 0)) / 100;

/** Reads a saved bag, ignoring anything that does not look like an item. */
export function parseCart(raw: string | null): CartItem[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.flatMap((d): CartItem[] => {
      const o = d as Partial<CartItem>;
      const ok =
        typeof o.id === "string" && typeof o.size === "string" && typeof o.title === "string" && typeof o.brand === "string" &&
        typeof o.image === "string" && typeof o.price === "number" && isFinite(o.price) && o.price >= 0 && typeof o.qty === "number";
      const qty = ok ? clampQty(o.qty!) : 0;
      return ok && qty > 0 ? [{ id: o.id!, size: o.size!, title: o.title!, brand: o.brand!, price: o.price!, image: o.image!, qty, ...(typeof o.url === "string" && /^https:\/\//.test(o.url) ? { url: o.url } : {}) }] : [];
    });
  } catch {
    return [];
  }
}
