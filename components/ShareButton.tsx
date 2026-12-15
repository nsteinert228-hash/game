"use client";
import { useState } from "react";

export function ShareButton({ url, text, className = "" }: { url: string; text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const full = new URL(url, window.location.origin).toString();
    if (navigator.share) {
      try {
        await navigator.share({ title: "Ball Up Top", text, url: full });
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
    <button type="button" onClick={share} className={`btn btn-line ${className}`}>
      {copied ? "Link copied" : "Share result"}
    </button>
  );
}
