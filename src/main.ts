import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import './style.css';
import { App } from './ui/app';

const app = new App();
(window as unknown as { genesis: App }).genesis = app; // handy for debugging from the console
app.boot();
