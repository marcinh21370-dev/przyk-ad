import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { initSW } from './ui/update';
import './styles.css';

initSW();
createRoot(document.getElementById('root')!).render(<App />);
