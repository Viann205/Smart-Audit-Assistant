import type { ReactNode } from "react";

interface CardProps {
  children: ReactNode;
  className?: string;
}

export default function Card({ children, className = "" }: CardProps) {
  return (
    <div
      className={`rounded-xl border border-slate-200/90 bg-white shadow-[0_3px_14px_rgba(15,23,42,0.035)] ${className}`}
    >
      {children}
    </div>
  );
}