import { createRoot } from 'react-dom/client';
import App from './App';
import { initSpeech } from './lib/speech';
import './styles.css';

initSpeech();

const container = document.getElementById('root');
if (container) createRoot(container).render(<App />);
