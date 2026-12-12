import { createRoot } from 'react-dom/client';
import { StoreProvider } from './data/store';
import { App } from './App';
import '@site/styles/base.css';
import './styles/workspace.css';
import './styles/shift.css';

createRoot(document.getElementById('root')!).render(
  <StoreProvider><App /></StoreProvider>,
);
