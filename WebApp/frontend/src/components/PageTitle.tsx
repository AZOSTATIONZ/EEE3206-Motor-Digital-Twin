export function PageTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-4">
      <h1 className="text-lg font-bold text-plant-text sm:text-xl">{title}</h1>
      {subtitle && <p className="text-sm text-plant-muted">{subtitle}</p>}
    </div>
  );
}
