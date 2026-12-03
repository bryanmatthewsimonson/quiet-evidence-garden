import { BrandMark } from "./BrandMark";
import { Link } from "@tanstack/react-router";
import { EyeOff, FolderOpen, Lock, Plus, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useVault } from "@/lib/receipts/vault";

export function AppHeader() {
  const { lock, quickHide } = useVault();
  return (
    <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-3">
        <Link to="/" className="mr-auto flex items-center gap-2">
          <BrandMark className="h-6 w-6" />
          <span className="font-serif text-xl">Receipts</span>
        </Link>
        <Button asChild size="sm">
          <Link to="/new">
            <Plus className="h-4 w-4" /> <span className="hidden sm:inline">Add receipt</span>
          </Link>
        </Button>
        <Button asChild size="sm" variant="ghost">
          <Link to="/cases" aria-label="Cases">
            <FolderOpen className="h-4 w-4" /> <span className="hidden sm:inline">Cases</span>
          </Link>
        </Button>
        <Button asChild size="icon" variant="ghost" aria-label="Settings">
          <Link to="/settings">
            <Settings className="h-4 w-4" />
          </Link>
        </Button>
        <Button size="icon" variant="ghost" aria-label="Lock" onClick={lock}>
          <Lock className="h-4 w-4" />
        </Button>
        <Button size="sm" variant="destructive" onClick={quickHide} aria-label="Hide now">
          <EyeOff className="h-4 w-4" /> Hide
        </Button>
      </div>
    </header>
  );
}
