import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { App } from './app/App.tsx';
import { CodeSigningPage } from './app/CodeSigningPage.tsx';
import { Layout } from './app/Layout.tsx';
import { isCodeSigningPath } from './app/signing-policy.ts';
import { installerIsSigned } from './shared/installer.ts';
import '@d2rmm/design-system/tokens.css';
import './app/theme.css';
import { createI18n } from './app/i18n.ts';
import { createApiClient } from './shared/api-client.ts';
import { codeToExchange, takeSignInCode } from './shared/preview-sign-in.ts';
import { startSiteTelemetry } from './shared/telemetry.ts';

const container = document.getElementById('root');
if (container === null) {
  throw new Error('index.html has no #root element');
}

// A preview's sign-in code comes back in the address fragment (PSI-09). It is taken out of the address first, before the
// telemetry, the router or any other script reads the address; only a preview page sends it, and only once.
const signInCode = codeToExchange(window.location.origin, takeSignInCode(window.location, window.history));
const previewSignIn =
  signInCode === null ? null : createApiClient((url, init) => fetch(url, init)).previewExchange(signInCode);

// Telemetry starts in every build with the tier the API reports (OBT-01). The page renders at once; spans start when the
// tier is known, and the tier is production until then and whenever it cannot be read.
void startSiteTelemetry(import.meta.env, window, async () => {
  const config = await createApiClient((url, init) => fetch(url, init)).config();
  return config.ok ? config.value.telemetryTier : null;
});

// Whether the latest installer is code-signed is read here, once, and passed down (AGR-09).
const installerSigned = installerIsSigned(import.meta.env);

const i18n = createI18n(navigator.languages);
document.documentElement.lang = i18n.language;
createRoot(container).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      {isCodeSigningPath(window.location.pathname) ? (
        <Layout installerSigned={installerSigned}>
          <CodeSigningPage />
        </Layout>
      ) : (
        <App installerSigned={installerSigned} previewSignIn={previewSignIn} />
      )}
    </I18nextProvider>
  </StrictMode>,
);
