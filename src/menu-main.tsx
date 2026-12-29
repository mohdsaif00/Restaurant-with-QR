import { createRoot } from 'react-dom/client';
import { StandaloneMenuPage } from './components/StandaloneMenuPage.tsx';
import { ErrorBoundary } from './components/shared/ErrorBoundary.tsx';
import './index.css';

const params = new URLSearchParams(window.location.search);
const slug = params.get('menu');
const safeSlug = slug && /^[a-z0-9-]+$/.test(slug) ? slug : 'spice-garden';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <StandaloneMenuPage restaurantSlug={safeSlug} />
  </ErrorBoundary>
);
