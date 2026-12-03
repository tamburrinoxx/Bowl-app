/**
 * A tournament's flyer as bowlers see it: an image shown in full (tap to open
 * full size), or a PDF shown in a viewer with a link to open it.
 */
export default function FlyerView({ url, name }: { url: string; name: string }) {
  const isPdf = /\.pdf($|\?)/i.test(url);
  return (
    <section className="mb-6">
      <p className="text-ink-soft mb-2 text-center text-xs font-semibold uppercase tracking-[0.2em]">
        Tournament flyer
      </p>
      {isPdf ? (
        <div className="glass-panel overflow-hidden !p-0">
          <object data={url} type="application/pdf" className="h-[70vh] w-full" aria-label={`${name} flyer`}>
            <p className="p-4 text-center text-sm">This flyer is a PDF.</p>
          </object>
          <a href={url} target="_blank" rel="noreferrer" className="text-accent block border-t border-white/10 p-3 text-center text-sm font-semibold underline">
            Open the flyer
          </a>
        </div>
      ) : (
        <a href={url} target="_blank" rel="noreferrer" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded file from storage */}
          <img src={url} alt={`${name} flyer`} className="w-full rounded-2xl border border-white/10" />
          <span className="text-ink-soft mt-1 block text-center text-xs">Tap to open full size</span>
        </a>
      )}
    </section>
  );
}
