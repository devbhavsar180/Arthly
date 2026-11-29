"use client";

import { useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";

export default function HomePage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading) {
      router.replace(user ? "/dashboard" : "/login");
    }
  }, [loading, user, router]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center gap-3">
      <Image
        src="/logo.png"
        alt="Arthly"
        width={64}
        height={64}
        className="w-16 h-16 rounded-2xl object-contain animate-pulse"
        priority
      />
      <p className="text-xs text-slate-400 font-medium tracking-wide">Loading Arthly...</p>
    </div>
  );
}
