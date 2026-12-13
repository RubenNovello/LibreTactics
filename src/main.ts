import './styles.css';
import { App } from './ui';
import { setLang } from './i18n';

setLang('it');

const canvas2d = document.getElementById('canvas2d') as HTMLCanvasElement;
const canvas3d = document.getElementById('canvas3d') as HTMLCanvasElement;
const root = document.getElementById('app') as HTMLElement;

new App(canvas2d, canvas3d, root);
