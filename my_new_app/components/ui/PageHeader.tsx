interface PageHeaderProps {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
}

export default function PageHeader({ title, subtitle, badge }: PageHeaderProps) {
  return (
    <div className="mb-7 flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
      <div>
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600">
          Audit workspace
        </p>
        <h1 className="text-[26px] font-semibold leading-tight tracking-tight text-slate-950">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1.5 max-w-4xl text-sm leading-6 text-slate-500">
            {subtitle}
          </p>
        )}
      </div>
      {badge && <div className="shrink-0">{badge}</div>}
    </div>
  );
}