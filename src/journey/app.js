// The player journey's boot (#267), in place of src/main.js when the switch in index.html is on.
import { createHost } from './host.js';
import { createLoadingScreen } from '../ui/loading_screen.js';
import { progress } from '../level/loading.js';

const params = new URLSearchParams(location.search);
document.documentElement.dataset.scene = 'hangar';
const host = createHost({ canvas: document.getElementById('view'), params, loading: createLoadingScreen(progress) });
if (params.has('debug')) window.tankyJourney = { host };
document.documentElement.dataset.state = 'ready';
