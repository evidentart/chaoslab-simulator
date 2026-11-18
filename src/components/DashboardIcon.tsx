type IconName = 'layers' | 'check' | 'cross' | 'clock' | 'server' | 'queue' | 'route' | 'notes';

const paths: Record<IconName, string> = {
  layers: 'm3 7 9-4 9 4-9 4-9-4Zm0 5 9 4 9-4M3 17l9 4 9-4',
  check: 'm7 12 3 3 7-7M21 12a9 9 0 1 1-5-8',
  cross: 'm6 6 12 12M6 18 18 6',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  server: 'M4 3h16v7H4zM4 14h16v7H4zM7 6h1M7 17h1M12 6h5M12 17h5',
  queue: 'M4 5h16M4 12h16M4 19h16M7 3v4M12 10v4M17 17v4',
  route: 'M12 5v5M5 18v-5h14v5M12 10v8M10 2h4v4h-4zM3 18h4v4H3zM10 18h4v4h-4zM17 18h4v4h-4z',
  notes: 'M5 3h10l4 4v14H5zM15 3v5h4M8 12h8M8 16h8',
};

export function DashboardIcon({ name }: { name: IconName }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
