import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', {scope: '/'}).catch((error) => {
      console.error('Error al registrar el Service Worker:', error);
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
