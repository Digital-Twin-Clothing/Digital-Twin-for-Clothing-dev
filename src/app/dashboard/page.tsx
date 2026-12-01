import { getCurrentUser } from "@/lib/auth-helpers";
import { redirect } from "next/navigation";
import Link from "next/link";

export default async function DashboardPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-4xl px-6 py-20">
        {/* Header */}
        <div className="mb-12">
          <Link
            href="/"
            className="inline-flex items-center text-sm text-mute hover:text-ink transition-colors mb-8"
          >
            ← Back to home
          </Link>
          <h1 className="text-4xl font-serif text-ink mb-3">Dashboard</h1>
          <p className="text-mute">
            Welcome back, {user.name}!
          </p>
        </div>

        {/* User Info Card */}
        <div className="bg-card border border-line rounded-2xl p-8 mb-8">
          <h2 className="text-xl font-serif text-ink mb-4">Your Profile</h2>
          <div className="space-y-3">
            <div className="flex justify-between py-3 border-b border-line">
              <span className="text-mute">Name</span>
              <span className="text-ink font-medium">{user.name}</span>
            </div>
            <div className="flex justify-between py-3 border-b border-line">
              <span className="text-mute">Email</span>
              <span className="text-ink font-medium">{user.email}</span>
            </div>
            <div className="flex justify-between py-3">
              <span className="text-mute">User ID</span>
              <span className="text-ink font-mono text-sm">{user.id}</span>
            </div>
          </div>
        </div>

        {/* Quick Links */}
        <div className="bg-card border border-line rounded-2xl p-8">
          <h2 className="text-xl font-serif text-ink mb-4">Your Digital Twin Studio</h2>
          <p className="text-mute mb-6">
            Upload your 4 photos to build your 3D avatar, inspect your measurements, or try on garments in 3D.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link href="/try-on" className="btn btn-primary flex justify-center items-center">
              <span>Open 3D Try-On Studio →</span>
            </Link>
            <Link
              href="/profile"
              className="rounded-full border border-line bg-bg px-6 py-3 text-center text-sm text-ink hover:border-ink transition-colors"
            >
              View Profile &amp; 3D Avatar
            </Link>
            <Link
              href="/create-avatar"
              className="rounded-full border border-line bg-bg px-6 py-3 text-center text-sm text-ink hover:border-ink transition-colors"
            >
              Create / Update Avatar Photos
            </Link>
            <Link
              href="/shop"
              className="rounded-full border border-line bg-bg px-6 py-3 text-center text-sm text-ink hover:border-ink transition-colors"
            >
              Browse Shop Catalog
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
