import type { ReactNode } from "react";

/** The top of every chart card: what it shows in gray, the figure it comes to, then a hairline. */
export default function ChartHeader({ label, id, figure, note, right, children }: {
  label: string;
  /** Names the card's section. */
  id?: string;
  figure?: ReactNode;
  note?: string;
  right?: ReactNode;
  /** One line under the figure, such as how it compares with last week. */
  children?: ReactNode;
}) {
  return (
    <div className="border-b border-neutral-100 pb-3 dark:border-white/[0.07]">
      <div className="flex items-start justify-between gap-3">
        <h2 id={id} className="min-w-0 text-[14px] font-medium leading-6 text-neutral-500 dark:text-neutral-400">{label}</h2>
        {right}
      </div>
      {(figure || note) && (
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
          {figure && <span className="readout text-[28px] font-semibold leading-8 text-neutral-950 dark:text-white">{figure}</span>}
          {note && <span className="text-[14px] font-medium text-neutral-600 dark:text-neutral-300">{note}</span>}
        </p>
      )}
      {children}
    </div>
  );
}
