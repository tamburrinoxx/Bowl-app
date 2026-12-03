"use client";

export default function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-full border border-white/25 px-4 py-1.5 text-sm hover:border-white/50"
    >
      Print
    </button>
  );
}
