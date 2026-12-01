import { LoanChecker } from "@/app/pages/LoanChecker";
import { PrivacyControlCenter } from "@/app/pages/PrivacyControlCenter";

export function App() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">DataShadow Web</h1>
        <p className="text-sm text-slate-400">
          Your data stays in your browser. The server only sees its shadow.
        </p>
      </header>
      <LoanChecker />
      <PrivacyControlCenter />
    </main>
  );
}
