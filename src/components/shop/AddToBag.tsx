"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useCart } from "@/components/providers/CartProvider";

/** "Add to bag" for one product in the chosen size, with a short confirmation and a link to the bag. */
export function AddToBag({
  product,
  size,
  variant = "outline",
}: {
  product: { id: string; title: string; brand: string; price: number; image: string; url?: string };
  size: string | null;
  variant?: "outline" | "solid";
}) {
  const { add } = useCart();
  const [added, setAdded] = useState(false);

  // The confirmation belongs to the size that was added: choosing another size clears it.
  useEffect(() => setAdded(false), [size, product.id]);
  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(false), 4000);
    return () => clearTimeout(t);
  }, [added]);

  return (
    <div>
      <button
        type="button"
        disabled={!size}
        onClick={() => {
          if (!size) return;
          add({ id: product.id, size, title: product.title, brand: product.brand, price: product.price, image: product.image, ...(product.url?.startsWith("https://") ? { url: product.url } : {}) });
          setAdded(true);
        }}
        className={
          "w-full rounded-full px-6 py-3.5 text-sm font-medium transition-opacity disabled:opacity-40 " +
          (variant === "solid" ? "bg-ink text-bg hover:opacity-90" : "border border-ink text-ink hover:bg-ink hover:text-bg")
        }
      >
        {size ? `Add to bag · size ${size}` : "Select a size"}
      </button>
      <p className="mt-2 h-5 text-center text-sm text-mute" role="status" aria-live="polite">
        {added && (
          <>
            Added to your bag.{" "}
            <Link href="/cart" className="text-ink underline underline-offset-4">
              View bag
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
