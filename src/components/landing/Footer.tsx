import Link from "next/link";

export function Footer() {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-line px-[var(--pad)] pb-24 pt-7 text-[13px] text-mute">
      <span>© {new Date().getFullYear()} Digital Twins</span>
      <nav aria-label="Footer" className="flex flex-wrap items-center gap-5">
        <Link href="/shop" className="transition-colors hover:text-ink">
          Shop catalog
        </Link>
        <Link href="/try-on" className="transition-colors hover:text-ink">
          Try on in 3D
        </Link>
        <Link href="/create-avatar" className="transition-colors hover:text-ink">
          Create avatar
        </Link>
        <Link href="/profile" className="transition-colors hover:text-ink">
          Profile &amp; data
        </Link>
      </nav>
    </footer>
  );
}
