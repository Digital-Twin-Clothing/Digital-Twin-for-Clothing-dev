import Link from "next/link";
import { CartView } from "./CartView";

export const metadata = { title: "Your bag" };

export default function CartPage() {
  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-6xl px-6 py-20">
        <Link href="/shop" className="mb-8 inline-flex items-center text-sm text-mute transition-colors hover:text-ink">
          ← Continue shopping
        </Link>
        <h1 className="mb-10 font-serif text-4xl text-ink">Your bag</h1>
        <CartView />
      </div>
    </div>
  );
}
