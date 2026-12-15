import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/fonts.css';
import './ui/styles.css';
import './ui/allhere.css';
import './games/settable/table.css';
// Loads last: the shared Heather play surface across every game.
import './ui/heather.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
