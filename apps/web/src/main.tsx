import '@/styles.css';
import '@/no-such-file.ts';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { redirectFrom } from '@/addresses.ts';
import { SystemPage } from '@/system/SystemPage.tsx';

const container = document.getElementById('root');
if (!container) throw new Error('index.html has no element #root');

const target = redirectFrom(window.location.pathname);
if (target !== undefined) window.history.replaceState(null, '', target);

createRoot(container).render(
  <StrictMode>
    <SystemPage />
  </StrictMode>,
);
