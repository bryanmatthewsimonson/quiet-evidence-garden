import { Coffee } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Donations are a plain link to the maintainer's Buy Me a Coffee page.
 * The vendor's embed script is deliberately not loaded: it would phone a
 * third-party CDN from every page of an app whose users may be watched,
 * and it would break offline use.
 */
export const DONATE_URL = "https://www.buymeacoffee.com/BryanMatthewSimonson";

export function DonateButton({
  className = "",
  label = "Buy me a coffee",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <Button asChild size="sm" className={cn("border border-seal font-semibold", className)}>
      <a href={DONATE_URL} target="_blank" rel="noopener noreferrer nofollow">
        <Coffee className="h-4 w-4" />
        {label}
      </a>
    </Button>
  );
}

export function SupportSection() {
  return (
    <section className="space-y-3">
      <h2 className="text-lg">Support this project</h2>
      <p className="text-sm text-muted-foreground">
        Receipts is free and open source: no accounts, no ads, no analytics, and no server that ever
        holds your evidence. Donations are entirely optional and go toward keeping it maintained.
      </p>
      <DonateButton />
    </section>
  );
}

export function DonateFooter({ className = "" }: { className?: string }) {
  return (
    <footer className={cn("mt-12 border-t pt-6", className)}>
      <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:justify-between sm:text-left">
        <p className="max-w-xl text-sm text-muted-foreground">
          Receipts is free, open source, and collects nothing about you. If it helped you keep evidence
          that mattered, you can support its upkeep.
        </p>
        <DonateButton />
      </div>
    </footer>
  );
}
