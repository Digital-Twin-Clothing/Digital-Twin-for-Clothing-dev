// The shopping bag's logic (src/lib/cart.ts).
import { describe, it, expect } from "vitest";
import { MAX_QTY, addItem, itemCount, parseCart, removeItem, setQty, subtotal, type CartItem } from "@/lib/cart";

const tee = { id: "a1", size: "M", title: "Tee", brand: "Brand", price: 19.99, image: "/t.jpg" };
const line = (over: Partial<CartItem> = {}): CartItem => ({ ...tee, qty: 1, ...over });

describe("cart", () => {
  it("adds a new line and merges the same product in the same size", () => {
    const once = addItem([], tee);
    expect(once).toEqual([line()]);
    expect(addItem(once, tee)).toEqual([line({ qty: 2 })]);
  });

  it("keeps different sizes of one product as separate lines", () => {
    const items = addItem(addItem([], tee), { ...tee, size: "L" });
    expect(items.map((i) => [i.size, i.qty])).toEqual([["M", 1], ["L", 1]]);
  });

  it("caps the quantity", () => {
    expect(addItem([line({ qty: MAX_QTY })], tee)[0].qty).toBe(MAX_QTY);
    expect(setQty([line()], tee, 99)[0].qty).toBe(MAX_QTY);
  });

  it("sets a quantity, and removes the line at zero", () => {
    expect(setQty([line()], tee, 3)[0].qty).toBe(3);
    expect(setQty([line()], tee, 0)).toEqual([]);
    expect(setQty([line()], tee, -2)).toEqual([]);
  });

  it("removes only the matching size", () => {
    const items = [line(), line({ size: "L" })];
    expect(removeItem(items, tee).map((i) => i.size)).toEqual(["L"]);
  });

  it("counts items and adds up the subtotal to the cent", () => {
    const items = [line({ qty: 3 }), line({ id: "b2", price: 0.1, qty: 3 })];
    expect(itemCount(items)).toBe(6);
    expect(subtotal(items)).toBe(60.27);
  });

  it("reads a saved bag and ignores anything broken", () => {
    expect(parseCart(null)).toEqual([]);
    expect(parseCart("not json")).toEqual([]);
    expect(parseCart('{"a":1}')).toEqual([]);
    const saved = JSON.stringify([line({ qty: 2 }), { id: 5 }, line({ id: "x", qty: 0 }), line({ id: "y", price: -1 }), line({ id: "z", qty: 50 })]);
    expect(parseCart(saved).map((i) => [i.id, i.qty])).toEqual([["a1", 2], ["z", MAX_QTY]]);
  });

  it("keeps the shop link only when it is a secure web address", () => {
    const saved = JSON.stringify([line({ id: "a", url: "https://shop.example/products/x" }), line({ id: "b", url: "javascript:alert(1)" })]);
    expect(parseCart(saved).map((i) => i.url)).toEqual(["https://shop.example/products/x", undefined]);
  });
});
