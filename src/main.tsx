import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { startPresence } from './ui/presence';
import { startScreen } from './ui/retro';
import './index.css';

startScreen();
startPresence();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
