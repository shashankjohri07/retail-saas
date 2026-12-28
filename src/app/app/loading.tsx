export default function Loading() {
  return (
    <div className="animate-pulse space-y-4 pt-3" aria-hidden>
      <div className="h-6 w-40 rounded-lg bg-neutral-100" />
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-10 rounded-lg bg-neutral-100" />)}
    </div>
  );
}
