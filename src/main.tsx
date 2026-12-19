import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { applySkin } from './ui/skin';
import './ui/fonts.css';
import './ui/skin.css';
import './ui/styles.css';
import './ui/allhere.css';
import './games/settable/table.css';
// Loads last: the shared Heather play surface across every game.
import './ui/heather.css';
// Loads after everything: the skin's signature colours per game and the light hero.
import './ui/skin-theme.css';

applySkin();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
