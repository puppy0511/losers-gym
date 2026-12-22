"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/", label: "Feed", d: "M4 5h16M4 12h16M4 19h10" },
  { href: "/richten", label: "Richten", d: "M5 12a2 2 0 1 0 .01 0M12 12a2 2 0 1 0 .01 0M19 12a2 2 0 1 0 .01 0" },
  { href: "/beweis", label: "Beweis", d: "M12 5v14M5 12h14" },
  { href: "/tabelle", label: "Tabelle", d: "M5 20v-7M12 20V5M19 20v-11" },
  { href: "/ich", label: "Ich", d: "M12 11a3.5 3.5 0 1 0-.01 0M5 20c1-4 4-5 7-5s6 1 7 5" },
];
export function Nav({ queue }: { queue: number }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Hauptmenü">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={path === i.href ? "page" : undefined} className={i.href === "/beweis" ? "main" : ""}>
          <svg viewBox="0 0 24 24" aria-hidden><path d={i.d} /></svg><span>{i.label}</span>
          {i.href === "/richten" && queue > 0 && <em aria-label={`${queue} offen`}>{queue}</em>}
        </Link>
      ))}
    </nav>
  );
}
