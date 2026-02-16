"use client";

import { useEffect, useState } from "react";
import { UserButton, useUser } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Shield, Users } from "lucide-react";
import { apiFetch } from "@/lib/api-client";

const navItems = [
  { href: "/app", label: "Dashboard", icon: "⌂" },
  { href: "/app/search", label: "Search", icon: "⌕" },
  { href: "/app/reports/new", label: "New Report", icon: "+" },
  { href: "/app/approvals", label: "Approvals", icon: "✓" },
  { href: "/app/disputes", label: "Disputes", icon: "⚡" },
  { href: "/app/audit", label: "Audit Log", icon: "☰" },
  { href: "/app/settings", label: "Settings", icon: "⚙" },
];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { user: clerkUser } = useUser();
  const [isAdmin, setIsAdmin] = useState(false);

  const userRole = (clerkUser?.publicMetadata as { role?: string } | undefined)?.role;
  const isOrgAdmin = userRole === "org_admin";

  useEffect(() => {
    apiFetch<{ isAdmin: boolean }>("/admin/status").then(({ data }) => {
      if (data?.isAdmin) setIsAdmin(true);
    });
  }, []);

  return (
    <div className="min-h-screen flex">
      <aside className="w-56 border-r bg-muted/40 flex flex-col">
        <div className="px-4 py-4">
          <Link href="/app" className="font-bold text-sm tracking-tight">
            Surety Registry
          </Link>
          <p className="text-xs text-muted-foreground mt-0.5">
            Bond Default Exchange
          </p>
        </div>
        <Separator />
        <ScrollArea className="flex-1">
          <nav className="px-2 py-3 space-y-1">
            {navItems.map((item) => {
              const isActive =
                item.href === "/app"
                  ? pathname === "/app"
                  : pathname.startsWith(item.href);

              return (
                <Button
                  key={item.href}
                  variant={isActive ? "secondary" : "ghost"}
                  className={cn(
                    "w-full justify-start gap-2 text-sm font-normal",
                    isActive && "font-medium"
                  )}
                  asChild
                >
                  <Link href={item.href}>
                    <span className="w-4 text-center text-xs">{item.icon}</span>
                    {item.label}
                  </Link>
                </Button>
              );
            })}
            {(isOrgAdmin || isAdmin) && (
              <>
                <Separator className="my-2" />
                <Button
                  variant={pathname === "/app/team" ? "secondary" : "ghost"}
                  className={cn(
                    "w-full justify-start gap-2 text-sm font-normal",
                    pathname === "/app/team" && "font-medium"
                  )}
                  asChild
                >
                  <Link href="/app/team">
                    <Users className="h-3.5 w-3.5" />
                    Team &amp; Agents
                  </Link>
                </Button>
              </>
            )}
            {isAdmin && (
              <>
                <Button
                  variant={pathname.startsWith("/app/admin") ? "secondary" : "ghost"}
                  className={cn(
                    "w-full justify-start gap-2 text-sm font-normal",
                    pathname.startsWith("/app/admin") && "font-medium"
                  )}
                  asChild
                >
                  <Link href="/app/admin">
                    <Shield className="h-3.5 w-3.5" />
                    Admin
                  </Link>
                </Button>
              </>
            )}
          </nav>
        </ScrollArea>
        <Separator />
        <div className="px-4 py-3 flex items-center gap-3">
          <UserButton afterSignOutUrl="/" />
          <span className="text-xs text-muted-foreground truncate">Account</span>
        </div>
      </aside>
      <main className="flex-1 overflow-auto">
        <div className="max-w-6xl mx-auto p-6">{children}</div>
      </main>
    </div>
  );
}
