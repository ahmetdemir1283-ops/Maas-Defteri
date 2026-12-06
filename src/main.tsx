import { createRoot } from 'react-dom/client';
import App from './App';
import { AppProvider } from './store';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Uygulama kökü bulunamadı.');

createRoot(container).render(
  <AppProvider>
    <App />
  </AppProvider>,
);
