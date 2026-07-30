import { getCurrentUser } from "@/lib/auth";
import LogoutButton from "@/components/admin/LogoutButton";
import Link from "next/link";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();

  return (
    <div dir="rtl" className="min-h-screen bg-gray-50">
      {user && (
        <header className="bg-brand-accent text-brand-cream px-6 py-3 flex items-center justify-between">
          <Link href="/admin" className="font-bold">
            תואם מימון — ממשק ניהול
          </Link>
          <div className="flex items-center gap-4 text-sm">
            {user.role === "admin" && (
              <Link href="/admin/settings" className="underline hover:opacity-80">
                הגדרות
              </Link>
            )}
            <span>
              {user.fullName} ({user.role === "admin" ? "אדמין" : "נציג"})
            </span>
            <LogoutButton />
          </div>
        </header>
      )}
      <main>{children}</main>
    </div>
  );
}
