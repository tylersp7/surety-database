"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api-client";

const adminNav = [
  { href: "/app/admin", label: "Dashboard", exact: true },
  { href: "/app/admin/orgs", label: "Create Org" },
  { href: "/app/admin/verifications", label: "Verifications" },
  { href: "/app/admin/duplicates", label: "Duplicates" },
  { href: "/app/admin/clusters", label: "Clusters" },
  { href: "/app/admin/analytics", label: "Analytics" },
  { href: "/app/admin/webhooks", label: "Webhooks" },
  { href: "/app/admin/cron", label: "Cron Jobs" },
  { href: "/app/admin/alerts", label: "Alerts" },
];

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    async function checkAdmin() {
      const { data } = await apiFetch<{ isAdmin: boolean }>("/admin/status");

      if (!data?.isAdmin) {
        router.replace("/app");
        return;
      }

      setAuthorized(true);
      setChecking(false);
    }

    checkAdmin();
  }, [router]);

  if (checking || !authorized) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div>
      <nav className="border-b mb-6">
        <div className="flex gap-4">
          {adminNav.map((item) => {
            const isActive = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "pb-2 text-sm font-medium border-b-2 transition-colors",
                  isActive
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:border-muted-foreground/50"
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
      {children}
    </div>
  );
}
