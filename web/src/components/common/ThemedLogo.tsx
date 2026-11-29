"use client";

import React from "react";
import Image from "next/image";
import { useTheme } from "@/lib/theme-context";

interface ThemedLogoProps {
  width?: number;
  height?: number;
  className?: string;
  priority?: boolean;
  alt?: string;
}

export function ThemedLogo({
  width = 40,
  height = 40,
  className = "w-10 h-10 rounded-xl object-contain shadow-xs",
  priority = false,
  alt = "Arthly Logo",
}: ThemedLogoProps) {
  const { logoSrc } = useTheme();

  return (
    <Image
      src={logoSrc}
      alt={alt}
      width={width}
      height={height}
      className={className}
      priority={priority}
    />
  );
}
