import { styleVariables } from '@shared/utils';

type ChartJsModule = typeof import('chart.js');
export type RegisterableKey = 'ArcElement' | 'BarController' | 'BarElement' | 'CategoryScale' | 'DoughnutController'
  | 'Legend' | 'LinearScale' | 'SubTitle' | 'Title' | 'Tooltip' | 'LineController' | 'PointElement' | 'LineElement';

export type PlanetChartType = 'bar' | 'doughnut' | 'line';

export const registerablesByType: Record<PlanetChartType, RegisterableKey[]> = {
  bar: [ 'BarController', 'BarElement', 'CategoryScale', 'LinearScale' ],
  doughnut: [ 'DoughnutController', 'ArcElement' ],
  line: [ 'LineController', 'LineElement', 'PointElement', 'CategoryScale', 'LinearScale' ]
};

let chartJsPromise: Promise<ChartJsModule> | null = null;
const registeredKeys = new Set<RegisterableKey>();

const registerOnce = (module: ChartJsModule, keys: RegisterableKey[]): void => {
  const pending = keys.filter((key) => {
    if (registeredKeys.has(key)) {
      return false;
    }
    if (!(key in module)) {
      console.warn(`Chart.js registerable "${key}" is not available on the module export.`);
      return false;
    }
    registeredKeys.add(key);
    return true;
  }).map((key) => module[key]);

  if (pending.length) {
    module.Chart.register(...pending);
  }
};

export const loadChart = async (keys: RegisterableKey[] = []): Promise<ChartJsModule> => {
  if (!chartJsPromise) {
    chartJsPromise = import('chart.js').catch((error) => {
      chartJsPromise = null;
      throw error;
    });
  }

  const module = await chartJsPromise;
  if (keys.length) {
    registerOnce(module, keys);
  }
  return module;
};

export const createChartCanvas = (width = 300, height = 400): { canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D | null } => {
  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
  }
  return { canvas, ctx };
};

export const renderNoDataPlaceholder = (
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  message = 'No data available'
): string => {
  ctx.fillStyle = '#666666';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '16px sans-serif';
  ctx.fillText(message, canvas.width / 2, canvas.height / 2);
  return canvas.toDataURL('image/png');
};

export const chartColors = (count: number): string[] => Array.from(
  { length: count }, (_, index) => styleVariables.chartPalette[index % styleVariables.chartPalette.length]
);

export const wrapText = (text: string, fits: (line: string) => boolean): string[] =>
  text.split(' ').reduce((lines, word) => {
    const line = `${lines.at(-1)} ${word}`;
    return lines.length && fits(line) ? [ ...lines.slice(0, -1), line ] : [ ...lines, word ];
  }, [] as string[]);
