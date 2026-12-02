"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "@/components/providers/CartProvider";

/** A small "Bag (n)" link in the corner of the shop pages. */
export function BagLink() {
  const pathname = usePathname();
  const { count, ready } = useCart();
  if (!pathname.startsWith("/shop") && !pathname.startsWith("/cart")) return null;
  return (
    <Link
      href="/cart"
      aria-label={ready && count > 0 ? `Bag, ${count} items` : "Bag"}
      className="fixed right-5 top-4 z-40 inline-flex items-center gap-2 rounded-full border border-line bg-bg/90 px-4 py-2 text-sm text-ink backdrop-blur transition-colors hover:border-ink"
    >
      Bag
      {ready && count > 0 && <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-medium leading-none text-bg">{count}</span>}
    </Link>
  );
}
