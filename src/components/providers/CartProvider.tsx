"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { CART_KEY, addItem, itemCount, parseCart, removeItem, setQty, subtotal, type CartItem } from "@/lib/cart";

type Line = { id: string; size: string };
type CartContext = {
  items: CartItem[];
  count: number;
  total: number;
  /** False until the saved bag has been read, so the page does not flash an empty bag. */
  ready: boolean;
  add: (item: Omit<CartItem, "qty">) => void;
  setQty: (line: Line, qty: number) => void;
  remove: (line: Line) => void;
};

const Ctx = createContext<CartContext | null>(null);

/** The bag lives in this browser (localStorage) and is shared between tabs. */
export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const read = () => {
      try {
        setItems(parseCart(localStorage.getItem(CART_KEY)));
      } catch {
        setItems([]);
      }
    };
    read();
    setReady(true);
    const onStorage = (e: StorageEvent) => e.key === CART_KEY && read();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const update = useCallback((change: (current: CartItem[]) => CartItem[]) => {
    setItems((current) => {
      const next = change(current);
      try {
        localStorage.setItem(CART_KEY, JSON.stringify(next));
      } catch {
        /* private window or full storage: the bag still works for this visit */
      }
      return next;
    });
  }, []);

  const value = useMemo<CartContext>(
    () => ({
      items,
      count: itemCount(items),
      total: subtotal(items),
      ready,
      add: (item) => update((c) => addItem(c, item)),
      setQty: (line, qty) => update((c) => setQty(c, line, qty)),
      remove: (line) => update((c) => removeItem(c, line)),
    }),
    [items, ready, update],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartContext {
  const value = useContext(Ctx);
  if (!value) throw new Error("useCart must be used inside CartProvider");
  return value;
}
