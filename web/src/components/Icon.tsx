import { icons, type IconName } from "@aqua-eq8/client";

const drawings = {
  ...Object.fromEntries(Object.entries(icons.zones).map(([name, paths]) => [name, { paths, box: 48 }])),
  ...Object.fromEntries(Object.entries({ ...icons.states, ...icons.controls, ...icons.menu }).map(([name, paths]) => [name, { paths, box: 24 }])),
} as Record<IconName, { paths: string[]; box: number }>;

/** Decoration: the word is next to it, or the label of the button around it. */
export function Icon({ name, className }: { name: IconName; className: string }) {
  const { paths, box } = drawings[name];
  return (
    <svg className={className} viewBox={`0 0 ${box} ${box}`} aria-hidden="true">
      <g fill={name === "water" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}
