import {BackLink} from "@/components/ui/back-navigation";
import {LegalDocument} from "@/features/legal/components/LegalDocument";
import {readLegalMarkdown} from "@/features/legal/lib/readLegalMarkdown";

export default function PrivacyPage() {
  const markdown = readLegalMarkdown("privacy.md");

  return (
    <main className="min-h-svh bg-background">
      <div className="mx-auto w-full max-w-3xl px-4 py-10 md:py-14">
        <BackLink href="/" className="mb-8">Back</BackLink>
        <LegalDocument markdown={markdown} />
      </div>
    </main>
  );
}
