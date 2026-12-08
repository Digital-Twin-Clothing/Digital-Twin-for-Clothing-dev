"use client";

import Link from "next/link";
import { useCart } from "@/components/providers/CartProvider";
import { MAX_QTY } from "@/lib/cart";

const money = (n: number) => `$${n.toFixed(2)}`;

export function CartView() {
  const { items, count, total, ready, setQty, remove } = useCart();

  // One checkout per shop: each outside shop sells (and charges for) its own items.
  const shops = [...new Map(items.filter((i) => i.url).map((i) => [new URL(i.url!).host, { host: new URL(i.url!).host, url: i.url! }])).values()];

  if (!ready) return <p className="text-mute">Loading your bag…</p>;

  if (items.length === 0) {
    return (
      <div className="max-w-sm">
        <p className="text-mute">Your bag is empty.</p>
        <Link href="/shop" className="mt-6 inline-flex rounded-full bg-ink px-6 py-3 text-sm font-medium text-bg transition-opacity hover:opacity-90">
          Browse the shop
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-12 lg:grid-cols-12 lg:items-start">
      <ul className="divide-y divide-line border-y border-line lg:col-span-8">
        {items.map((i) => (
          <li key={`${i.id}|${i.size}`} className="flex gap-5 py-6">
            <Link href={`/shop/${i.id}`} className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={i.image} alt="" className="h-32 w-24 rounded-lg bg-white object-cover" />
            </Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wide text-mute">{i.brand}</p>
                  <Link href={`/shop/${i.id}`} className="mt-0.5 line-clamp-2 text-ink hover:underline">
                    {i.title}
                  </Link>
                  <p className="mt-1 text-sm text-mute">Size {i.size}</p>
                </div>
                <p className="shrink-0 text-ink">{money(i.price * i.qty)}</p>
              </div>
              <div className="mt-auto flex items-center justify-between pt-4">
                <div className="inline-flex items-center rounded-full border border-line" role="group" aria-label={`Quantity of ${i.title}, size ${i.size}`}>
                  <button type="button" onClick={() => setQty(i, i.qty - 1)} aria-label="One fewer" className="h-9 w-9 text-ink hover:text-mute">
                    −
                  </button>
                  <span className="w-8 text-center text-sm tabular-nums" aria-live="polite">
                    {i.qty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQty(i, i.qty + 1)}
                    disabled={i.qty >= MAX_QTY}
                    aria-label="One more"
                    className="h-9 w-9 text-ink hover:text-mute disabled:opacity-30"
                  >
                    +
                  </button>
                </div>
                <button type="button" onClick={() => remove(i)} className="text-sm text-mute underline underline-offset-4 hover:text-ink">
                  Remove
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <aside className="rounded-2xl border border-line p-6 lg:col-span-4 lg:sticky lg:top-24">
        <h2 className="text-sm font-medium text-ink">Summary</h2>
        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <dt className="text-mute">
              {count} {count === 1 ? "item" : "items"}
            </dt>
            <dd className="text-ink">{money(total)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-mute">Shipping</dt>
            <dd className="text-mute">Calculated at checkout</dd>
          </div>
        </dl>
        <div className="mt-4 flex justify-between border-t border-line pt-4 text-ink">
          <span>Subtotal</span>
          <span className="font-medium">{money(total)}</span>
        </div>
        {shops.length === 0 ? (
          <p className="mt-6 text-sm text-mute">Checkout is not available for these items yet. If you added them a while ago, remove them and add them again.</p>
        ) : (
          <div className="mt-6 space-y-3">
            {shops.map((s) => (
              <a
                key={s.host}
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center rounded-full bg-ink px-6 py-3.5 text-sm font-medium text-bg transition-opacity hover:opacity-90"
              >
                {shops.length === 1 ? "Checkout" : `Checkout at ${s.host}`}
              </a>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs leading-relaxed text-mute">
          {shops.length > 1
            ? "Your items come from different shops, so each one has its own checkout. "
            : "Checkout opens the shop that sells your item, where you pay. "}
          Your bag is kept in this browser.
        </p>
      </aside>
    </div>
  );
}
