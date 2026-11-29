import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import './styles/app.css';
import { CACHE_BUSTER, persister, queryClient } from './lib/query';
import { AuthProvider } from './lib/auth';
import { ToastProvider } from './ui';
import { App } from './App';
import { registerServiceWorker } from './sw-register';
import { applyTheme } from './lib/theme';

applyTheme(); // the saved light/dark choice, before anything is drawn
registerServiceWorker();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, maxAge: 7 * 24 * 3600_000, buster: CACHE_BUSTER }}>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </PersistQueryClientProvider>
  </React.StrictMode>,
);
