import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// The How it works screen is gone: Home explains the cache (workedExampleCosts.test.ts) and the Guide keeps the request
// timeline in Advanced (guideScreen.test.ts). What stays is the constraint its drawings were built under, which spec
// ui-declutter-and-cache-actions repeats: "No new runtime dependency. Rules out: an icon library, the Mermaid library, a
// charting or tooltip library." The base manifest's list is not in the bundle, so this is a denylist.
const DRAWING_PACKAGES =
  /^(d3|d3-.*|@visx\/.*|recharts|victory|victory-.*|chart\.js|react-chartjs-2|echarts|echarts-.*|plotly.*|react-plotly.*|highcharts.*|@nivo\/.*|uplot|apexcharts|mermaid|reactflow|@xyflow\/.*|framer-motion|motion|gsap|animejs|lottie-.*|@lottiefiles\/.*|react-spring|@react-spring\/.*|popmotion|velocity-animate)$/;

describe('package manifest', () => {
  it('holds no chart, diagram or animation library', () => {
    const manifest = JSON.parse(readRepoFile('../../package.json')) as { dependencies: Record<string, string> };

    expect(Object.keys(manifest.dependencies).filter((name) => DRAWING_PACKAGES.test(name))).toEqual([]);
  });
});
