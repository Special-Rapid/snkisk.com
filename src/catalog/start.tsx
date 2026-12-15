import { createRoot } from 'react-dom/client';
import { observe } from 'virtual:portfolio-motion';
import CatalogPage from './CatalogPage';
import '../index.css';

const root = document.getElementById('root');
if (root) createRoot(root).render(<CatalogPage observe={observe} />);
