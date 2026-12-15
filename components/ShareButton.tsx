"use client";
import { useState } from "react";

export function ShareButton({ url, text, className = "" }: { url: string; text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const full = new URL(url, window.location.origin).toString();
    if (navigator.share) {
      try {
        await navigator.share({ title: "Daily Pick", text, url: full });
        return;
      } catch {
        /* cancelled or unsupported: fall back to copy */
      }
    }
    try {
      await navigator.clipboard.writeText(full);
    } catch {
      window.prompt("Copy this link", full);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button type="button" onClick={share} className={`rounded-xl border border-line px-4 py-3 font-semibold hover:bg-panel-2 ${className}`}>
      {copied ? "Link copied" : "Share result"}
    </button>
  );
}
