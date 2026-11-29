// The landing page of a signed-out visitor (SHM-01…SHM-07). The sign-in controls live in the shell's header; this is the
// content. Addresses arrive as props: a feature never imports from `app/` or another feature.
import { AgentSection } from './AgentSection.tsx';
import { DownloadSection } from './DownloadSection.tsx';
import { FeatureCards } from './FeatureCards.tsx';
import { FinalCall } from './FinalCall.tsx';
import { Hero } from './Hero.tsx';
import { HowItStarts } from './HowItStarts.tsx';
import { WhySection } from './WhySection.tsx';

export interface HomePageProps {
  /** Whether the API offers Battle.net sign-in (IDB-06); the page's sign-in calls show only then. */
  bnetSignIn: boolean;
  /** Where the Battle.net sign-in starts (the Pages proxy, ADR 012). */
  bnetLoginPath: string;
  /** The latest installer (FR-29). */
  downloadUrl: string;
  /** The code signing policy page. */
  policyPath: string;
  /** The repository. */
  sourceUrl: string;
  /** Whether the latest installer is code-signed (AGR-09). */
  installerSigned: boolean;
}

export function HomePage({
  bnetSignIn,
  bnetLoginPath,
  downloadUrl,
  policyPath,
  sourceUrl,
  installerSigned,
}: HomePageProps) {
  return (
    <>
      <Hero bnetSignIn={bnetSignIn} bnetLoginPath={bnetLoginPath} />
      <WhySection />
      <FeatureCards />
      <HowItStarts />
      <DownloadSection
        downloadUrl={downloadUrl}
        policyPath={policyPath}
        sourceUrl={sourceUrl}
        installerSigned={installerSigned}
      />
      <AgentSection />
      <FinalCall bnetSignIn={bnetSignIn} bnetLoginPath={bnetLoginPath} />
    </>
  );
}
