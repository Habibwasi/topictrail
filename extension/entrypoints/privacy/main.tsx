import React from 'react';
import ReactDOM from 'react-dom/client';
// BAC-94 R-2: fonts are bundled into the extension, Latin subset only; nothing is fetched.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/space-grotesk/latin-600.css';
import '@fontsource/space-grotesk/latin-700.css';
import '../../lib/ui/tokens.css';
import PrivacyPage from './PrivacyPage';
import './privacy.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PrivacyPage />
  </React.StrictMode>,
);
