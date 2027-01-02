import { version } from '../../package.json';

export const releaseLabel = `Beta v${version}`;

export const localInstance = ['127.0.0.1', 'localhost'].includes(location.hostname);

export const installUrl = 'https://github.com/Felixthenrique/hex#instalação-local';

export const intervalOptions = [300, 600, 900, 1800, 3600];
